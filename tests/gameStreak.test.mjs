import test from 'node:test';
import assert from 'node:assert/strict';
import { playGame, viewLedger, migrateLedger, schoolDay, weekKeyOfDay, addFreeze } from '../public/js/shared/gameStreak.js';

// Noon in the school's time zone (UTC+5) on the given date
const at = (day, hh = 12) => new Date(Date.parse(day + 'T00:00:00Z') + (hh - 5) * 3600000);
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

function playDays(gl, start, days, score = 10) {
  for (let i = 0; i < days; i++) gl = playGame(gl, score, at(addDays(start, i))).ledger;
  return gl;
}

test('school day and week use UTC+5, weeks start on Monday', () => {
  assert.equal(schoolDay(new Date('2026-10-19T19:30:00Z')), '2026-10-20'); // 00:30 local
  assert.equal(weekKeyOfDay('2026-10-19'), weekKeyOfDay('2026-10-25')); // Mon..Sun
  assert.notEqual(weekKeyOfDay('2026-10-25'), weekKeyOfDay('2026-10-26'));
});

test('a day counts only with at least 10 points', () => {
  let r = playGame(null, 6, at('2026-10-19'));
  assert.equal(r.dailyStreak, 0);
  assert.equal(r.todayCounted, false);
  r = playGame(r.ledger, 4, at('2026-10-19', 18));
  assert.equal(r.dailyStreak, 1);
  assert.equal(r.todayCounted, true);
  r = playGame(r.ledger, 10, at('2026-10-19', 20));
  assert.equal(r.dailyStreak, 1, 'same day counts once');
});

test('+10 for every streak day: one week = 170, two weeks = 240', () => {
  let gl = playDays(null, '2026-10-05', 1);
  assert.equal(viewLedger(gl, at('2026-10-05')).weeklyLimit, 110, 'the first counted day already adds 10');
  gl = playDays(gl, '2026-10-06', 6);
  assert.equal(viewLedger(gl, at('2026-10-11')).weeklyLimit, 170);
  gl = playDays(gl, '2026-10-12', 7);
  const v = viewLedger(gl, at('2026-10-18'));
  assert.equal(v.weeklyLimit, 240);
  assert.equal(v.dailyStreak, 14);
});

test('each missed day costs 10, never below 100, streak restarts', () => {
  let gl = playDays(null, '2026-09-28', 7); // 170, last play 2026-10-04
  assert.equal(viewLedger(gl, at('2026-10-04')).weeklyLimit, 170);
  assert.equal(viewLedger(gl, at('2026-10-05')).weeklyLimit, 170, 'today is not missed yet');
  assert.equal(viewLedger(gl, at('2026-10-06')).weeklyLimit, 160, 'one missed day');
  const v = viewLedger(gl, at('2026-10-07'));
  assert.equal(v.weeklyLimit, 150);
  assert.equal(v.dailyStreak, 0);
  gl = playGame(gl, 10, at('2026-10-07')).ledger;   // back after 2 missed days
  assert.equal(viewLedger(gl, at('2026-10-07')).weeklyLimit, 160, 'grows again from where it dropped');
  assert.equal(viewLedger(gl, at('2026-12-31')).weeklyLimit, 100, 'floor is 100');
  // penalty is not applied twice
  const once = playGame(gl, 1, at('2026-12-31')).ledger;
  assert.equal(viewLedger(once, at('2026-12-31')).weeklyLimit, 100);
});

test('a played day below 10 points counts as missed', () => {
  let gl = playDays(null, '2026-09-07', 3); // 130
  gl = playGame(gl, 5, at('2026-09-10')).ledger; // not enough
  assert.equal(viewLedger(gl, at('2026-09-11')).weeklyLimit, 120);
});

test('max is 300 after 20 days', () => {
  const gl = playDays(null, '2025-01-06', 40);
  assert.equal(viewLedger(playDays(null, '2025-01-06', 20), at(addDays('2025-01-06', 19))).weeklyLimit, 300);
  assert.equal(viewLedger(gl, at(addDays('2025-01-06', 39))).weeklyLimit, 300);
});

