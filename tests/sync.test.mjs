/**
 * Client sync engine: the browser's cached copy must not pass for server data
 * (automatic awards in store.runStaffAutomation are decided only on what the server has answered).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const cache = new Map();
globalThis.localStorage = {
  getItem: (k) => (cache.has(k) ? cache.get(k) : null),
  setItem: (k, v) => cache.set(k, String(v)),
  removeItem: (k) => cache.delete(k),
  key: (i) => [...cache.keys()][i],
  get length() { return cache.size; }
};

const { SyncEngine } = await import('../public/js/sync.js');

function makeEngine() {
  const seen = [];
  let state = null;
  const engine = new SyncEngine({
    getState: () => state,
    setState: (next) => { state = next; seen.push({ fresh: engine.fresh, records: next.pointRecords.length }); },
    materialize: () => {},
    beforeDiff: () => {},
    getSession: () => ({ role: 'admin', uid: 'admin' }),
    onRejected: () => {},
    onChange: () => {}
  });
  return { engine, seen };
}

function answerWith(shards) {
  globalThis.fetch = async (url) => new Response(JSON.stringify(
    String(url).includes('/api/state')
      ? { success: true, rev: 2, keys: ['pointRecords~0'], shards }
      : { success: true }
  ), { status: 200, headers: { 'content-type': 'application/json' } });
}

const cached = () => localStorage.setItem('stepup_cache_v3_admin_admin', JSON.stringify({
  shards: { 'pointRecords~0': { rev: 1, rows: { old: { id: 'old', date: '2026-11-01' } } } }
}));

test('the cached copy is not server data; the server answer is', async () => {
  cached();
  answerWith({ 'pointRecords~0': { rev: 2, full: false, rows: { gift: { id: 'gift', date: '2026-11-06' } }, del: [] } });
  const { engine, seen } = makeEngine();
  engine.startRealtime = async () => {}; // no polling timers in tests
  await engine.start();
  engine.stop();
  assert.deepEqual(seen, [{ fresh: false, records: 1 }, { fresh: true, records: 2 }]);
});

test('nothing new on the server still counts as its answer', async () => {
  cached();
  answerWith({});
  const { engine, seen } = makeEngine();
  engine.startRealtime = async () => {}; // no polling timers in tests
  await engine.start();
  engine.stop();
  assert.deepEqual(seen, [{ fresh: false, records: 1 }, { fresh: true, records: 1 }]);
});

test('no answer from the server: still only the cached copy', async () => {
  cached();
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  const { engine, seen } = makeEngine();
  engine.startRealtime = async () => {}; // no polling timers in tests
  await engine.start();
  engine.stop();
  assert.deepEqual(seen, [{ fresh: false, records: 1 }]);
});

test('an answer for the previous account (brother and sister on one phone) does not become the new account\'s data', async () => {
  cache.clear();
  let session = { role: 'student', uid: 'stu-brother' };
  let state = null;
  const engine = new SyncEngine({
    getState: () => state,
    setState: (next) => { state = next; },
    materialize: () => {},
    beforeDiff: () => {},
    getSession: () => session,
    onRejected: () => {},
    onChange: () => {}
  });
  engine.startRealtime = async () => {};
  const answer = (uid) => ({ success: true, rev: 5, keys: ['payments~0'], shards: { 'payments~0': { rev: 5, full: true, rows: { [`${uid}_2026-11`]: { studentId: uid, status: 'paid' } }, del: [] } } });
  // The brother's request is slow: its answer arrives after the sister has logged in
  let releaseBrother;
  const brotherAnswer = new Promise(r => { releaseBrother = r; });
  globalThis.fetch = async () => { await brotherAnswer; return new Response(JSON.stringify(answer('stu-brother')), { status: 200, headers: { 'content-type': 'application/json' } }); };
  const brotherStart = engine.start();
  await new Promise(r => setTimeout(r, 0));

  engine.stop({ clearCache: true });
  session = { role: 'student', uid: 'stu-sister' };
  // like the real server: a shard the phone already has at this revision is not sent again
  globalThis.fetch = async (url, init) => {
    const known = JSON.parse(init.body).known || {};
    const body = known['payments~0'] >= 5 ? { success: true, rev: 5, keys: ['payments~0'], shards: {} } : answer('stu-sister');
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const sisterStart = engine.start();
  releaseBrother();
  await brotherStart;
  await sisterStart;
  engine.stop();

  assert.deepEqual(Object.keys(state.payments), ['stu-sister_2026-11'], 'only the sister\'s own payment');
});

test('a cached copy saved for another account is not used', async () => {
  cache.clear();
  localStorage.setItem('stepup_cache_v3_admin_admin', JSON.stringify({ owner: 'stepup_cache_v3_student_stu-x', shards: { 'pointRecords~0': { rev: 9, rows: { x: { id: 'x' } } } } }));
  localStorage.setItem('stepup_cache_v2_admin_admin', '{}');
  const { engine } = makeEngine();
  engine.loadCache();
  assert.deepEqual(engine.shards, {});
  assert.equal(localStorage.getItem('stepup_cache_v2_admin_admin'), null, 'old copies are removed');
});
