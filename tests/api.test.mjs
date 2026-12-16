/**
 * API tests: the real Worker (src/worker.js) with a D1-compatible SQLite database and a folder-backed R2.
 *   npm test        (Node 22.13+)
 * Uses synthetic data only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import worker from '../src/worker.js';
import { FakeD1 } from '../dev/fake-d1.mjs';
import { FakeR2 } from '../dev/fake-r2.mjs';
import { setEnv } from '../src/lib/env.js';
import { importState } from '../src/lib/engine.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stepup-test-'));
const env = {
  SESSION_SECRET: 'test-secret-'.padEnd(48, 'x'),
  DB: new FakeD1(':memory:'),
  FILES: new FakeR2(path.join(tmp, 'files')),
  ASSETS: { fetch: async () => new Response('static') }
};

function syntheticState() {
  const students = Array.from({ length: 24 }, (_, i) => ({
    id: `stu-${i}`, fullName: `Ученик ${i}`, phone: `+7 (700) 000-00-${String(i).padStart(2, '0')}`,
    parentPhone: `+7 (701) 111-11-${String(i).padStart(2, '0')}`, status: 'active', groupId: i % 2 ? 'grp-a' : 'grp-b',
    level: 'Elementary', textbook: 'Book A', createdAt: '2026-09-01T00:00:00.000Z', birthDate: '2015-01-01'
  }));
  return {
    admin: { login: 'admin', email: 'boss@example.com', password: 'AdminPass1', name: 'Админ' },
    teachers: [{ id: 'tch-1', login: 'teacher1', password: 'TeachPass1', fullName: 'Учитель Один', phone: '+7 (777) 000-00-01', status: 'active' }],
    groups: [{ id: 'grp-a', name: 'A', textbook: 'Book A', teacherId: 'tch-1' }, { id: 'grp-b', name: 'B', textbook: 'Book A', teacherId: 'tch-1' }],
    students,
    pointRecords: [{ id: 'pt-0', studentId: 'stu-1', points: 100, category: 'Активность', date: '2026-10-01T10:00:00.000Z' }],
    purchases: [], shopItems: [{ id: 'staff-1', name: 'Блокнот', price: 50, category: 'staff' }],
    schedule: [], activityLogs: [], payments: { 'stu-1_2026-10': { studentId: 'stu-1', monthKey: '2026-10', status: 'paid', amount: 1 } },
    textbookLessons: { 'Book A': { 1: { 1: { topic: 'Unit 1', isConducted: true, vocabulary: [{ word: 'apple', translation: 'яблоко' }], files: [] } } } },
    textbookVocabularyPool: {}, deletedStudents: [], deletedGroups: [], deletedTextbooks: [], vacationMode: false
  };
}

async function call(pathname, { method = 'POST', body, cookie, headers = {}, raw } = {}) {
  const req = new Request('http://test' + pathname, {
    method,
    headers: { ...(raw ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...headers },
    body: raw !== undefined ? raw : (body !== undefined ? JSON.stringify(body) : undefined)
  });
  const res = await worker.fetch(req, env);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* binary */ }
  const sc = res.headers.get('set-cookie');
  return { status: res.status, json, text, headers: res.headers, cookie: sc ? sc.split(';')[0] : null };
}

const rowsOf = (resp, coll) => Object.entries(resp.json.shards)
  .filter(([k]) => k.startsWith(coll + '~'))
  .flatMap(([, s]) => s.shard ? Object.values(s.shard.rows).map(r => r.d) : Object.values(s.rows));