test('ledgers from the 7-day rules get the limit of their running streak', () => {
  const old = { v: 2, week: weekKeyOfDay('2026-10-20'), pts: 30, day: '2026-10-19', dayScore: 10, anchor: '2026-10-19', streak: 12, level: 1, n: 12, freezes: 1, frozen: [] };
  const v = viewLedger(old, at('2026-10-20'));
  assert.equal(v.weeklyLimit, 220);
  assert.equal(v.dailyStreak, 12);
  assert.equal(v.freezes, 1);
  const big = viewLedger({ ...old, streak: 60, level: 8 }, at('2026-10-20'));
  assert.equal(big.weeklyLimit, 300, 'capped at the new maximum');
});

test('weekly limit caps awards and resets on Monday', () => {
  let gl = null; let total = 0;
  for (let i = 0; i < 15; i++) { const r = playGame(gl, 10, at('2026-10-19')); gl = r.ledger; total += r.award; }
  assert.equal(total, 110, 'the first counted day already adds 10');
  const r = playGame(gl, 10, at('2026-10-26'));
  assert.equal(r.award, 10);
  assert.equal(r.weeklyPoints, 10);
});

test('migration keeps this week points and a live streak', () => {
  const gl = migrateLedger({ week: weekKeyOfDay('2026-10-20'), pts: 40 }, { dailyStreak: 8, lastGameDate: '2026-10-19' }, at('2026-10-20'));
  const v = viewLedger(gl, at('2026-10-20'));
  assert.equal(v.weeklyPoints, 40);
  assert.equal(v.weeklyLimit, 180);
  assert.equal(v.dailyStreak, 8);
  const dead = migrateLedger(null, { dailyStreak: 30, lastGameDate: '2026-10-01' }, at('2026-10-20'));
  assert.equal(viewLedger(dead, at('2026-10-20')).weeklyLimit, 100);
});

test('a freeze covers a missed day: streak and limit kept; max 3', () => {
  let gl = playDays(null, '2026-09-07', 14); // 240, streak 14
  gl = addFreeze(gl, at('2026-09-20')).ledger;
  let v = viewLedger(gl, at('2026-09-22')); // 21.09 missed, covered
  assert.equal(v.weeklyLimit, 240);
  assert.equal(v.dailyStreak, 14);
  assert.equal(v.freezes, 0);
  assert.deepEqual(v.frozenDays, ['2026-09-21']);
  gl = playGame(gl, 10, at('2026-09-22')).ledger;
  assert.equal(viewLedger(gl, at('2026-09-22')).dailyStreak, 15, 'streak continues after the frozen day');
  v = viewLedger(gl, at('2026-09-25')); // 250 after 22.09; 23, 24 missed, no freezes
  assert.equal(v.weeklyLimit, 230);
  assert.equal(v.dailyStreak, 0);
  let g2 = null;
  for (let i = 0; i < 3; i++) g2 = addFreeze(g2, at('2026-09-20')).ledger;
  assert.equal(addFreeze(g2, at('2026-09-20')).ok, false);
});

