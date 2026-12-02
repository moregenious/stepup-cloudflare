/**
 * Levels of the school's textbooks on one scale, so that a word game for a lower textbook never shows
 * words of a higher one: English World 1 gets no words of English World 2–4, Project 2–5 or Speak Out A2–B2.
 *   English World N, Project N, Fly High N → N
 *   Speak Out A1 → 1, A2 → 2, A2+ → 3, B1 → 4, B1+ → 5, B2 → 6, B2+ → 7, C1 → 8
 * Names are compared ignoring case and spaces ("English world 1", "Speak out A2+").
 */
const SPEAK_OUT = { a1: 1, a2: 2, 'a2+': 3, b1: 4, 'b1+': 5, b2: 6, 'b2+': 7, c1: 8 };

/** Level of a textbook, or null for a name the scale doesn't know */
export function textbookLevel(name) {
  const s = String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();
  let m = s.match(/^(english world|project|fly high)\s*(\d+)$/);
  if (m) return Number(m[2]);
  m = s.match(/^speak ?out\s*([abc][12]\+?)$/);
  if (m && SPEAK_OUT[m[1]]) return SPEAK_OUT[m[1]];
  return null;
}

const sameName = (a, b) => String(a || '').toLowerCase().replace(/\s+/g, ' ').trim() === String(b || '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * May words of textbook `tb` appear in a game for a student on `current`?
 * The same textbook and textbooks of the same or a lower level — yes; a higher one — no.
 * With no current textbook nothing is limited; a textbook the scale doesn't know is used only for itself.
 */
export function isTextbookAllowed(tb, current) {
  if (!current) return true;
  if (sameName(tb, current)) return true;
  const cur = textbookLevel(current);
  const lvl = textbookLevel(tb);
  if (cur === null || lvl === null) return false;
  return lvl <= cur;
}