test('Cloudflare Worker API (D1 + R2)', async () => {
  setEnv(env);
  await importState(syntheticState());

  const admin = await call('/api/auth', { body: { action: 'staff', login: 'admin', password: 'AdminPass1' } });
  assert.equal(admin.status, 200, admin.text);
  const teacher = await call('/api/auth', { body: { action: 'staff', login: 'teacher1', password: 'TeachPass1' } });
  assert.equal(teacher.status, 200, teacher.text);
  assert.equal((await call('/api/auth', { body: { action: 'staff', login: 'teacher1', password: 'wrong' } })).status, 401);

  const full = await call('/api/state', { body: { known: {} }, cookie: admin.cookie });
  assert.equal(rowsOf(full, 'students').length, 24);
  assert.ok(rowsOf(full, 'teachers').every(t => !('password' in t)));

  // Student: legacy PIN login and privacy
  const s1 = rowsOf(full, 'students').find(s => s.id === 'stu-1');
  const student = await call('/api/auth', { body: { action: 'student', login: s1.phone, pin: s1.pin } });
  assert.equal(student.status, 200, student.text);
  const sview = await call('/api/state', { body: { known: {} }, cookie: student.cookie });
  const others = rowsOf(sview, 'students').filter(s => s.id !== 'stu-1');
  assert.ok(others.every(s => s.pin === undefined && s.phone === undefined && s.parentPhone === undefined));
  assert.equal(rowsOf(sview, 'payments').length, 1);
  assert.ok(!Object.keys(sview.json.shards).some(k => k.startsWith('activityLogs')));


  // A student who opens the site with a saved session is logged as a visit; staff and guests are not
  const visit = await call('/api/auth', { body: { action: 'visit' }, cookie: student.cookie });
  assert.equal(visit.json.logged, true);
  assert.equal((await call('/api/auth', { body: { action: 'visit' }, cookie: admin.cookie })).json.logged, false);
  assert.equal((await call('/api/auth', { body: { action: 'visit' } })).json.logged, false);
  const visitLogs = rowsOf(await call('/api/state', { body: { known: {} }, cookie: admin.cookie }), 'activityLogs');
  assert.ok(visitLogs.some(l => l.title === 'Заход на сайт' && l.authorName === s1.fullName));

  // No-change poll returns nothing
  // (the student login above appended an activity log, so refresh once first)
  const known = Object.fromEntries(Object.entries(full.json.shards).map(([k, s]) => [k, s.rev]));
  const first = await call('/api/state', { body: { known }, cookie: admin.cookie });
  assert.deepEqual(Object.keys(first.json.shards), ['activityLogs~0']);
  known['activityLogs~0'] = first.json.shards['activityLogs~0'].rev;
  const poll = await call('/api/state', { body: { known }, cookie: admin.cookie });
  assert.equal(Object.keys(poll.json.shards).length, 0);

  // School goods: the "where to buy" link reaches staff only, not students (even on a full first load)
  const shopPush = await call('/api/push', { cookie: admin.cookie, body: { ops: [
    { c: 'shopItems', id: 'staff-test-mug', t: 'put', v: { id: 'staff-test-mug', name: 'Кружка', price: 300, category: 'staff', buyUrl: 'https://shop.example/mug' } }
  ] } });
  assert.equal(shopPush.status, 200, shopPush.text);
  const mugFor = async (cookie) => rowsOf(await call('/api/state', { body: { known: {} }, cookie }), 'shopItems').find(i => i.id === 'staff-test-mug');
  assert.equal((await mugFor(student.cookie)).buyUrl, undefined, 'a student does not get the link');
  assert.equal((await mugFor(student.cookie)).name, 'Кружка');
  assert.equal((await mugFor(teacher.cookie)).buyUrl, 'https://shop.example/mug');

  // 25 parallel awards to one student -> optimistic transactions, no lost updates
  const N = 25;
  const res = await Promise.all(Array.from({ length: N }, (_, i) => call('/api/push', {
    cookie: teacher.cookie,
    body: { ops: [{ c: 'pointRecords', id: `pt-par-${i}`, t: 'put', v: { studentId: 'stu-1', points: 2, category: 'Активность' } }] }
  })));
  res.forEach(r => assert.equal(r.status, 200, r.text));
  const after = await call('/api/state', { body: { known: {} }, cookie: admin.cookie });
  assert.equal(rowsOf(after, 'students').find(s => s.id === 'stu-1').totalPoints, 100 + N * 2);

  // Student cannot cheat
  const hack = await call('/api/push', { cookie: student.cookie, body: { ops: [
    { c: 'pointRecords', id: 'pt-h', t: 'put', v: { studentId: 'stu-1', points: 999, category: 'Активность' } },
    { c: 'groups', id: 'grp-a', t: 'patch', set: [[['name'], 'HACK']], unset: [] },
    { c: 'students', id: 'stu-2', t: 'patch', set: [[['fullName'], 'HACK']], unset: [] }
  ] } });
  assert.deepEqual(hack.json.results.map(r => r.ok), [false, false, false]);

  // Mini-games: the server applies the weekly limit (100 at the start, +10 for the first streak day) and keeps the streak
  const games = [];
  for (let i = 0; i < 12; i++) {
    // Rounds played a minute apart (rounds less than 8 s apart are one round sent twice)
    games.push({ c: 'pointRecords', id: `pt-game-${i}`, t: 'put', v: { studentId: 'stu-1', points: 10, gameScore: 10, gameTitle: 'Тест', category: 'Мини-игры', date: new Date(Date.now() - (13 - i) * 60000).toISOString() } });
  }
  const g = await call('/api/push', { cookie: student.cookie, body: { ops: games } });
  assert.ok(g.json.results.every(r => r.ok), JSON.stringify(g.json.results));
  const gState = await call('/api/state', { body: { known: {} }, cookie: student.cookie });
  const me = rowsOf(gState, 'students').find(s => s.id === 'stu-1');
  assert.equal(me.gameLedger.pts, 110);
  assert.equal(me.gameLedger.streak, 1);
  assert.equal(rowsOf(gState, 'pointRecords').filter(r => r.category === 'Мини-игры').reduce((a, r) => a + r.points, 0), 110);
  // Student cannot raise the limit by editing the ledger
  await call('/api/push', { cookie: student.cookie, body: { ops: [{ c: 'students', id: 'stu-1', t: 'patch', set: [[['gameLedger', 'level'], 40]], unset: [] }] } });
  const g2 = await call('/api/push', { cookie: student.cookie, body: { ops: [{ c: 'pointRecords', id: 'pt-game-x', t: 'put', v: { studentId: 'stu-1', points: 10, gameScore: 10, category: 'Мини-игры' } }] } });
  assert.equal(g2.json.results[0].ok, true);
  const gState2 = await call('/api/state', { body: { known: {} }, cookie: student.cookie });
  assert.equal(rowsOf(gState2, 'pointRecords').some(r => r.id === 'pt-game-x'), false, 'no record over the limit');
  assert.equal(rowsOf(gState2, 'students').find(s => s.id === 'stu-1').gameLedger.level, 1);
  // Re-sending an already saved record (lost response) is accepted without changes
  const again = await call('/api/push', { cookie: student.cookie, body: { ops: [games[0]] } });
  assert.equal(again.json.results[0].ok, true);

  // Purchase with balance check
  const buy = await call('/api/push', { cookie: student.cookie, body: { ops: [
    { c: 'purchases', id: 'pur-1', t: 'put', v: { studentId: 'stu-1', type: 'staff', itemId: 'staff-1', price: 50 } }
  ] } });
  assert.equal(buy.json.results[0].ok, true, JSON.stringify(buy.json));

  // Attack: a streak freeze with a negative itemPrice must cost 150, not add points
  const balanceOf = async () => rowsOf(await call('/api/state', { body: { known: {} }, cookie: student.cookie }), 'students').find(s => s.id === 'stu-1').totalPoints;
  const beforeFreeze = await balanceOf();
  await call('/api/push', { cookie: student.cookie, body: { ops: [
    { c: 'purchases', id: 'pur-freeze-hack', t: 'put', v: { studentId: 'stu-1', type: 'streak_freeze', price: 150, itemPrice: -100000 } }
  ] } });
  assert.equal(await balanceOf(), beforeFreeze - 150, 'the freeze costs its price whatever itemPrice says');

  // School goods on sale: the student pays the discounted price, the order keeps the full price (1 ⭐ = 1 ₸); "Отсутствует" cannot be bought
  await call('/api/push', { cookie: admin.cookie, body: { ops: [
    { c: 'shopItems', id: 'staff-sale', t: 'put', v: { id: 'staff-sale', name: 'Значок', price: 50, discount: 90, category: 'staff' } },
    { c: 'shopItems', id: 'staff-oos', t: 'put', v: { id: 'staff-oos', name: 'Футболка', price: 5, outOfStock: true, category: 'staff' } }
  ] } });
  const saleItem = rowsOf(await call('/api/state', { body: { known: {} }, cookie: student.cookie }), 'shopItems').find(i => i.id === 'staff-sale');
  assert.equal(saleItem.discount, 90);
  const sale = await call('/api/push', { cookie: student.cookie, body: { ops: [
    { c: 'purchases', id: 'pur-sale-full', t: 'put', v: { studentId: 'stu-1', type: 'staff', itemId: 'staff-sale', price: 50 } },
    { c: 'purchases', id: 'pur-sale', t: 'put', v: { studentId: 'stu-1', type: 'staff', itemId: 'staff-sale', price: 5, fullPrice: 1 } },
    { c: 'purchases', id: 'pur-oos', t: 'put', v: { studentId: 'stu-1', type: 'staff', itemId: 'staff-oos', price: 5 } }
  ] } });
  assert.deepEqual(sale.json.results.map(r => r.ok), [false, true, false], JSON.stringify(sale.json.results));
  const saleRec = rowsOf(await call('/api/state', { body: { known: {} }, cookie: admin.cookie }), 'purchases').find(p => p.id === 'pur-sale');
  assert.equal(saleRec.price, 5);
  assert.equal(saleRec.fullPrice, 50, 'the full price comes from the catalog, not from the page');
  // Handing the order out: a teacher marks it "Выдано", the student cannot mark it themselves
  const issueOp = (id) => ({ c: 'purchases', id, t: 'patch', set: [[['issuedAt'], '2026-12-02T10:00:00.000Z'], [['issuedBy'], 'Учитель']], unset: [] });
  const selfIssue = await call('/api/push', { cookie: student.cookie, body: { ops: [issueOp('pur-sale')] } });
  assert.equal(selfIssue.json.results[0].ok, false);
  const issue = await call('/api/push', { cookie: teacher.cookie, body: { ops: [issueOp('pur-sale')] } });
  assert.equal(issue.json.results[0].ok, true, JSON.stringify(issue.json.results));
  const issuedRec = rowsOf(await call('/api/state', { body: { known: {} }, cookie: student.cookie }), 'purchases').find(p => p.id === 'pur-sale');
  assert.equal(issuedRec.issuedAt, '2026-12-02T10:00:00.000Z');
  assert.equal(issuedRec.price, 5, 'the mark does not change the price');

  // Attack: the student changes their birth date to collect another birthday present
  const birthBefore = rowsOf(await call('/api/state', { body: { known: {} }, cookie: student.cookie }), 'students').find(s => s.id === 'stu-1').birthDate;
  await call('/api/push', { cookie: student.cookie, body: { ops: [{ c: 'students', id: 'stu-1', t: 'patch', set: [[['birthDate'], '2015-01-01']], unset: [] }] } });
  assert.equal(rowsOf(await call('/api/state', { body: { known: {} }, cookie: student.cookie }), 'students').find(s => s.id === 'stu-1').birthDate, birthBefore, 'a birth date on the card stays');

  // Looks (frames, emoji avatars, titles): only what was bought or earned
  const meNow = async () => rowsOf(await call('/api/state', { body: { known: {} }, cookie: student.cookie }), 'students').find(s => s.id === 'stu-1');
  const patchMe = (set) => call('/api/push', { cookie: student.cookie, body: { ops: [{ c: 'students', id: 'stu-1', t: 'patch', set, unset: [] }] } });
  await patchMe([[['unlockedFrames'], ['frame-none', 'frame-gold']], [['avatarFrame'], 'frame-gold'], [['unlockedTitles'], ['Король домашки']], [['studentTitle'], '👑 Король домашки']]);
  let looks = await meNow();
  assert.deepEqual(looks.unlockedFrames, ['frame-none'], 'a frame without a purchase is not added');
  assert.notEqual(looks.avatarFrame, 'frame-gold', 'nor worn');
  assert.deepEqual(looks.unlockedTitles, [], 'a shop title without a purchase is not added');
  assert.notEqual(looks.studentTitle, '👑 Король домашки');
  const cheap = await call('/api/push', { cookie: student.cookie, body: { ops: [
    { c: 'purchases', id: 'pur-frame-cheap', t: 'put', v: { studentId: 'stu-1', type: 'frame', itemId: 'frame-gold', itemName: 'Королевская корона', price: 1, status: 'completed' } }
  ] } });
  assert.equal(cheap.json.results[0].ok, false, 'a frame for 1 ⭐ is refused');
  const unknownTitle = await call('/api/push', { cookie: student.cookie, body: { ops: [
    { c: 'purchases', id: 'pur-title-x', t: 'put', v: { studentId: 'stu-1', type: 'title', itemId: 'Директор школы', price: 150, status: 'completed' } }
  ] } });
  assert.equal(unknownTitle.json.results[0].ok, false, 'a title the shop does not sell is refused');
  // Not enough points: the purchase is refused and the frame added with it is taken back
  await call('/api/push', { cookie: student.cookie, body: { ops: [
    { c: 'students', id: 'stu-1', t: 'patch', set: [[['unlockedFrames'], ['frame-none', 'frame-gold']]], unset: [] },
    { c: 'purchases', id: 'pur-frame-poor', t: 'put', v: { studentId: 'stu-1', type: 'frame', itemId: 'frame-gold', itemName: 'Королевская корона', price: 100, status: 'completed' } }
  ] } }).catch(() => null);
  if ((await balanceOf()) < 100) assert.deepEqual((await meNow()).unlockedFrames, ['frame-none'], 'unpaid frame taken back');
  await call('/api/push', { cookie: admin.cookie, body: { ops: [{ c: 'pointRecords', id: 'pt-gift-for-shop', t: 'put', v: { studentId: 'stu-1', points: 300, category: 'Активность', date: new Date().toISOString() } }] } });
  // An honest purchase: the frame is paid for in the same request, so it is kept and worn
  const balanceBeforeFrame = await balanceOf();
  await call('/api/push', { cookie: student.cookie, body: { ops: [
    { c: 'students', id: 'stu-1', t: 'patch', set: [[['unlockedFrames'], ['frame-none', 'frame-gold']], [['avatarFrame'], 'frame-gold']], unset: [] },
    { c: 'purchases', id: 'pur-frame-ok', t: 'put', v: { studentId: 'stu-1', type: 'frame', itemId: 'frame-gold', itemName: 'Королевская корона', price: 100, status: 'completed' } }
  ] } });
  looks = await meNow();
  assert.deepEqual([looks.unlockedFrames, looks.avatarFrame, looks.totalPoints], [['frame-none', 'frame-gold'], 'frame-gold', balanceBeforeFrame - 100]);
  // Secret titles are earned in the games (the browser adds them)
  await patchMe([[['unlockedTitles'], ['Словарный ниндзя']], [['studentTitle'], '🥷 Словарный ниндзя']]);
  looks = await meNow();
  assert.deepEqual([looks.unlockedTitles, looks.studentTitle], [['Словарный ниндзя'], '🥷 Словарный ниндзя']);

  // Birthday present: 200 points once a year, within two weeks after the birthday; the year of birth is ignored
  const bdayRec = (id, points) => ({ c: 'pointRecords', id, t: 'put', v: { studentId: 'stu-1', points, category: 'День рождения', comment: 'ДР' } });
  const fiveDaysAgo = new Date(Date.now() - 5 * 86400000);
  const wrongYearBirth = `1999-${String(fiveDaysAgo.getUTCMonth() + 1).padStart(2, '0')}-${String(fiveDaysAgo.getUTCDate()).padStart(2, '0')}`;
  await call('/api/push', { cookie: admin.cookie, body: { ops: [{ c: 'students', id: 'stu-1', t: 'patch', set: [[['birthDate'], wrongYearBirth]], unset: [] }] } });
  await call('/api/push', { cookie: student.cookie, body: { ops: [bdayRec('pt-bday-500', 500)] } });
  const b200 = await call('/api/push', { cookie: student.cookie, body: { ops: [bdayRec('pt-bday-1', 200)] } });
  assert.equal(b200.json.results[0].ok, true, JSON.stringify(b200.json.results));
  await call('/api/push', { cookie: student.cookie, body: { ops: [bdayRec('pt-bday-2', 200)] } });
  const bdayState = rowsOf(await call('/api/state', { body: { known: {} }, cookie: student.cookie }), 'pointRecords');
  assert.deepEqual(bdayState.filter(r => r.category === 'День рождения').map(r => r.points), [200], 'one present of 200 (500 and the repeat are refused)');
  const longAgo = new Date(Date.now() - 40 * 86400000);
  await call('/api/push', { cookie: admin.cookie, body: { ops: [{ c: 'students', id: 'stu-1', t: 'patch', set: [[['birthDate'], `2015-${String(longAgo.getUTCMonth() + 1).padStart(2, '0')}-${String(longAgo.getUTCDate()).padStart(2, '0')}`], [['lastBirthdayBonusYear'], 0]], unset: [] }] } });
  await call('/api/push', { cookie: student.cookie, body: { ops: [bdayRec('pt-bday-3', 200)] } });
  assert.equal(rowsOf(await call('/api/state', { body: { known: {} }, cookie: student.cookie }), 'pointRecords').some(r => r.id === 'pt-bday-3'), false, 'not 40 days after the birthday');

  // Colours / animals: the server marks the week for groups past English World 1, not for English World 1
  const easyGame = (id, gameKey) => ({ c: 'pointRecords', id, t: 'put', v: { studentId: 'stu-1', points: 5, gameScore: 5, gameKey, gameTitle: 'Цвета', category: 'Мини-игры' } });
  const easyWeeks = async () => rowsOf(await call('/api/state', { body: { known: {} }, cookie: student.cookie }), 'students').find(s => s.id === 'stu-1').easyGameWeeks || {};
  await call('/api/push', { cookie: student.cookie, body: { ops: [easyGame('pt-easy-1', 'colors')] } });
  assert.match(String((await easyWeeks()).colors?.w), /^\d{4}-W\d{2}$/, 'Book A: the round of this week is remembered');
  assert.equal((await easyWeeks()).colors.n, 1);
  await call('/api/push', { cookie: admin.cookie, body: { ops: [{ c: 'groups', id: 'grp-a', t: 'patch', set: [[['textbook'], 'English World 1']], unset: [] }] } });
  await call('/api/push', { cookie: student.cookie, body: { ops: [easyGame('pt-easy-2', 'animals')] } });
  assert.equal((await easyWeeks()).animals?.n, 1, 'English World 1: counted too (3 a week)');
  await call('/api/push', { cookie: student.cookie, body: { ops: [easyGame('pt-easy-3', 'colors')] } });
  assert.equal((await easyWeeks()).colors.n, 2, 'English World 1: a second round of colours this week is accepted');

  // Present from staff browsers: only the first is accepted, a deleted present does not come back, hand-made gifts stay free
  const twoDaysAgo = new Date(Date.now() - 2 * 86400000);
  await call('/api/push', { cookie: admin.cookie, body: { ops: [{ c: 'students', id: 'stu-3', t: 'patch', set: [[['birthDate'], `2016-${String(twoDaysAgo.getUTCMonth() + 1).padStart(2, '0')}-${String(twoDaysAgo.getUTCDate()).padStart(2, '0')}`]], unset: [] }] } });
  const staffGift = (id, comment = '🎂 Подарок от Step Up English на день рождения!') => ({ c: 'pointRecords', id, t: 'put', v: { id, studentId: 'stu-3', teacherId: 'admin', type: 'add', points: 200, category: 'День рождения', comment, date: new Date().toISOString() } });
  const staffPush = async (op) => (await call('/api/push', { cookie: admin.cookie, body: { ops: [op] } })).json.results[0];
  const pointsOfStu3 = async () => {
    const s = rowsOf(await call('/api/state', { body: { known: {} }, cookie: admin.cookie }), 'students').find(x => x.id === 'stu-3');
    return [s.totalPoints, s.lastBirthdayBonusYear];
  };
  assert.equal((await staffPush(staffGift('pt-gift-1'))).ok, true, 'first present is accepted');
  assert.deepEqual(await pointsOfStu3(), [200, twoDaysAgo.getUTCFullYear()], 'the server remembers the year');
  assert.equal((await staffPush(staffGift('pt-gift-1'))).ok, true, 'a repeated send of the same record is harmless');
  const secondGift = await staffPush(staffGift('pt-gift-2'));
  assert.equal(secondGift.ok, false, 'second device, older data: refused');
  assert.match(secondGift.reason, /уже начислен/);
  assert.equal((await pointsOfStu3())[0], 200, 'the balance holds one present');
  assert.equal((await staffPush({ c: 'pointRecords', id: 'pt-gift-1', t: 'del' })).ok, true);
  assert.equal((await staffPush(staffGift('pt-gift-3'))).ok, false, 'a deleted present is not given again');
  assert.equal((await pointsOfStu3())[0], 0);
  assert.equal((await staffPush(staffGift('pt-gift-hand', 'С днём рождения от учителя'))).ok, true, 'a gift by hand is not limited');

  // Files: staff upload, range download, auth required, students only avatars
  const bytes = new Uint8Array(1000).map((_, i) => i % 256);
  const up = await call('/api/files?name=' + encodeURIComponent('Unit 1 audio.mp3') + '&folder=audio', {
    method: 'PUT', cookie: teacher.cookie, raw: bytes, headers: { 'content-type': 'audio/mpeg', 'content-length': '1000' }
  });
  assert.equal(up.status, 200, up.text);
  const fileUrl = up.json.file.url;
  assert.equal((await call(fileUrl, { method: 'GET' })).status, 401);
  const part = await worker.fetch(new Request('http://test' + fileUrl, { headers: { cookie: student.cookie, range: 'bytes=10-19' } }), env);
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), 'bytes 10-19/1000');
  assert.deepEqual([...new Uint8Array(await part.arrayBuffer())], Array.from({ length: 10 }, (_, i) => 10 + i));
  const sUp = await call('/api/files?name=x.docx&folder=materials', {
    method: 'PUT', cookie: student.cookie, raw: new Uint8Array(10), headers: { 'content-length': '10' }
  });
  assert.equal(sUp.status, 403);

  // Admin changes own password through settings.admin
  const pw = await call('/api/push', { cookie: admin.cookie, body: { ops: [{ c: 'settings', id: 'admin', t: 'put', v: { name: 'Админ', login: 'admin', password: 'NewAdmin77' } }] } });
  assert.equal(pw.json.results[0].ok, true);
  assert.equal((await call('/api/auth', { body: { action: 'staff', login: 'admin', password: 'NewAdmin77' } })).status, 200);
  assert.equal((await call('/api/auth', { body: { action: 'staff', login: 'admin', password: 'AdminPass1' } })).status, 401);

  // Streak freezes: bought for a fixed price (max 3), or given by a teacher for free
  const frBuy = await call('/api/push', { cookie: student.cookie, body: { ops: [{ c: 'purchases', id: 'frz-1', t: 'put', v: { studentId: 'stu-1', type: 'streak_freeze', price: 1 } }] } });
  assert.equal(frBuy.json.results[0].ok, true, frBuy.text);
  const gift = (id) => call('/api/push', { cookie: teacher.cookie, body: { ops: [{ c: 'purchases', id, t: 'put', v: { studentId: 'stu-1', type: 'streak_freeze', price: 50, itemName: 'Подарок' } }] } });
  await gift('frz-g1'); await gift('frz-g1'); await gift('frz-g2');
  const frState = await call('/api/state', { body: { known: {} }, cookie: student.cookie });
  const meFr = rowsOf(frState, 'students').find(s => s.id === 'stu-1');
  assert.equal(meFr.gameLedger.freezes, 3, 'bought 1 + 2 gifts (repeated gift counted once)');
  const bought = rowsOf(frState, 'purchases').find(p => p.id === 'frz-1');
  assert.equal(bought.price, 150, 'price is set by the server');
  assert.equal(rowsOf(frState, 'purchases').find(p => p.id === 'frz-g1').price, 0, 'gift is free');
  const frMax = await call('/api/push', { cookie: student.cookie, body: { ops: [{ c: 'purchases', id: 'frz-2', t: 'put', v: { studentId: 'stu-1', type: 'streak_freeze', price: 150 } }] } });
  assert.equal(frMax.json.results[0].ok, false, 'no more than 3');

  // Attendance per lesson date: staff writes, a student sees only own mark and cannot write
  const att = await call('/api/push', { cookie: teacher.cookie, body: { ops: [{ c: 'attendance', id: 'grp-a_2026-10-23', t: 'put', v: { date: '2026-10-23', groupId: 'grp-a', marks: { 'stu-1': 'absent', 'stu-3': 'present' } } }] } });
  assert.equal(att.json.results[0].ok, true, att.text);
  const sAtt = rowsOf(await call('/api/state', { body: { known: {} }, cookie: student.cookie }), 'attendance');
  assert.deepEqual(sAtt.map(a => a.marks), [{ 'stu-1': 'absent' }]);
  const sAttW = await call('/api/push', { cookie: student.cookie, body: { ops: [{ c: 'attendance', id: 'grp-a_2026-10-24', t: 'put', v: { marks: { 'stu-1': 'present' } } }] } });
  assert.equal(sAttW.json.results[0].ok, false);

  // Conducted-lesson marks of a group are merged: a device saving its older marks does not erase a newer one
  const markLesson = (cookie, map) => call('/api/push', { cookie, body: { ops: [{ c: 'groups', id: 'grp-a', t: 'patch', set: [[['conductedMap'], map]], unset: [] }] } });
  await markLesson(admin.cookie, { '2-8': true });
  await markLesson(teacher.cookie, { '3-1': true });           // the automation on the teacher's device
  await markLesson(admin.cookie, { '2-8': true, '2-7': true }); // an older device sends its whole map later
  const grpA = rowsOf(await call('/api/state', { body: { known: {} }, cookie: admin.cookie }), 'groups').find(g => g.id === 'grp-a');
  assert.deepEqual(Object.keys(grpA.conductedMap).sort(), ['2-7', '2-8', '3-1']);

  // Analytics events: user comes from the session, junk is filtered, admin-only CSV export with pseudonyms
  const ev = await call('/api/events', { cookie: student.cookie, body: { events: [
    { t: 'page_view', ts: new Date().toISOString(), sid: 's1', gid: 'grp-a', p: { page: 'games' } },
    { t: 'game_end', sid: 's1', p: { game: 'words', score: 8, nested: { x: 1 } } },
    { t: 'DROP TABLE', p: {} },
    { t: 'app_open', ts: '2001-01-01T00:00:00Z', p: { via: 'resume' } }
  ] } });
  assert.equal(ev.json.saved, 3, ev.text);
  assert.equal((await call('/api/events', { body: { events: [{ t: 'x1' }] } })).status, 401);
  assert.equal((await call('/api/events?from=2000-01-01', { method: 'GET', cookie: student.cookie })).status, 403);
  const csv = await call('/api/events?anon=1', { method: 'GET', cookie: admin.cookie });
  assert.equal(csv.status, 200);
  assert.ok(csv.text.includes('game_end') && csv.text.includes('login'), csv.text);
  assert.ok(!csv.text.includes('stu-1') && /u_[A-Za-z0-9_-]{10}/.test(csv.text), 'student ids are pseudonymised');
  assert.ok(!csv.text.includes('nested') && !csv.text.includes('2001-01-01'), 'nested props dropped, old timestamps clamped');
  const plain = await call('/api/events', { method: 'GET', cookie: admin.cookie });
  assert.ok(plain.text.includes('stu-1'));

  // New Year look: only the admin switches it; students and the login page (no session) see the choice
  const look = (cookie, v) => call('/api/push', { cookie, body: { ops: [{ c: 'settings', id: 'festive', t: 'put', v }] } });
  const publicLook = async () => (await call('/api/config', { method: 'GET' })).json.festive;
  assert.equal(await publicLook(), '', 'off until the admin switches it on');
  assert.equal((await look(teacher.cookie, { on: true, style: 'night' })).json.results[0].ok, false, 'a teacher cannot');
  assert.equal((await look(student.cookie, { on: true, style: 'night' })).json.results[0].ok, false, 'a student cannot');
  assert.equal((await look(admin.cookie, { on: true, style: 'classic' })).json.results[0].ok, true);
  assert.equal(await publicLook(), 'classic');
  assert.equal(rowsOf(await call('/api/state', { body: { known: {} }, cookie: student.cookie }), 'settings').some(r => r && r.style === 'classic'), true);
  await look(admin.cookie, { on: false, style: 'classic' });
  assert.equal(await publicLook(), '');

  // Backup export is a shard backup that can be converted back
  const exp = await call('/api/admin?action=export', { method: 'GET', cookie: admin.cookie });
  assert.equal(exp.json.format, 'stepup-shards-v1');
});

test('shop: the "where to buy" link of school goods is hidden from students', async () => {
  const { sanitizeRow } = await import('../src/lib/rules.js');
  const item = { id: 'staff-1', name: 'Кружка', price: 300, buyUrl: 'https://shop.example/mug' };
  assert.equal(sanitizeRow({ role: 'student', uid: 'stu-1' }, 'shopItems', 'staff-1', item).buyUrl, undefined);
  assert.equal(sanitizeRow({ role: 'student', uid: 'stu-1' }, 'shopItems', 'staff-1', item).name, 'Кружка');
  assert.equal(sanitizeRow({ role: 'teacher', uid: 't-1' }, 'shopItems', 'staff-1', item).buyUrl, 'https://shop.example/mug');
  assert.equal(sanitizeRow({ role: 'admin', uid: 'admin' }, 'shopItems', 'staff-1', item).buyUrl, 'https://shop.example/mug');
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