test('colours and animals: 3 times a week for English World 1, once a week for other textbooks', async () => {
  const { easyGameCheck } = await import('../public/js/shared/gameStreak.js');
  assert.equal(easyGameCheck({}, 'colors', 'English world 1', at('2026-11-10')).allowed, true);
  assert.equal(easyGameCheck({ colors: '2026-W46' }, 'colors', 'English World 1', at('2026-11-10')).allowed, true, 'an old record = 1 round, 2 left');
  let w = {};
  for (let i = 0; i < 3; i++) {
    const c = easyGameCheck(w, 'colors', 'English World 1', at('2026-11-1' + i));
    assert.equal(c.allowed, true, 'round ' + (i + 1));
    w = c.weeks;
  }
  assert.deepEqual(w.colors, { w: '2026-W46', n: 3 });
  assert.equal(easyGameCheck(w, 'colors', 'English World 1', at('2026-11-15')).allowed, false, 'the 4th round this week');
  assert.equal(easyGameCheck(w, 'colors', 'English World 1', at('2026-11-16')).allowed, true, 'next Monday');
  const first = easyGameCheck(undefined, 'colors', 'Project 4', at('2026-11-10'));
  assert.equal(first.allowed, true);
  assert.equal(easyGameCheck(first.weeks, 'colors', 'Project 4', at('2026-11-15')).allowed, false, 'same week (Tue..Sun)');
  assert.equal(easyGameCheck(first.weeks, 'animals', 'Project 4', at('2026-11-15')).allowed, true, 'each game has its own week');
  assert.equal(easyGameCheck(first.weeks, 'colors', 'Project 4', at('2026-11-16')).allowed, true, 'next Monday');
  assert.equal(easyGameCheck(first.weeks, 'words', 'Project 4', at('2026-11-15')).allowed, true, 'other games are not limited');
  assert.equal(easyGameCheck({}, 'colors', '', at('2026-11-10')).limited, true, 'no textbook: limited');
});

test('a round gives at most 10 points; the same round sent again within 8 s gives nothing', async () => {
  const { roundTooSoon, GAME_RULES } = await import('../public/js/shared/gameStreak.js');
  const r = playGame(null, 100, at('2026-11-10'));
  assert.equal(r.award, 10, 'a forged score of 100 counts as 10');
  const t = at('2026-11-10').getTime();
  const gl = { ...r.ledger, last: t };
  assert.equal(roundTooSoon(gl, t + 2000), true, '2 s later: a repeat');
  assert.equal(roundTooSoon(gl, t + GAME_RULES.MIN_ROUND_GAP_SEC * 1000), false, '8 s later: a new round');
  assert.equal(roundTooSoon(r.ledger, t), false, 'no round with points yet');
  assert.equal(normalizeLedgerKeepsLast(gl), t, 'the time survives storage');
});

function normalizeLedgerKeepsLast(gl) {
  return playGame(gl, 0, at('2026-11-10')).ledger.last;
}

test('looks: new items need a purchase; what was worn before stays', async () => {
  const { keepOwnedLooks, ownedByPurchases, cosmeticPrice } = await import('../public/js/shared/shopRules.js');
  const none = ownedByPurchases([]);
  // An old card without lists: the page builds them from what is worn
  const old = { avatarUrl: '🦊', avatarFrame: 'frame-fire', studentTitle: '👑 Король домашки' };
  const built = { ...old, unlockedAvatars: ['🦊'], unlockedFrames: ['frame-none', 'frame-fire'], unlockedTitles: ['👑 Король домашки'] };
  assert.deepEqual(keepOwnedLooks(old, built, none), [], 'worn items are kept');
  const greedy = { ...built, unlockedFrames: ['frame-none', 'frame-fire', 'frame-gold'], avatarUrl: '🐼' };
  assert.deepEqual(keepOwnedLooks(built, greedy, none).sort(), ['avatarUrl', 'unlockedFrames']);
  assert.deepEqual([greedy.unlockedFrames, greedy.avatarUrl], [['frame-none', 'frame-fire'], '🦊']);
  const bought = ownedByPurchases([{ type: 'frame', itemId: 'frame-gold', status: 'completed' }, { type: 'avatar', itemId: '🐼', status: 'cancelled' }]);
  const paid = { ...built, unlockedFrames: [...built.unlockedFrames, 'frame-gold'], unlockedAvatars: ['🦊', '🐼'] };
  keepOwnedLooks(built, paid, bought);
  assert.deepEqual([paid.unlockedFrames.includes('frame-gold'), paid.unlockedAvatars], [true, ['🦊']], 'a cancelled purchase does not count');
  const photo = { ...built, avatarUrl: '/api/files/avatars/me.jpg' };
  assert.deepEqual(keepOwnedLooks(built, photo, none), [], 'an uploaded photo is free');
  assert.equal(cosmeticPrice('frame', 'frame-gold'), 100);
  assert.equal(cosmeticPrice('avatar', '🐼'), 50);
  assert.equal(cosmeticPrice('title', 'six-seven'), 500);
  assert.equal(cosmeticPrice('title', 'six-seven', [{ text: 'six-seven', price: 700 }]), 700, 'the teachers\' price list wins');
  assert.equal(cosmeticPrice('title', 'Директор школы'), null);
});

test('New Year titles: added to the teachers\' own list, which can change or remove them', async () => {
  const { titlesForSale, cosmeticPrice, NEW_YEAR_TITLES } = await import('../public/js/shared/shopRules.js');
  const own = [{ id: 't-1', text: 'Свой титул', price: 200 }];
  const first = NEW_YEAR_TITLES[0];
  assert.equal(titlesForSale(own).length, 1 + NEW_YEAR_TITLES.length);
  assert.equal(cosmeticPrice('title', first.text, own), 150, 'sold with a list saved before they appeared');
  assert.equal(cosmeticPrice('title', first.text, [...own, { ...first, price: 300 }]), 300, 'the teachers\' price wins');
  assert.equal(cosmeticPrice('title', first.text, [...own, { ...first, hidden: true }]), null, 'a removed one is not sold');
  const all = titlesForSale().map(t => t.text);
  assert.equal(new Set(all).size, all.length, 'no repeated names');
});

test('easy games: English World 1 and Project 1 play 3 times a week, numbers are limited like colours', async () => {
  const { easyGameCheck } = await import('../public/js/shared/gameStreak.js');
  const played = { colors: '2026-W46', animals: '2026-W46', numbers: '2026-W46' };
  for (const book of ['English World 1', 'Project 1']) {
    for (const game of ['colors', 'animals', 'numbers']) {
      assert.equal(easyGameCheck(played, game, book, at('2026-11-12')).allowed, true, `${book}: ${game}`);
      assert.equal(easyGameCheck({ [game]: { w: '2026-W46', n: 3 } }, game, book, at('2026-11-12')).allowed, false, `${book}: ${game} after 3 rounds`);
    }
  }
  assert.equal(easyGameCheck(played, 'numbers', 'Project 4', at('2026-11-12')).allowed, false, 'numbers once a week for Project 4');
  assert.equal(easyGameCheck(played, 'numbers', 'Project 10', at('2026-11-12')).allowed, false, 'Project 10 is not Project 1');
});

test('word game: a written word is checked kindly, wrong letters are counted', async () => {
  const { checkTypedWord } = await import('../public/js/utils/wordCheck.js');
  assert.equal(checkTypedWord('Swim', 'swim').ok, true, 'capital letters do not matter');
  assert.equal(checkTypedWord('  to swim ', 'swim').ok, true, '"to" before a verb');
  assert.equal(checkTypedWord('swim', 'to swim').ok, true);
  assert.equal(checkTypedWord('apple', 'an apple').ok, true, 'articles');
  assert.equal(checkTypedWord('color', 'colour/color').ok, true, 'either spelling');
  assert.equal(checkTypedWord('wake up', 'get up, wake up').ok, true);
  assert.equal(checkTypedWord('look', 'look (at)').ok, true, 'the part in brackets may be left out');
  assert.equal(checkTypedWord('look at', 'look (at)').ok, true);
  assert.deepEqual(checkTypedWord('elefant', 'elephant'), { ok: false, errors: 2 });
  assert.deepEqual(checkTypedWord('beutiful', 'beautiful'), { ok: false, errors: 1 });
  assert.equal(checkTypedWord('', 'cat').ok, false);
  assert.equal(checkTypedWord("Sorry, I'm busy then", 'sorry, I’m busy then').ok, true, 'a phrase with a comma is one answer');
  assert.equal(checkTypedWord("sorry I'm busy then.", 'sorry, I’m busy then').ok, true, 'commas and dots inside do not matter');
});

test('student card chart: points are summed by day, a quarter by week', async () => {
  const { buildPointBuckets } = await import('../public/js/components/pointsChart.js');
  const today = new Date(2026, 11, 1, 12, 0); // 01.12.2026
  const recs = [
    { date: new Date(2026, 11, 1, 9).toISOString(), points: 20 },
    { date: new Date(2026, 11, 1, 18).toISOString(), points: 10 },
    { date: new Date(2026, 10, 28, 10).toISOString(), points: -5 },
    { date: new Date(2026, 9, 1, 10).toISOString(), points: 50 } // older than a month
  ];
  const month = buildPointBuckets(recs, 'month', today);
  assert.equal(month.length, 30);
  assert.deepEqual([month[29].label, month[29].plus, month[29].minus], ['01.12', 30, 0]);
  assert.equal(month.find(b => b.label === '28.11').minus, 5);
  assert.equal(month.reduce((s, b) => s + b.plus, 0), 30, 'records older than the period are left out');
  const week = buildPointBuckets(recs, 'week', today);
  assert.equal(week.length, 7);
  const quarter = buildPointBuckets(recs, 'quarter', today);
  assert.equal(quarter.length, 13);
  assert.equal(quarter.reduce((s, b) => s + b.plus, 0), 80);
});

test('word game: no words of higher textbooks', async () => {
  const { isTextbookAllowed, textbookLevel } = await import('../public/js/utils/textbookLevel.js');
  assert.equal(textbookLevel('English world 1'), 1);
  assert.equal(textbookLevel('Speak out A2+'), 3);
  for (const tb of ['English World 2', 'English World 3', 'English World 4', 'Project 2', 'Project 3', 'Project 4', 'Project 5',
    'Speak Out A2', 'Speak out A2+', 'Speak Out B1', 'Speak out B1+', 'Speak Out B2']) {
    assert.equal(isTextbookAllowed(tb, 'English world 1'), false, tb + ' is above English World 1');
  }
  for (const tb of ['English World 1', 'english world 1', 'Project 1', 'Speak out A1']) {
    assert.equal(isTextbookAllowed(tb, 'English world 1'), true, tb + ' is not above English World 1');
  }
  assert.equal(isTextbookAllowed('English World 2', 'English World 3'), true, 'a lower textbook is fine');
  assert.equal(isTextbookAllowed('Speak Out B2', 'Speak out B1+'), false);
  assert.equal(isTextbookAllowed('Some book', 'English World 2'), false, 'an unknown textbook only for itself');
  assert.equal(isTextbookAllowed('Some book', 'Some book'), true);
  assert.equal(isTextbookAllowed('Project 5', ''), true, 'no current textbook — no limit');
});

test('word game: hints in brackets are hidden, they give the answer away', async () => {
  const { cleanTranslation, cleanEnglishWord } = await import('../public/js/utils/wordCheck.js');
  assert.equal(cleanTranslation('нос (ноуз)'), 'нос');
  assert.equal(cleanTranslation('лётчик (пАйлэт)'), 'лётчик');
  assert.equal(cleanTranslation('2 (ту),'), '2');
  assert.equal(cleanTranslation('автомобиль   (кАа)'), 'автомобиль');
  assert.equal(cleanTranslation('садиться (в самолёт)'), 'садиться');
  assert.equal(cleanTranslation('вызов, испытание'), 'вызов, испытание');
  assert.equal(cleanTranslation('насекомое (инсект),'), 'насекомое');
  assert.equal(cleanTranslation('(кот)'), 'кот', 'a translation all in brackets is kept');
  assert.equal(cleanTranslation('Луэлин)'), 'Луэлин', 'a stray bracket');
  assert.equal(cleanEnglishWord('carry (кАри)'), 'carry');
  assert.equal(cleanEnglishWord('look (at)'), 'look (at)');
});
