/**
 * Central State Store & Persistence Layer for Step Up English
 * Supports Windows Explorer Hierarchy: Textbook -> 10 Months (1..10) -> 8 Lessons (1..8) -> Files & Homework
 */

import { MONTH_NAMES } from './data/seedData.js';
import { SyncEngine } from './sync.js';
import { trackGameEnd } from './analytics.js';
import { GAME_RULES, viewLedger, playGame, migrateLedger, easyGameCheck, schoolDay, weekKeyOfDay } from './shared/gameStreak.js';

// Shop titles and secret titles live in the shared shop rules (the server checks purchases with them)
import { FESTIVE_STYLES, festiveStyleOf } from './shared/festiveStyles.js';
import { SECRET_TITLE_NAMES, DEFAULT_TITLES, NEW_YEAR_TITLES, titlesForSale, staffItemDiscount, staffItemPrice } from './shared/shopRules.js';
export { SECRET_TITLE_NAMES, DEFAULT_TITLES };
import { apiRequest, getServerConfig, onUnauthorized } from './api.js';
import { logger } from './utils/logger.js';
import { isTextbookAllowed } from './utils/textbookLevel.js';
import { toast } from './components/toast.js';

const LEGACY_STORAGE_KEYS = ['step_into_future_crm_v1', 'step_into_future_crm_v2', 'step_into_future_crm_v3', 'step_into_future_crm_v4', 'step_into_future_crm_v5', 'step_into_future_crm_v6'];

/** Auto-completion catches up lessons of the last days nobody opened the site after; older misses are marked by hand */
const CATCH_UP_DAYS = 3;
const CATCH_UP_FROM = new Date(2026, 10, 1);

/** Birthday present (also checked by the server in src/lib/engine.js) */
const BIRTHDAY_BONUS = 200;
const BIRTHDAY_WINDOW_DAYS = 14;
// Birthdays before the new rules were handled by hand: no presents for them afterwards
const BIRTHDAY_AUTO_FROM = new Date(2026, 10, 4);

/** Secret titles were renamed (November 2026): old name -> new name, applied to students' saved titles */
const SECRET_TITLE_RENAMES = {
  'знаток слов': 'Словарный ниндзя',
  'знаток irregular': 'Укротитель глаголов',
  'знаток conditional': 'Мастер «если бы»',
  'архитектор условий': 'Архитектор миров',
  'повелитель времён': 'Хранитель времени',
  'гений времён': 'Повелитель Rampage',
  'мастер предложений': 'Инженер предложений',
  'повелитель предлогов': 'Снайпер предлогов',
  'знаток phrasal verbs': 'Фразовый хакер',
  'грамматический детектив': 'Грамматический детектив',
  'спринтер слов': 'Молния синонимов',
  'легенда мини-игр': 'Легенда Step Up'
};

/**
 * School year (set by the admin in «Учебный год», settings key schoolYear): a month of a group is 8 of its lessons
 * in a row, counted from the start of the year; the winter break is skipped. 2026–2027 (table «Месяц 2026-2027»):
 * for Mon/Thu groups November = 02.11–26.11 and 30.11 is the first lesson of December.
 */
const DEFAULT_SCHOOL_YEAR = { start: '2026-09-07', breakFrom: '2026-12-28', breakTo: '2027-01-10', end: '2027-06-30' };
const LESSONS_PER_MONTH = 8;
const MONTH_NAMES_RU = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const isIsoDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Icons of the secret titles (same as SECRET_TITLES in avatarCustomization.js) for the title shown on the avatar */
const SECRET_TITLE_ICONS = {
  'Словарный ниндзя': '🥷', 'Укротитель глаголов': '🐉', 'Мастер «если бы»': '🔮', 'Архитектор миров': '🏛️',
  'Хранитель времени': '⏳', 'Повелитель Rampage': '🌀', 'Инженер предложений': '🏗️', 'Снайпер предлогов': '🎯',
  'Фразовый хакер': '🚀', 'Грамматический детектив': '🕵️', 'Молния синонимов': '⚡',
  'Художник радуги': '🌈', 'Смотритель зоопарка': '🦒', 'Повелитель чисел': '🔢', 'Мастер дробей': '➗', 'Легенда Step Up': '👑'
};

/** Words for the word game when a student has no lesson words yet */
const DEFAULT_GAME_WORDS = [
  { word: 'Disappear', transcription: '[dɪsəˈpɪə]', translation: 'исчезать', example: 'She suddenly disappeared.' },
  { word: 'Adventure', transcription: '[ədˈventʃə]', translation: 'приключение', example: 'They went on an exciting adventure.' },
  { word: 'Challenge', transcription: '[ˈtʃælɪndʒ]', translation: 'вызов, испытание', example: 'It was a difficult challenge.' },
  { word: 'Knowledge', transcription: '[ˈnɒlɪdʒ]', translation: 'знания', example: 'Knowledge is power.' },
  { word: 'Celebrate', transcription: '[ˈselɪbreɪt]', translation: 'праздновать', example: 'We celebrate our victories.' },
  { word: 'Imagine', transcription: '[ɪˈmædʒɪn]', translation: 'воображать', example: 'Imagine the possibilities.' },
  { word: 'Discover', transcription: '[dɪˈskʌvə]', translation: 'открывать, исследовать', example: 'Scientists discover new planets.' },
  { word: 'Protect', transcription: '[prəˈtekt]', translation: 'защищать', example: 'We must protect our planet.' },
  { word: 'Improve', transcription: '[ɪmˈpruːv]', translation: 'улучшать', example: 'Practice helps improve your skills.' },
  { word: 'Inspire', transcription: '[ɪnˈspaɪə]', translation: 'вдохновлять', example: 'Her stories inspire everyone.' }
];

function readSession() {
  try {
    if (localStorage.getItem('crm_is_logged_in') !== 'true') return null;
    const role = localStorage.getItem('crm_current_role');
    if (!role) return null;
    const uid = role === 'admin' ? 'admin'
      : role === 'teacher' ? localStorage.getItem('crm_current_teacher_id')
      : localStorage.getItem('crm_current_student_id');
    return uid ? { role, uid } : null;
  } catch (e) {
    return null;
  }
}

function createEmptyState() {
  return {
    admin: { name: 'Администратор' },
    teachers: [],
    groups: [],
    students: [],
    schedule: [],
    pointRecords: [],
    purchases: [],
    shopItems: [],
    activityLogs: [],
    payments: {},
    attendance: {},
    textbookLessons: {},
    textbookVocabularyPool: {},
    textbooks: [],
    deletedStudents: [],
    deletedGroups: [],
    deletedTextbooks: [],
    vacationMode: false
  };
}

// ---------- School grade / college course ----------
export const GRADE_OPTIONS = [
  ...Array.from({ length: 11 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} класс` })),
  ...[1, 2, 3, 4].map(n => ({ value: `${n} курс`, label: `${n} курс (колледж / университет)` }))
];

/** '5 «А»', '-4 <<В>>', '9А' -> '5', '4', '9'; '2 курс' -> '2 курс'; '-' / '' -> '' */
export function normalizeGrade(raw) {
  const s = String(raw ?? '').trim();
  if (!s || /^[-–—.\s]+$/.test(s)) return '';
  const m = s.match(/\d+/);
  if (!m) return s;
  const n = Number(m[0]);
  if (/курс/i.test(s)) return n >= 1 && n <= 6 ? `${n} курс` : s;
  return n >= 1 && n <= 11 ? String(n) : s;
}

/** <select> with classes 1–11 and college courses 1–4 */
export function gradeSelectHtml(current, { required = false, name = 'grade' } = {}) {
  const cur = normalizeGrade(current);
  const opt = (o, text) => `<option value="${o.value}" ${cur === o.value ? 'selected' : ''}>${text}</option>`;
  return `
    <select name="${name}" class="form-control" ${required ? 'required' : ''}>
      <option value="" ${cur ? '' : 'selected'} ${required ? 'disabled' : ''}>${required ? 'Выберите класс или курс' : '— не указан —'}</option>
      <optgroup label="Школа">${GRADE_OPTIONS.filter(o => !o.value.includes('курс')).map(o => opt(o, o.label)).join('')}</optgroup>
      <optgroup label="Колледж / университет">${GRADE_OPTIONS.filter(o => o.value.includes('курс')).map(o => opt(o, o.value)).join('')}</optgroup>
    </select>`;
}

/** For display: '5' -> '5 класс' */
export function formatGrade(grade) {
  const g = normalizeGrade(grade);
  return /^\d+$/.test(g) ? `${g} класс` : g;
}

export function normalizePhone(rawPhone) {
  if (!rawPhone) return '';
  const digits = String(rawPhone).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 11 && (digits.startsWith('8') || digits.startsWith('7'))) {
    return '+7' + digits.slice(1);
  }
  if (digits.length === 10) {
    return '+7' + digits;
  }
  return '+' + digits;
}

export function formatPhoneForDisplay(rawPhone) {
  const norm = normalizePhone(rawPhone);
  if (norm.length === 12 && norm.startsWith('+7')) {
    const d = norm.slice(2);
    return `+7 (${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6, 8)}-${d.slice(8, 10)}`;
  }
  return rawPhone || '';
}

export const RUSSIAN_DAYS = [
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
  'Воскресенье'
];

export const RUSSIAN_DAYS_SHORT = [
  'Пн',
  'Вт',
  'Ср',
  'Чт',
  'Пт',
  'Сб',
  'Вс'
];


class Store {
  constructor() {
    this._gameOverlay = new Map();
    this.listeners = [];
    this._serverSynced = false;
    this._lastLocalSave = 0;
    this._lessonsModified = false;

    // Old versions kept the whole school database in the browser: remove those copies.
    LEGACY_STORAGE_KEYS.forEach(k => { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } });

    this.state = createEmptyState();
    this.materialize(this.state);

    this.sync = new SyncEngine({
      getState: () => this.state,
      setState: (next) => {
        this.state = next;
        // Not while the state is only the browser's cache: automatic awards would be decided on old data
        this._serverSynced = this.sync.fresh;
      },
      materialize: (next) => this.materialize(next),
      beforeDiff: (st) => this.prepareForDiff(st),
      getSession: () => readSession(),
      onRejected: (results) => this.handleRejectedChanges(results),
      onChange: () => {
        this.notify();
        this.runStaffAutomation();
      }
    });

    onUnauthorized(() => {
      if (typeof window !== 'undefined' && window.__stepupAuth) window.__stepupAuth.forceLogout();
    });

    if (readSession()) this.startSync();
    this.initAutoSync();
  }

  /** Start syncing with the server for the logged-in user */
  startSync() {
    this.sync.start();
  }

  /** Stop syncing and wipe local data (logout) */
  stopSync() {
    this.sync.stop({ clearCache: true });
    this.state = createEmptyState();
    this.materialize(this.state);
    this._serverSynced = false;
    this.notify();
  }

  whenReady() {
    return this.sync.whenReady();
  }

  isReady() {
    return this.sync.ready;
  }

  /** Normalisations that used to run on load/sync. Idempotent. */
  materialize(result) {
    const empty = createEmptyState();
    for (const [k, v] of Object.entries(empty)) {
      if (Array.isArray(v) && !Array.isArray(result[k])) result[k] = [];
      else if (v && typeof v === 'object' && !Array.isArray(v) && (!result[k] || typeof result[k] !== 'object' || Array.isArray(result[k]))) result[k] = { ...v };
    }
    if (typeof result.vacationMode !== 'boolean') result.vacationMode = false;

    this.normalizeFilesTarget(result);
    this.normalizeShopAndStudentBalances(result);
    this.normalizeGroupConductedLessons(result);
    this.ensureVocabularyPoolSynced(result);
    this.applyMasteredWords(result);
    this.normalizeRecurringSchedule(result);
    this.renameSecretTitles(result);
    this.recalculateBalances(result);
    return result;
  }

  /** Old secret title names -> current ones (unlocked lists, game stats and the title shown on the avatar) */
  renameSecretTitles(target) {
    const rename = (t) => (typeof t === 'string' && SECRET_TITLE_RENAMES[t]) || t;
    const renameList = (list) => {
      if (!Array.isArray(list) || !list.some(t => SECRET_TITLE_RENAMES[t] && SECRET_TITLE_RENAMES[t] !== t)) return list;
      return [...new Set(list.map(rename))];
    };
    (target?.students || []).forEach(s => {
      if (!s) return;
      const titles = renameList(s.unlockedTitles);
      if (titles !== s.unlockedTitles) { s.unlockedTitles = titles; this._titlesRenamed = true; }
      if (s.gameStats) {
        const secret = renameList(s.gameStats.unlockedSecretTitles);
        if (secret !== s.gameStats.unlockedSecretTitles) { s.gameStats.unlockedSecretTitles = secret; this._titlesRenamed = true; }
      }
      // The title on the avatar is stored with its icon ('📖 знаток слов'): new icon + new name
      if (typeof s.studentTitle === 'string' && s.studentTitle) {
        const old = Object.keys(SECRET_TITLE_RENAMES).find(o => SECRET_TITLE_RENAMES[o] !== o && (s.studentTitle === o || s.studentTitle.endsWith(' ' + o)));
        if (old) {
          const icon = SECRET_TITLE_ICONS[SECRET_TITLE_RENAMES[old]];
          s.studentTitle = icon ? `${icon} ${SECRET_TITLE_RENAMES[old]}` : SECRET_TITLE_RENAMES[old];
          this._titlesRenamed = true;
        }
      }
    });
  }

  /** Balances = sum of point records - active purchases (same formula as the server ledger) */
  recalculateBalances(target) {
    if (!Array.isArray(target.students) || !Array.isArray(target.pointRecords)) return;
    const pointSums = new Map();
    const lifetimeSums = new Map();
    target.pointRecords.forEach(r => {
      if (!r || !r.studentId) return;
      const pts = Number(r.points) || 0;
      pointSums.set(r.studentId, (pointSums.get(r.studentId) || 0) + pts);
      if (pts > 0 && !r.excludeFromRating) lifetimeSums.set(r.studentId, (lifetimeSums.get(r.studentId) || 0) + pts);
    });
    const spentSums = new Map();
    (target.purchases || []).forEach(p => {
      if (p && p.studentId && p.status !== 'cancelled') {
        spentSums.set(p.studentId, (spentSums.get(p.studentId) || 0) + (Number(p.itemPrice) || Number(p.price) || 0));
      }
    });
    target.students.forEach(s => {
      // Classmates seen by a student only carry public totals (their point records are not complete)
      if (!pointSums.has(s.id) && !spentSums.has(s.id) && typeof s.totalPoints === 'number') return;
      const net = Math.max(0, (pointSums.get(s.id) || 0) - (spentSums.get(s.id) || 0));
      s.totalPoints = net;
      s.lifetimePoints = Math.max(net, lifetimeSums.get(s.id) || 0);
    });
  }

  /** Persist "mastered" vocabulary flags compactly (the per-student pool itself is derived data) */
  prepareForDiff(target) {
    (target?.students || []).forEach(s => {
      if (!s || !s.vocabularyPool || typeof s.vocabularyPool !== 'object') return;
      const mastered = {};
      for (const [tb, words] of Object.entries(s.vocabularyPool)) {
        if (!Array.isArray(words)) continue;
        const list = [...new Set(words.filter(w => w && w.isMastered && w.word).map(w => String(w.word).toLowerCase().trim()))].sort();
        if (list.length) mastered[tb] = list;
      }
      const prev = s.masteredWords || {};
      if (JSON.stringify(prev) !== JSON.stringify(mastered)) {
        if (Object.keys(mastered).length || Object.keys(prev).length) s.masteredWords = mastered;
      }
    });
  }

  applyMasteredWords(target) {
    (target?.students || []).forEach(s => {
      if (!s || !s.masteredWords || !s.vocabularyPool) return;
      for (const [tb, words] of Object.entries(s.masteredWords)) {
        const pool = s.vocabularyPool[tb];
        if (!Array.isArray(pool) || !Array.isArray(words)) continue;
        const set = new Set(words);
        pool.forEach(w => { if (w && w.word) w.isMastered = set.has(String(w.word).toLowerCase().trim()); });
      }
    });
  }

  handleRejectedChanges(results) {
    const reasons = [...new Set((results || []).map(r => r.reason).filter(Boolean))];
    logger.warn('Server rejected changes: ' + reasons.join('; '));
    // Another device gave the birthday present first: nothing went wrong and nobody asked for it by hand
    if (reasons.length && reasons.every(r => r === 'Бонус ко дню рождения уже начислен в этом году')) return;
    try {
      toast.warning('Часть изменений не сохранена: ' + (reasons.slice(0, 2).join('; ') || 'нет прав'));
    } catch (e) { /* ignore */ }
  }

  // ---------------- Students belong to teachers ----------------
  // A student belongs to the teacher of their group; a student without a group — to the teacher who added them.
  // Teachers see only their own students / groups / lessons; the admin sees everyone or picks a teacher.
  // (Interface only: all data stays in the database for reports and analysis.)

  /** Teacher id that limits the lists right now, or null for "everyone" */
  scopeTeacherId() {
    const s = readSession();
    if (!s) return null;
    if (s.role === 'teacher') return s.uid;
    if (s.role === 'admin') {
      try { return localStorage.getItem('stepup_admin_teacher_filter') || null; } catch (e) { return null; }
    }
    return null;
  }

  setAdminTeacherFilter(teacherId) {
    try {
      if (teacherId && teacherId !== 'all') localStorage.setItem('stepup_admin_teacher_filter', teacherId);
      else localStorage.removeItem('stepup_admin_teacher_filter');
    } catch (e) { /* ignore */ }
    this.notify();
  }

  studentOwnerId(student) {
    if (!student) return null;
    const group = student.groupId ? (this.state.groups || []).find(g => g.id === student.groupId) : null;
    return (group && group.teacherId) || student.teacherId || null;
  }

  isStudentInScope(student, teacherId = this.scopeTeacherId()) {
    if (!teacherId) return true;
    const owner = this.studentOwnerId(student);
    return !owner || owner === teacherId; // students nobody owns yet stay visible to everyone
  }

  isStaffSession() {
    const s = readSession();
    return Boolean(s && (s.role === 'admin' || s.role === 'teacher'));
  }

  runStaffAutomation() {
    if (!this.isStaffSession() || this._automationRunning) return;
    this._automationRunning = true;
    try { this.removeGeneratedYearlyLessons(); } catch (e) { /* ignore */ }
    try { this.autoCompletePastLessons(); } catch (e) { /* ignore */ }
    try { this.normalizeAllGrades(); } catch (e) { /* ignore */ }
    try { this.awardMissedBirthdayBonuses(); } catch (e) { /* ignore */ }
    // Renamed secret titles are applied on load; a staff browser stores them on the server
    if (this._titlesRenamed && this._serverSynced) { this._titlesRenamed = false; this.saveState(); }
    try { this.awardMonthlyLeaders(); } catch (e) { /* ignore */ }
    this._automationRunning = false;
  }

  /**
   * One-time cleanup: creating a group used to add 80 one-off 'sch-' lessons on Mon/Thu 16:00
   * (dates from 07.09), which nobody chose and which could only be deleted one by one.
   * Real schedules are weekly 'rec-' lessons, so every generated lesson is removed.
   */
  removeGeneratedYearlyLessons() {
    if (this._generatedLessonsRemoved || !this._serverSynced) return;
    this._generatedLessonsRemoved = true;
    const isGenerated = (l) => l && !l.isRecurring && String(l.id || '').startsWith('sch-') && l.monthNumber;
    const generated = (this.state.schedule || []).filter(isGenerated);
    if (!generated.length) return;

    this.state.schedule = this.state.schedule.filter(l => !isGenerated(l));
    const groupIds = new Set(generated.map(l => l.groupId));
    (this.state.groups || []).forEach(g => {
      // The generator also wrote its defaults into the group card; drop them, keep anything set by hand
      if (groupIds.has(g.id) && g.scheduleDays === 'пн-чт' && g.scheduleTime === '16:00 - 17:00') {
        delete g.scheduleDays;
        delete g.scheduleTime;
      }
    });
    this.logActivity({
      type: 'lesson',
      title: 'Очищено автосозданное расписание',
      details: `Удалено ${generated.length} уроков, созданных автоматически вместе с группами (Пн/Чт 16:00)`
    });
    this.saveState(true);
  }

  /** One-time cleanup of the free-text class field: keep only the number (letters removed) */
  normalizeAllGrades() {
    if (this._gradesNormalized || !this._serverSynced) return;
    this._gradesNormalized = true;
    let changed = false;
    (this.state.students || []).forEach(s => {
      if (s.grade !== undefined) {
        const g = normalizeGrade(s.grade);
        if (g !== s.grade) { s.grade = g; changed = true; }
      }
      // Titles bought from the profile window were saved as 'Титул «name»': keep just the name
      if (Array.isArray(s.unlockedTitles) && s.unlockedTitles.some(t => /^Титул «.+»$/.test(t))) {
        s.unlockedTitles = [...new Set(s.unlockedTitles.map(t => t.replace(/^Титул «(.+)»$/, '$1')))];
        changed = true;
      }
      if (typeof s.studentTitle === 'string' && /^Титул «.+»$/.test(s.studentTitle)) {
        s.studentTitle = s.studentTitle.replace(/^Титул «(.+)»$/, '$1');
        changed = true;
      }
    });
    // Purchases from the profile window were named 'Титул «name»' / 'Рамка «name»' (the type is shown separately)
    (this.state.purchases || []).forEach(p => {
      if (p && typeof p.itemName === 'string' && /^(Титул|Рамка) «.+»$/.test(p.itemName)) {
        p.itemName = p.itemName.replace(/^(?:Титул|Рамка) «(.+)»$/, '$1');
        changed = true;
      }
    });
    if (changed) this.saveState();
  }

  /** Kept for compatibility: refresh data from the server */
  async syncWithServer() {
    return this.sync.pull({ full: true });
  }

  initAutoSync() {
    if (typeof window === 'undefined') return;
    window.addEventListener('focus', () => this.runStaffAutomation());
    setInterval(() => {
      if (!document.hidden) this.runStaffAutomation();
    }, 60000);
  }

  normalizeFilesTarget(obj) {
    if (!obj || !obj.textbookLessons) return;
    for (const tb of Object.values(obj.textbookLessons)) {
      if (!tb) continue;
      for (const m of Object.values(tb)) {
        if (!m) continue;
        for (const l of Object.values(m)) {
          if (!l || !Array.isArray(l.files)) continue;
          l.files.forEach(f => {
            if (!f.target) {
              const name = (f.name || '').toLowerCase();
              const isWord = name.endsWith('.docx') || name.endsWith('.doc') || name.endsWith('.docm') || name.endsWith('.dotx') || f.type === 'document';
              f.target = isWord ? 'teacher_admin' : 'student';
            }
          });
        }
      }
    }
  }

  normalizeShopAndStudentBalances(obj) {
    if (!obj) return;
    if (!obj.shopItems || !Array.isArray(obj.shopItems)) {
      obj.shopItems = [
        {
          id: 'item-stickers',
          name: 'Стикерпак «Step Up English»',
          description: 'Набор виниловых ярких наклеек для ноутбука, тетрадей и телефона',
          price: 120,
          category: 'staff',
          photoUrl: 'https://images.unsplash.com/photo-1572375992501-4b0892d50c69?w=400&auto=format&fit=crop&q=80',
          createdAt: '2026-09-01T10:00:00.000Z'
        },
        {
          id: 'item-notebook',
          name: 'Фирменный блокнот + ручка',
          description: 'Удобный блокнот в твердом переплете с логотипом школы для конспектов и словаря',
          price: 250,
          category: 'staff',
          photoUrl: 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=400&auto=format&fit=crop&q=80',
          createdAt: '2026-09-01T10:00:00.000Z'
        },
        {
          id: 'item-mug',
          name: 'Термокружка школы',
          description: 'Металлическая термокружка 450 мл, сохраняет тепло до 8 часов',
          price: 400,
          category: 'staff',
          photoUrl: 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=400&auto=format&fit=crop&q=80',
          createdAt: '2026-09-01T10:00:00.000Z'
        },
        {
          id: 'item-lesson',
          name: 'Сертификат: Индивидуальный урок',
          description: '1 персональное занятие с преподавателем (разговорная практика или грамматика)',
          price: 600,
          category: 'staff',
          photoUrl: 'https://images.unsplash.com/photo-1434030216411-0b793f4b4173?w=400&auto=format&fit=crop&q=80',
          createdAt: '2026-09-01T10:00:00.000Z'
        },
        {
          id: 'item-hoodie',
          name: 'Фирменная толстовка (Hoodie)',
          description: 'Теплое качественное худи оверсайз с вышивкой Step Up English',
          price: 800,
          category: 'staff',
          photoUrl: 'https://images.unsplash.com/photo-1556905055-8f358a7a47b2?w=400&auto=format&fit=crop&q=80',
          createdAt: '2026-09-01T10:00:00.000Z'
        }
      ];
    }
    if (!obj.purchases || !Array.isArray(obj.purchases)) {
      obj.purchases = [];
    }
    if (Array.isArray(obj.students)) {
      obj.students.forEach(s => {
        if (s.totalPoints === undefined || s.totalPoints === null) {
          s.totalPoints = 0;
        }
        if (s.lifetimePoints === undefined || s.lifetimePoints === null) {
          s.lifetimePoints = Math.max(0, s.totalPoints || 0);
        }
        if (!Array.isArray(s.unlockedAvatars)) {
          s.unlockedAvatars = s.avatarUrl ? [s.avatarUrl] : [];
        }
        if (!Array.isArray(s.unlockedFrames)) {
          s.unlockedFrames = ['frame-none'];
          if (s.avatarFrame && s.avatarFrame !== 'frame-none') {
            s.unlockedFrames.push(s.avatarFrame);
          }
        }
        if (!Array.isArray(s.unlockedTitles)) {
          s.unlockedTitles = s.studentTitle ? [s.studentTitle] : [];
        }
      });
    }
  }

  normalizeGroupConductedLessons(obj) {
    if (!obj || !Array.isArray(obj.groups)) return false;
    let changed = false;

    // September lessons 1..8
    const septemberKeys = ['1-1', '1-2', '1-3', '1-4', '1-5', '1-6', '1-7', '1-8'];

    obj.groups.forEach(group => {
      if (!Array.isArray(group.conductedLessons)) {
        group.conductedLessons = [];
        changed = true;
      }

      // If group had early lessons conducted (e.g. 1-1, 1-2, 1-3) which were conducted in October:
      // ensure October lessons 2-1..2-N are marked as well
      const hadOnlyEarlyLessons = group.conductedLessons.length >= 1 && group.conductedLessons.every(k => k.startsWith('1-'));
      if (hadOnlyEarlyLessons && group.conductedLessons.length <= 4) {
        const count = group.conductedLessons.length;
        for (let l = 1; l <= count; l++) {
          const octKey = `2-${l}`;
          if (!group.conductedLessons.includes(octKey)) {
            group.conductedLessons.push(octKey);
            changed = true;
          }
        }
      }

      // Ensure all September lessons are marked as conducted for all groups
      septemberKeys.forEach(k => {
        if (!group.conductedLessons.includes(k)) {
          group.conductedLessons.push(k);
          changed = true;
        }
      });

      // Rebuild from the per-lesson marks (see deriveConductedLessons), sorted chronologically
      const derived = this.deriveConductedLessons(group);
      if (derived.join() !== group.conductedLessons.join()) {
        group.conductedLessons = derived;
        changed = true;
      }
    });

    return changed;
  }

  saveState(immediate = false) {
    this._lastLocalSave = Date.now();
    this._lessonsModified = false;
    this.notify();
    this.sync.schedulePush(immediate);
  }

  subscribe(listener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  notify() {
    this._lessonMonthsCache = null; // the schedule may have changed
    this._ratingCache = null; // point records may have changed
    for (const listener of this.listeners) {
      try {
        listener(this.state);
      } catch (err) {
        console.error('Error in store listener:', err);
      }
    }
  }

  logActivity({ type = 'system', title, details = '', authorName = null, authorRole = null }) {
    if (!this.state) this.state = {};
    if (!Array.isArray(this.state.activityLogs)) {
      this.state.activityLogs = [];
    }

    const currentTeacherId = (typeof localStorage !== 'undefined') ? localStorage.getItem('crm_current_teacher_id') : null;
    const teacher = currentTeacherId ? this.getTeacherById(currentTeacherId) : null;
    const currentRole = (typeof localStorage !== 'undefined') ? (localStorage.getItem('crm_current_role') || 'system') : 'system';

    let resolvedAuthor = authorName;
    let resolvedRole = authorRole || currentRole;

    if (!resolvedAuthor) {
      if (currentRole === 'teacher' && teacher) {
        resolvedAuthor = teacher.fullName;
      } else if (currentRole === 'admin') {
        resolvedAuthor = this.state.admin?.name || 'Администратор';
      } else {
        resolvedAuthor = 'Система';
      }
    }

    const entry = {
      id: 'act-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      timestamp: new Date().toISOString(),
      type, // 'lesson' | 'points' | 'auth' | 'student' | 'system'
      title: String(title || ''),
      details: String(details || ''),
      authorName: resolvedAuthor,
      authorRole: resolvedRole
    };

    this.state.activityLogs.unshift(entry);
    if (this.state.activityLogs.length > 300) {
      this.state.activityLogs = this.state.activityLogs.slice(0, 300);
    }

    logger.info(`[Activity:${type}] ${title}: ${details}`);
    return entry;
  }

  getActivityLogs(filter = {}) {
    let logs = this.state.activityLogs || [];
    if (filter.type && filter.type !== 'all') {
      logs = logs.filter(l => l.type === filter.type);
    }
    return logs;
  }

  /** Admin: replace all server data with a backup file (exportJSON / /api/admin export / old db.json) */
  async restoreBackup(backupState) {
    const res = await apiRequest('/api/admin', { body: { action: 'import', state: backupState }, timeoutMs: 0 });
    this.sync.stop({ clearCache: true });
    return res;
  }

  // --- Auth & Lookup Helpers ---
  getStudentPin(student) {
    if (!student) return '1234';
    if (student.pin && /^\d{4}$/.test(String(student.pin).trim())) {
      return String(student.pin).trim();
    }
    // Generate deterministic 4-digit PIN from student ID
    let hash = 5381;
    const seed = String(student.id || '') + String(student.phone || '') + 'ep-pin-salt';
    for (let i = 0; i < seed.length; i++) {
      hash = ((hash << 5) + hash) + seed.charCodeAt(i);
      hash = hash & hash;
    }
    return String(Math.abs(hash) % 9000 + 1000);
  }

  setStudentPin(studentId, newPin) {
    const cleanPin = String(newPin || '').trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      return { success: false, message: 'PIN-код должен состоять ровно из 4 цифр' };
    }
    const student = this.getStudentById(studentId);
    if (!student) {
      return { success: false, message: 'Ученик не найден' };
    }
    this.updateStudent(studentId, { pin: cleanPin });
    return { success: true, pin: cleanPin };
  }

  findStudentByPhone(phoneQuery) {
    const targetNorm = normalizePhone(phoneQuery);
    if (!targetNorm || targetNorm.length < 5) return null;

    return (this.state.students || []).find(s => {
      if (s.status !== 'active') return false;
      const sPhone = normalizePhone(s.phone);
      const sParentPhone = normalizePhone(s.parentPhone);
      return sPhone === targetNorm || sParentPhone === targetNorm;
    }) || null;
  }

  findTeacherByPhone(phoneQuery) {
    const targetNorm = normalizePhone(phoneQuery);
    if (!targetNorm || targetNorm.length < 5) return null;

    return (this.state.teachers || []).find(t => {
      if (t.status !== 'active') return false;
      return normalizePhone(t.phone) === targetNorm;
    }) || null;
  }

  // --- File Upload Service ---
  /**
   * Upload a file to the school storage (Cloudflare R2 via /api/files).
   * Returns { id, name, type, target, url, download_url, size } — the format lessons have always used.
   */
  async uploadFileToServer(file, targetCategory = null, options = {}) {
    if (!file) return null;
    const cfg = await getServerConfig().catch(() => ({}));
    const maxMb = cfg.uploadMaxMb || 95;
    const name = file.name || 'file';
    if (file.size > maxMb * 1024 * 1024) {
      throw new Error(`Файл больше ${maxMb} МБ — сожмите его или разделите на части`);
    }
    if (name.toLowerCase().endsWith('.wma')) {
      toast.warning('Формат WMA не воспроизводится в браузерах. Файл будет доступен только для скачивания — лучше загрузите MP3.');
    }
    const lower = name.toLowerCase();
    const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '';
    const AUDIO = ['.mp3', '.wav', '.wma', '.ogg', '.oga', '.m4a', '.aac', '.flac', '.weba', '.webm', '.opus'];
    const IMAGE = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'];
    const folder = options.folder || (AUDIO.includes(ext) ? 'audio' : (IMAGE.includes(ext) ? 'images' : 'materials'));
    const params = new URLSearchParams({ name, folder });
    if (targetCategory) params.set('target', targetCategory);

    const resp = await fetch('/api/files?' + params.toString(), {
      method: 'PUT',
      body: file,
      credentials: 'same-origin',
      headers: { 'Content-Type': file.type || 'application/octet-stream' }
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json.success) throw new Error(json.error || `Ошибка загрузки файла (${resp.status})`);
    return json.file;
  }

  // =========================================================================
  // Windows Explorer Hierarchy: Textbook -> 10 Months -> 8 Lessons -> Files
  // =========================================================================
  
  getTextbooks() {
    const deleted = new Set(this.state?.deletedTextbooks || []);
    const fromSeed = Object.keys(this.state?.textbookLessons || {}).filter(tb => !deleted.has(tb));
    const fromGroups = (this.state?.groups || []).map(g => g.textbook).filter(tb => tb && !deleted.has(tb));
    const fromStudents = (this.state?.students || []).map(s => s.textbook).filter(tb => tb && !deleted.has(tb));
    const combined = [...new Set([...fromSeed, ...fromGroups, ...fromStudents])];
    return combined.sort((a, b) => a.localeCompare(b, 'ru'));
  }

  addTextbook(name) {
    const trimmed = (name || '').trim();
    if (!trimmed) return false;
    if (!this.state.textbookLessons) this.state.textbookLessons = {};
    if (!this.state.textbookLessons[trimmed]) {
      this.state.textbookLessons[trimmed] = {};
    }
    if (Array.isArray(this.state.deletedTextbooks)) {
      this.state.deletedTextbooks = this.state.deletedTextbooks.filter(tb => tb !== trimmed);
    }
    this._lessonsModified = true;
    this.saveState();
    return true;
  }

  deleteTextbook(name) {
    if (!name) return false;
    // 1. Remove from textbookLessons
    if (this.state.textbookLessons && this.state.textbookLessons[name]) {
      delete this.state.textbookLessons[name];
    }
    // 2. Remove from any groups that used this textbook
    if (this.state.groups) {
      this.state.groups.forEach(g => {
        if (g.textbook === name) g.textbook = '';
      });
    }
    // 3. Remove from any students that had this textbook assigned
    if (this.state.students) {
      this.state.students.forEach(s => {
        if (s.textbook === name) s.textbook = '';
      });
    }
    // 4. Remove from textbookVocabularyPool
    if (this.state.textbookVocabularyPool && this.state.textbookVocabularyPool[name]) {
      delete this.state.textbookVocabularyPool[name];
    }
    // 5. Track in deletedTextbooks so syncWithServer & INITIAL_DATA won't resurrect it
    if (!Array.isArray(this.state.deletedTextbooks)) {
      this.state.deletedTextbooks = [];
    }
    if (!this.state.deletedTextbooks.includes(name)) {
      this.state.deletedTextbooks.push(name);
    }
    this._lessonsModified = true;
    this.saveState(true);
    return true;
  }

  getMonthsForTextbook(textbookName) {
    const tbData = (this.state.textbookLessons && this.state.textbookLessons[textbookName]) || {};
    
    return MONTH_NAMES.map(m => {
      const monthData = tbData[m.num] || {};
      let conductedCount = 0;
      let filesCount = 0;
      
      for (let i = 1; i <= 8; i++) {
        const lesson = monthData[i];
        if (lesson) {
          if (lesson.isConducted) conductedCount++;
          if (lesson.files) filesCount += lesson.files.length;
        }
      }

      return {
        ...m,
        conductedCount,
        totalLessons: 8,
        filesCount
      };
    });
  }

  getLessonsForMonth(textbookName, monthNumber) {
    const mNum = Number(monthNumber);
    const tbData = (this.state.textbookLessons && this.state.textbookLessons[textbookName]) || {};
    const monthData = tbData[mNum] || {};

    const lessons = [];
    for (let i = 1; i <= 8; i++) {
      const lessonData = monthData[i] || {
        topic: `Урок ${i}: Материалы темы месяца`,
        isConducted: false,
        homework: { text: "", deadline: "к следующему уроку" },
        vocabulary: [],
        files: []
      };

      lessons.push({
        lessonNumber: i,
        monthNumber: mNum,
        textbookName,
        topic: lessonData.topic,
        isConducted: lessonData.isConducted || false,
        homework: lessonData.homework || { text: "", deadline: "к следующему уроку" },
        vocabulary: lessonData.vocabulary || [],
        files: lessonData.files || []
      });
    }

    return lessons;
  }

  getLessonDetails(textbookName, monthNumber, lessonNumber) {
    const mNum = Number(monthNumber);
    const lNum = Number(lessonNumber);
    const tbData = (this.state.textbookLessons && this.state.textbookLessons[textbookName]) || {};
    const monthData = tbData[mNum] || {};

    const lessonData = monthData[lNum] || {
      topic: `Урок ${lNum}: Тема занятия`,
      isConducted: false,
      homework: { text: "", deadline: "к следующему уроку" },
      vocabulary: [],
      files: []
    };

    return {
      textbookName,
      monthNumber: mNum,
      lessonNumber: lNum,
      ...lessonData
    };
  }

  saveLessonDetails(textbookName, monthNumber, lessonNumber, data) {
    const mNum = Number(monthNumber);
    const lNum = Number(lessonNumber);

    if (!this.state.textbookLessons) this.state.textbookLessons = {};
    if (!this.state.textbookLessons[textbookName]) this.state.textbookLessons[textbookName] = {};
    if (!this.state.textbookLessons[textbookName][mNum]) this.state.textbookLessons[textbookName][mNum] = {};

    this.state.textbookLessons[textbookName][mNum][lNum] = {
      ...this.state.textbookLessons[textbookName][mNum][lNum],
      ...data,
      updatedAt: new Date().toISOString()
    };

    this._lessonsModified = true;
    this.saveState(true);
    return this.state.textbookLessons[textbookName][mNum][lNum];
  }

  conductLessonByHierarchy(textbookName, monthNumber, lessonNumber) {
    const details = this.getLessonDetails(textbookName, monthNumber, lessonNumber);
    details.isConducted = true;
    details.conductedAt = new Date().toISOString();
    this.saveLessonDetails(textbookName, monthNumber, lessonNumber, details);
    try {
      this.syncVocabularyPoolForLesson(textbookName, monthNumber, lessonNumber);
    } catch (err) {
      console.warn('⚠️ syncVocabularyPoolForLesson warning:', err);
    }
    return details;
  }

  getEffectiveHomeworkForLesson(textbookName, monthNumber, lessonNumber) {
    if (!textbookName || !monthNumber || !lessonNumber) return null;
    const currentLesson = this.getLessonDetails(textbookName, monthNumber, lessonNumber);
    const currentText = (currentLesson?.homework?.text || '').trim();

    if (currentText.length > 0) {
      return {
        text: currentLesson.homework.text,
        deadline: currentLesson.homework.deadline || 'к следующему уроку',
        isFromPrevious: false,
        sourceLesson: currentLesson
      };
    }

    // Homework in this lesson is empty! Find preceding lesson with homework.
    const tbData = (this.state.textbookLessons && this.state.textbookLessons[textbookName]) || {};
    const curM = Number(monthNumber);
    const curL = Number(lessonNumber);

    // Search backwards (this month, then previous months) for the NEAREST earlier lesson with homework.
    // (Earlier versions preferred lessons marked "conducted" for the whole textbook, which could jump back
    // to a much older lesson, e.g. September lesson 1 instead of October lesson 6.)
    for (let m = curM; m >= 1; m--) {
      const monthData = tbData[m];
      if (!monthData) continue;
      const maxL = (m === curM) ? (curL - 1) : 8;
      for (let l = maxL; l >= 1; l--) {
        const cand = monthData[l];
        if (!cand) continue;
        const candText = (cand.homework?.text || '').trim();
        if (candText.length > 0) {
          return {
            text: cand.homework.text,
            deadline: (currentLesson?.homework?.deadline && currentLesson.homework.deadline !== 'к следующему уроку')
              ? currentLesson.homework.deadline
              : (cand.homework.deadline || 'к следующему уроку'),
            isFromPrevious: true,
            sourceLesson: {
              textbookName,
              monthNumber: m,
              monthName: MONTH_NAMES.find(mn => mn.num === m)?.name || `Месяц ${m}`,
              lessonNumber: l,
              ...cand
            }
          };
        }
      }
    }

    return {
      text: '',
      deadline: currentLesson?.homework?.deadline || 'к следующему уроку',
      isFromPrevious: false,
      sourceLesson: currentLesson
    };
  }

  getLatestUnlockedLessonForTextbook(textbookName) {
    if (!textbookName) return null;
    const tbData = (this.state.textbookLessons && this.state.textbookLessons[textbookName]) || {};

    let latest = null;
    // Iterate through months 1..10, then lessons 1..8
    for (let m = 1; m <= 10; m++) {
      const monthData = tbData[m];
      if (monthData) {
        for (let l = 1; l <= 8; l++) {
          const lesson = monthData[l];
          if (lesson && lesson.isConducted) {
            latest = {
              textbookName,
              monthNumber: m,
              monthName: MONTH_NAMES.find(mn => mn.num === m)?.name || `Месяц ${m}`,
              lessonNumber: l,
              ...lesson
            };
          }
        }
      }
    }

    if (latest) {
      const effHw = this.getEffectiveHomeworkForLesson(textbookName, latest.monthNumber, latest.lessonNumber);
      latest.effectiveHomework = effHw;
      if (effHw && effHw.isFromPrevious && (!latest.homework?.text || !latest.homework.text.trim())) {
        latest.homework = {
          ...(latest.homework || {}),
          text: effHw.text,
          deadline: effHw.deadline,
          isFromPrevious: true,
          sourceLesson: effHw.sourceLesson
        };
      }
    }

    return latest;
  }

  getGroupConductedLessons(groupId) {
    if (!groupId) return [];
    const group = this.getGroupById(groupId);
    if (!group) return [];
    if (!Array.isArray(group.conductedLessons)) {
      group.conductedLessons = [];
    }
    return group.conductedLessons;
  }

  isLessonConductedForGroup(groupId, monthNumber, lessonNumber) {
    if (!groupId) return false;
    const group = this.getGroupById(groupId);
    if (!group) return false;
    const key = `${Number(monthNumber)}-${Number(lessonNumber)}`;
    if (Array.isArray(group.conductedLessons)) {
      return group.conductedLessons.includes(key);
    }
    return false;
  }

  /**
   * Conducted textbook lessons of a group. group.conductedLessons is a whole array, and the sync sends a changed
   * array as one value: two devices marking lessons at about the same time overwrote each other (a lesson done
   * by the automation on one device disappeared when another device saved its older list). Every mark is now
   * also kept in group.conductedMap = { '3-1': true | false }, which syncs key by key, and the list is rebuilt
   * from it: map 'true' keys + array keys the map does not mention (older clients) − map 'false' keys.
   */
  deriveConductedLessons(group) {
    const map = group.conductedMap && typeof group.conductedMap === 'object' ? group.conductedMap : {};
    const keys = new Set((Array.isArray(group.conductedLessons) ? group.conductedLessons : []).filter(k => map[k] !== false));
    Object.entries(map).forEach(([k, on]) => { if (on) keys.add(k); });
    return [...keys].sort((a, b) => {
      const [mA, lA] = a.split('-').map(Number);
      const [mB, lB] = b.split('-').map(Number);
      return (mA * 100 + lA) - (mB * 100 + lB);
    });
  }

  markGroupLesson(group, key, isConducted) {
    group.conductedMap = { ...(group.conductedMap || {}), [key]: Boolean(isConducted) };
    group.conductedLessons = this.deriveConductedLessons(group);
  }

  setGroupLessonConducted(groupId, monthNumber, lessonNumber, isConducted) {
    if (!groupId) return false;
    const group = this.getGroupById(groupId);
    if (!group) return false;
    const key = `${Number(monthNumber)}-${Number(lessonNumber)}`;
    this.markGroupLesson(group, key, isConducted);
    if (isConducted) {
      try {
        if (group.textbook) {
          this.syncVocabularyPoolForGroupLesson(groupId, group.textbook, monthNumber, lessonNumber);
        }
      } catch (err) {
        console.warn('⚠️ syncVocabularyPoolForGroupLesson warning:', err);
      }
    }

    this.saveState(true);
    return true;
  }

  setGroupMonthConducted(groupId, monthNumber, isConducted = true) {
    if (!groupId) return false;
    const group = this.getGroupById(groupId);
    if (!group) return false;
    const m = Number(monthNumber);
    for (let l = 1; l <= 8; l++) {
      this.markGroupLesson(group, `${m}-${l}`, isConducted);
      if (isConducted && group.textbook) {
        try {
          this.syncVocabularyPoolForGroupLesson(groupId, group.textbook, m, l);
        } catch (_) {}
      }
    }
    this.saveState(true);
    return true;
  }

  syncVocabularyPoolForGroupLesson(groupId, textbookName, monthNumber, lessonNumber) {
    if (!groupId || !textbookName || !monthNumber || !lessonNumber) return;
    const details = this.getLessonDetails(textbookName, monthNumber, lessonNumber);
    if (!details || !Array.isArray(details.vocabulary) || details.vocabulary.length === 0) return;

    if (!this.state.textbookVocabularyPool) {
      this.state.textbookVocabularyPool = {};
    }
    if (!this.state.textbookVocabularyPool[textbookName]) {
      this.state.textbookVocabularyPool[textbookName] = [];
    }

    const conductedTime = new Date().toISOString();
    const nowIso = new Date().toISOString();

    // 1. Sync to global textbook vocabulary pool (for general word bank)
    details.vocabulary.forEach(v => {
      if (!v || !v.word || !v.word.trim()) return;
      const cleanWord = v.word.trim();
      const existing = this.state.textbookVocabularyPool[textbookName].find(
        item => item.word.toLowerCase().trim() === cleanWord.toLowerCase()
      );
      if (!existing) {
        this.state.textbookVocabularyPool[textbookName].push({
          id: `vocab-${textbookName}-${monthNumber}-${lessonNumber}-${cleanWord.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
          word: cleanWord,
          transcription: (v.transcription || '').trim(),
          translation: (v.translation || '').trim(),
          example: (v.example || '').trim(),
          textbook: textbookName,
          monthNumber: Number(monthNumber),
          lessonNumber: Number(lessonNumber),
          conductedAt: conductedTime,
          dateAdded: conductedTime
        });
      }
    });

    // 2. Sync specifically to students of this group
    const groupStudents = (this.state.students || []).filter(s => s.groupId === groupId);

    groupStudents.forEach(student => {
      if (!student.vocabularyPool) student.vocabularyPool = {};
      if (!student.vocabularyPool[textbookName]) student.vocabularyPool[textbookName] = [];
      if (!student.textbooksStudied) student.textbooksStudied = [];
      if (!student.textbooksStudied.includes(textbookName)) {
        student.textbooksStudied.push(textbookName);
      }

      details.vocabulary.forEach(v => {
        if (!v || !v.word || !v.word.trim()) return;
        const cleanWord = v.word.trim();
        const wordExists = student.vocabularyPool[textbookName].some(
          item => item.word.toLowerCase().trim() === cleanWord.toLowerCase()
        );
        if (!wordExists) {
          student.vocabularyPool[textbookName].push({
            id: `vocab-${student.id}-${textbookName}-${monthNumber}-${lessonNumber}-${cleanWord.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
            word: cleanWord,
            transcription: (v.transcription || '').trim(),
            translation: (v.translation || '').trim(),
            example: (v.example || '').trim(),
            textbook: textbookName,
            monthNumber: Number(monthNumber),
            lessonNumber: Number(lessonNumber),
            conductedAt: conductedTime,
            dateAdded: nowIso,
            isMastered: false
          });
        }
      });
    });
  }

  getLatestUnlockedLessonForGroup(groupId) {
    if (!groupId) return null;
    const group = this.getGroupById(groupId);
    if (!group || !group.textbook) return null;
    const textbookName = group.textbook;

    const conductedKeys = Array.isArray(group.conductedLessons) ? group.conductedLessons : [];
    if (conductedKeys.length === 0) {
      return null;
    }

    const sorted = conductedKeys.map(k => {
      const [m, l] = k.split('-').map(Number);
      return { m, l, sortVal: (m || 0) * 100 + (l || 0) };
    }).sort((a, b) => a.sortVal - b.sortVal);

    const latestKey = sorted[sorted.length - 1];
    if (!latestKey) return null;

    const details = this.getLessonDetails(textbookName, latestKey.m, latestKey.l);
    const mObj = MONTH_NAMES.find(mn => mn.num === latestKey.m);
    const latest = {
      textbookName,
      monthNumber: latestKey.m,
      monthName: mObj?.name || `Месяц ${latestKey.m}`,
      lessonNumber: latestKey.l,
      ...details,
      isConducted: true
    };

    const effHw = this.getEffectiveHomeworkForLesson(textbookName, latest.monthNumber, latest.lessonNumber);
    latest.effectiveHomework = effHw;
    if (effHw && effHw.isFromPrevious && (!latest.homework?.text || !latest.homework.text.trim())) {
      latest.homework = {
        ...(latest.homework || {}),
        text: effHw.text,
        deadline: effHw.deadline,
        isFromPrevious: true,
        sourceLesson: effHw.sourceLesson
      };
    }
    return latest;
  }

  getLatestUnlockedLessonForStudent(studentId) {
    if (!studentId) return null;
    const student = this.getStudentById(studentId);
    if (!student) return null;

    if (student.groupId) {
      const grpLesson = this.getLatestUnlockedLessonForGroup(student.groupId);
      if (grpLesson) return grpLesson;
    }

    const textbookName = student.textbook || (student.groupId ? this.getGroupById(student.groupId)?.textbook : null);
    if (!textbookName) return null;
    return this.getLatestUnlockedLessonForTextbook(textbookName);
  }

  getConductedLessonsForStudent(studentId) {
    if (!studentId) return [];
    const student = this.getStudentById(studentId);
    if (!student) return [];
    const group = student.groupId ? this.getGroupById(student.groupId) : null;
    const textbookName = student.textbook || group?.textbook;
    if (!textbookName) return [];

    if (group && Array.isArray(group.conductedLessons) && group.conductedLessons.length > 0) {
      return group.conductedLessons.map(k => {
        const [m, l] = k.split('-').map(Number);
        const details = this.getLessonDetails(textbookName, m, l);
        return {
          id: `plan-${textbookName}-${m}-${l}`,
          textbook: textbookName,
          textbookName,
          monthNumber: m,
          lessonNumber: l,
          ...details,
          isConducted: true
        };
      }).sort((a, b) => (a.monthNumber * 100 + a.lessonNumber) - (b.monthNumber * 100 + b.lessonNumber));
    }

    // Fallback for students without group-specific conductedLessons
    const allLessonPlans = this.getLessonPlans({ textbook: textbookName });
    return allLessonPlans.filter(p => p.isConducted);
  }

  getLessonPlans(filter = {}) {
    const list = [];
    const tbData = this.state.textbookLessons || {};
    for (const [tbName, months] of Object.entries(tbData)) {
      if (filter.textbook && filter.textbook !== tbName) continue;
      for (const [mNum, lessons] of Object.entries(months || {})) {
        for (const [lNum, lData] of Object.entries(lessons || {})) {
          list.push({
            id: `plan-${tbName}-${mNum}-${lNum}`,
            textbook: tbName,
            textbookName: tbName,
            monthNumber: Number(mNum),
            lessonNumber: Number(lNum),
            ...lData
          });
        }
      }
    }
    return list;
  }

  getLessonPlanByScheduleId(scheduleId) {
    const lesson = this.getLessonById(scheduleId);
    if (!lesson) return null;
    const group = lesson.groupId ? this.getGroupById(lesson.groupId) : null;
    const student = lesson.studentId ? this.getStudentById(lesson.studentId) : null;
    const tbName = group?.textbook || student?.textbook;
    if (!tbName) return null;
    if (group) {
      const grpLesson = this.getLatestUnlockedLessonForGroup(group.id);
      if (grpLesson) return grpLesson;
    }
    if (student) {
      const stuLesson = this.getLatestUnlockedLessonForStudent(student.id);
      if (stuLesson) return stuLesson;
    }
    return this.getLatestUnlockedLessonForTextbook(tbName);
  }

  getLessonPlanById(planId) {
    if (!planId) return null;
    return this.getLessonPlans().find(p => p.id === planId) || null;
  }

  conductLesson(scheduleId) {
    return this.updateLessonStatus(scheduleId, 'completed');
  }

  exportJSON() {
    return JSON.stringify(this.state, null, 2);
  }

  // =========================================================================
  // Dedicated Vocabulary Pool (Partitioned by Textbook & Preserved across Years)
  // =========================================================================

  /**
   * Synchronize words into the vocabulary pool when a lesson is conducted.
   * Words are partitioned by textbook and assigned to all students currently or
   * previously studying that textbook.
   */
  syncVocabularyPoolForLesson(textbookName, monthNumber, lessonNumber) {
    if (!textbookName || !monthNumber || !lessonNumber) return;
    const details = this.getLessonDetails(textbookName, monthNumber, lessonNumber);
    if (!details || !Array.isArray(details.vocabulary) || details.vocabulary.length === 0) return;

    if (!this.state.textbookVocabularyPool) {
      this.state.textbookVocabularyPool = {};
    }
    if (!this.state.textbookVocabularyPool[textbookName]) {
      this.state.textbookVocabularyPool[textbookName] = [];
    }

    const conductedTime = details.conductedAt || '2026-09-01T00:00:00.000Z';
    const nowIso = new Date().toISOString();

    // 1. Sync to global textbook vocabulary pool
    details.vocabulary.forEach(v => {
      if (!v || !v.word || !v.word.trim()) return;
      const cleanWord = v.word.trim();
      const existing = this.state.textbookVocabularyPool[textbookName].find(
        item => item.word.toLowerCase().trim() === cleanWord.toLowerCase()
      );
      if (!existing) {
        this.state.textbookVocabularyPool[textbookName].push({
          id: `vocab-${textbookName}-${monthNumber}-${lessonNumber}-${cleanWord.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
          word: cleanWord,
          transcription: (v.transcription || '').trim(),
          translation: (v.translation || '').trim(),
          example: (v.example || '').trim(),
          textbook: textbookName,
          monthNumber: Number(monthNumber),
          lessonNumber: Number(lessonNumber),
          conductedAt: conductedTime,
          dateAdded: conductedTime
        });
      } else {
        if (!existing.transcription && v.transcription) existing.transcription = v.transcription.trim();
        if (!existing.translation && v.translation) existing.translation = v.translation.trim();
        if (!existing.example && v.example) existing.example = v.example.trim();
        if (!existing.monthNumber) existing.monthNumber = Number(monthNumber);
        if (!existing.lessonNumber) existing.lessonNumber = Number(lessonNumber);
      }
    });

    // 2. Sync to individual student vocabulary pools
    const matchingGroups = (this.state.groups || []).filter(g => g.textbook === textbookName).map(g => g.id);

    (this.state.students || []).forEach(student => {
      const studentTextbook = student.textbook || (student.groupId ? this.getGroupById(student.groupId)?.textbook : null);
      const isCurrentlyStudying = (studentTextbook === textbookName) || (student.groupId && matchingGroups.includes(student.groupId));
      const hasStudiedBefore = Array.isArray(student.textbooksStudied) && student.textbooksStudied.includes(textbookName);

      if (isCurrentlyStudying || hasStudiedBefore) {
        if (!student.vocabularyPool) student.vocabularyPool = {};
        if (!student.vocabularyPool[textbookName]) student.vocabularyPool[textbookName] = [];
        if (!student.textbooksStudied) student.textbooksStudied = [];
        if (!student.textbooksStudied.includes(textbookName)) {
          student.textbooksStudied.push(textbookName);
        }

        details.vocabulary.forEach(v => {
          if (!v || !v.word || !v.word.trim()) return;
          const cleanWord = v.word.trim();
          const wordExists = student.vocabularyPool[textbookName].some(
            item => item.word.toLowerCase().trim() === cleanWord.toLowerCase()
          );
          if (!wordExists) {
            student.vocabularyPool[textbookName].push({
              id: `vocab-${student.id}-${textbookName}-${monthNumber}-${lessonNumber}-${cleanWord.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
              word: cleanWord,
              transcription: (v.transcription || '').trim(),
              translation: (v.translation || '').trim(),
              example: (v.example || '').trim(),
              textbook: textbookName,
              monthNumber: Number(monthNumber),
              lessonNumber: Number(lessonNumber),
              conductedAt: conductedTime,
              dateAdded: nowIso,
              isMastered: false
            });
          }
        });
      }
    });

    this.saveState();
  }

  /**
   * Retroactive deep sync: ensures all conducted lessons across all textbooks are reflected in
   * the vocabulary pool and student pools. Safe to run multiple times (idempotent).
   */
  ensureVocabularyPoolSynced(targetState = this.state) {
    if (!targetState || !targetState.textbookLessons) return;
    if (!targetState.textbookVocabularyPool) targetState.textbookVocabularyPool = {};

    const deletedSet = new Set(targetState.deletedTextbooks || []);
    const fallbackDate = '2026-09-01T00:00:00.000Z';

    // 1. Scan all conducted lessons from textbookLessons
    for (const [tbName, months] of Object.entries(targetState.textbookLessons)) {
      if (!tbName || !months || deletedSet.has(tbName)) continue;
      if (!targetState.textbookVocabularyPool[tbName]) {
        targetState.textbookVocabularyPool[tbName] = [];
      }

      for (const [mNum, lessons] of Object.entries(months)) {
        if (!lessons) continue;
        for (const [lNum, lesson] of Object.entries(lessons)) {
          if (lesson && lesson.isConducted && Array.isArray(lesson.vocabulary) && lesson.vocabulary.length > 0) {
            lesson.vocabulary.forEach(v => {
              if (!v || !v.word || !v.word.trim()) return;
              const cleanWord = v.word.trim();
              const existing = targetState.textbookVocabularyPool[tbName].find(
                item => item.word.toLowerCase().trim() === cleanWord.toLowerCase()
              );
              if (!existing) {
                targetState.textbookVocabularyPool[tbName].push({
                  id: `vocab-${tbName}-${mNum}-${lNum}-${cleanWord.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
                  word: cleanWord,
                  transcription: (v.transcription || '').trim(),
                  translation: (v.translation || '').trim(),
                  example: (v.example || '').trim(),
                  textbook: tbName,
                  monthNumber: Number(mNum),
                  lessonNumber: Number(lNum),
                  conductedAt: lesson.conductedAt || fallbackDate,
                  dateAdded: lesson.conductedAt || fallbackDate
                });
              } else {
                if (!existing.transcription && v.transcription) existing.transcription = v.transcription.trim();
                if (!existing.translation && v.translation) existing.translation = v.translation.trim();
                if (!existing.example && v.example) existing.example = v.example.trim();
              }
            });
          }
        }
      }
    }

    // 2. Scan all students and assign vocabulary partitioned by textbooks they've studied
    if (Array.isArray(targetState.students)) {
      targetState.students.forEach(student => {
        if (!student.vocabularyPool) student.vocabularyPool = {};
        if (!student.textbooksStudied) student.textbooksStudied = [];

        // Determine current textbook
        let currentTb = student.textbook;
        if (!currentTb && student.groupId) {
          const g = (targetState.groups || []).find(gr => gr.id === student.groupId);
          if (g) currentTb = g.textbook;
        }

        if (currentTb && !student.textbooksStudied.includes(currentTb)) {
          student.textbooksStudied.push(currentTb);
        }

        // Include any textbook already in student's vocabularyPool
        Object.keys(student.vocabularyPool).forEach(tb => {
          if (!student.textbooksStudied.includes(tb)) {
            student.textbooksStudied.push(tb);
          }
        });

        // Current textbook of a group that marks its lessons: only the words of lessons THIS group has
        // conducted, read from the lesson plans. (The textbook-wide pool also holds lessons that another
        // group on the same textbook has already had.)
        const group = student.groupId ? (targetState.groups || []).find(gr => gr.id === student.groupId) : null;
        const groupKeys = group && group.textbook && Array.isArray(group.conductedLessons) && group.conductedLessons.length
          ? group.conductedLessons : null;
        if (groupKeys) {
          const tbName = group.textbook;
          const allowed = new Map();
          groupKeys.forEach(k => {
            const [mNum, lNum] = String(k).split('-').map(Number);
            const lesson = targetState.textbookLessons?.[tbName]?.[mNum]?.[lNum];
            (lesson?.vocabulary || []).forEach(v => {
              const clean = v && v.word ? v.word.trim() : '';
              if (!clean || allowed.has(clean.toLowerCase())) return;
              allowed.set(clean.toLowerCase(), {
                id: `vocab-${student.id}-${tbName}-${mNum}-${lNum}-${clean.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
                word: clean,
                transcription: (v.transcription || '').trim(),
                translation: (v.translation || '').trim(),
                example: (v.example || '').trim(),
                textbook: tbName,
                monthNumber: mNum,
                lessonNumber: lNum,
                conductedAt: lesson.conductedAt || fallbackDate,
                dateAdded: lesson.conductedAt || fallbackDate,
                isMastered: false
              });
            });
          });
          // Words a teacher added by hand (addCustomWordToPool) stay available too
          (targetState.textbookVocabularyPool[tbName] || []).forEach(w => {
            if (w && w.word && String(w.id || '').includes('-custom-') && !allowed.has(w.word.toLowerCase().trim())) {
              allowed.set(w.word.toLowerCase().trim(), { ...w, id: `vocab-${student.id}-${w.id}`, isMastered: false });
            }
          });
          const kept = (student.vocabularyPool[tbName] || []).filter(w => w && w.word && allowed.has(w.word.toLowerCase().trim()));
          const keptKeys = new Set(kept.map(w => w.word.toLowerCase().trim()));
          allowed.forEach((w, k) => { if (!keptKeys.has(k)) kept.push(w); });
          student.vocabularyPool[tbName] = kept;
        }

        // Ensure words from conducted lessons of these textbooks are in student's pool
        student.textbooksStudied.forEach(tbName => {
          if (groupKeys && tbName === group.textbook) return;
          if (!student.vocabularyPool[tbName]) student.vocabularyPool[tbName] = [];
          const tbWords = targetState.textbookVocabularyPool[tbName] || [];

          tbWords.forEach(w => {
            const exists = student.vocabularyPool[tbName].some(
              sw => sw.word.toLowerCase().trim() === w.word.toLowerCase().trim()
            );
            if (!exists) {
              student.vocabularyPool[tbName].push({
                ...w,
                id: `vocab-${student.id}-${w.id || w.word.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
                isMastered: false
              });
            }
          });
        });
      });
    }
  }

  /**
   * Get student's vocabulary pool, partitioned by textbooks studied.
   */
  getStudentVocabularyPool(studentId, textbookFilter = null) {
    this.ensureVocabularyPoolSynced();
    const student = this.getStudentById(studentId);
    if (!student) {
      return {
        student: null,
        textbooks: [],
        poolByTextbook: {},
        allWords: [],
        totalWordsCount: 0,
        masteredWordsCount: 0
      };
    }

    const poolByTextbook = {};
    const studiedList = student.textbooksStudied || [];
    const pool = student.vocabularyPool || {};

    // Collect all textbooks that have words or are in studiedList
    const allTextbookKeys = Array.from(new Set([
      ...studiedList,
      ...Object.keys(pool),
      ...(student.textbook ? [student.textbook] : [])
    ])).filter(Boolean);

    let allWords = [];
    let masteredCount = 0;
    const group = student.groupId ? this.getGroupById(student.groupId) : null;
    const groupTracksLessons = Boolean(group && group.textbook && (group.conductedLessons || []).length);

    allTextbookKeys.forEach(tb => {
      let words = pool[tb] || [];
      // Fallback: if student pool for this textbook was empty but textbook has words
      // (not for the textbook of a group that marks its lessons: those words are not reached yet)
      if (words.length === 0 && !(groupTracksLessons && tb === group.textbook) && this.state.textbookVocabularyPool && this.state.textbookVocabularyPool[tb]) {
        words = this.state.textbookVocabularyPool[tb].map(w => ({
          ...w,
          id: `vocab-${student.id}-${w.id}`,
          isMastered: false
        }));
      }

      poolByTextbook[tb] = words;
      words.forEach(w => {
        allWords.push({ ...w, textbook: tb });
        if (w.isMastered) masteredCount++;
      });
    });

    const activeTextbooks = Object.keys(poolByTextbook);

    if (textbookFilter && textbookFilter !== 'all') {
      const filteredWords = poolByTextbook[textbookFilter] || [];
      return {
        student,
        currentTextbook: student.textbook || activeTextbooks[0] || '',
        textbooks: activeTextbooks,
        selectedTextbook: textbookFilter,
        words: filteredWords,
        poolByTextbook,
        allWords,
        totalWordsCount: filteredWords.length,
        masteredWordsCount: filteredWords.filter(w => w.isMastered).length
      };
    }

    return {
      student,
      currentTextbook: student.textbook || activeTextbooks[0] || '',
      textbooks: activeTextbooks,
      selectedTextbook: 'all',
      words: allWords,
      poolByTextbook,
      allWords,
      totalWordsCount: allWords.length,
      masteredWordsCount: masteredCount
    };
  }

  /**
   * Get all textbook vocabulary pools (for Teacher & Admin views)
   */
  getTextbookVocabularyPool(textbookFilter = null) {
    this.ensureVocabularyPoolSynced();
    const deletedSet = new Set(this.state?.deletedTextbooks || []);
    const pool = this.state.textbookVocabularyPool || {};
    const availableTextbooks = Object.keys(pool).filter(tb => !deletedSet.has(tb));

    // Also include any textbooks from textbookLessons that might not have words yet
    if (this.state.textbookLessons) {
      Object.keys(this.state.textbookLessons).forEach(tb => {
        if (!availableTextbooks.includes(tb) && !deletedSet.has(tb)) availableTextbooks.push(tb);
      });
    }

    let allWords = [];
    availableTextbooks.forEach(tb => {
      const words = pool[tb] || [];
      words.forEach(w => allWords.push({ ...w, textbook: tb }));
    });

    if (textbookFilter && textbookFilter !== 'all') {
      const words = pool[textbookFilter] || [];
      return {
        textbooks: availableTextbooks,
        selectedTextbook: textbookFilter,
        words,
        poolByTextbook: pool,
        allWords,
        totalWordsCount: words.length
      };
    }

    return {
      textbooks: availableTextbooks,
      selectedTextbook: 'all',
      words: allWords,
      poolByTextbook: pool,
      allWords,
      totalWordsCount: allWords.length
    };
  }

  /**
   * Toggle or set isMastered status for a student word
   */
  toggleWordMastered(studentId, textbookName, wordText, explicitValue = null) {
    const student = this.getStudentById(studentId);
    if (!student || !student.vocabularyPool || !student.vocabularyPool[textbookName]) return false;

    const wordItem = student.vocabularyPool[textbookName].find(
      w => w.word.toLowerCase().trim() === wordText.toLowerCase().trim()
    );
    if (!wordItem) return false;

    wordItem.isMastered = explicitValue !== null ? Boolean(explicitValue) : !wordItem.isMastered;
    this.saveState();
    return wordItem.isMastered;
  }

  /**
   * Add a custom word directly to a textbook pool and/or student pool
   */
  addCustomWordToPool(textbookName, wordData, studentId = null) {
    if (!textbookName || !wordData || !wordData.word) return null;

    const cleanWord = wordData.word.trim();
    const cleanTranscription = (wordData.transcription || '').trim();
    const cleanTranslation = (wordData.translation || '').trim();
    const cleanExample = (wordData.example || '').trim();
    const nowIso = new Date().toISOString();

    if (!this.state.textbookVocabularyPool) this.state.textbookVocabularyPool = {};
    if (!this.state.textbookVocabularyPool[textbookName]) this.state.textbookVocabularyPool[textbookName] = [];

    const newWordObj = {
      id: `vocab-${textbookName}-custom-${Date.now()}`,
      word: cleanWord,
      transcription: cleanTranscription,
      translation: cleanTranslation,
      example: cleanExample,
      textbook: textbookName,
      monthNumber: Number(wordData.monthNumber) || 1,
      lessonNumber: Number(wordData.lessonNumber) || 1,
      conductedAt: nowIso,
      dateAdded: nowIso
    };

    this.state.textbookVocabularyPool[textbookName].push(newWordObj);

    if (studentId) {
      const student = this.getStudentById(studentId);
      if (student) {
        if (!student.vocabularyPool) student.vocabularyPool = {};
        if (!student.vocabularyPool[textbookName]) student.vocabularyPool[textbookName] = [];
        student.vocabularyPool[textbookName].push({
          ...newWordObj,
          id: `vocab-${student.id}-custom-${Date.now()}`,
          isMastered: false
        });
      }
    } else {
      // Sync to all students studying this textbook
      (this.state.students || []).forEach(s => {
        const studTb = s.textbook || (s.groupId ? this.getGroupById(s.groupId)?.textbook : null);
        if (studTb === textbookName || (s.textbooksStudied && s.textbooksStudied.includes(textbookName))) {
          if (!s.vocabularyPool) s.vocabularyPool = {};
          if (!s.vocabularyPool[textbookName]) s.vocabularyPool[textbookName] = [];
          s.vocabularyPool[textbookName].push({
            ...newWordObj,
            id: `vocab-${s.id}-custom-${Date.now()}`,
            isMastered: false
          });
        }
      });
    }

    this._lessonsModified = true;
    this.saveState();
    return newWordObj;
  }

  getTotalVocabularyCountForStudent(studentId) {
    const data = this.getStudentVocabularyPool(studentId);
    return data.totalWordsCount || 0;
  }

  getTotalVocabularyCount() {
    const data = this.getTextbookVocabularyPool();
    return data.totalWordsCount || 0;
  }

  // --- Groups CRUD ---
  getGroups(filter = {}) {
    let list = [...(this.state.groups || [])];
    const scopeT = filter.allTeachers ? null : this.scopeTeacherId();
    if (scopeT) list = list.filter(g => !g.teacherId || g.teacherId === scopeT);
    if (filter.status) {
      list = list.filter(g => g.status === filter.status);
    }
    if (filter.level && filter.level !== 'all') {
      list = list.filter(g => g.level === filter.level);
    }
    if (filter.shift && filter.shift !== 'all') {
      list = list.filter(g => g.shift === filter.shift);
    }
    if (filter.teacherId && filter.teacherId !== 'all') {
      list = list.filter(g => g.teacherId === filter.teacherId);
    }
    if (filter.search) {
      const q = filter.search.toLowerCase().trim();
      list = list.filter(g =>
        g.name.toLowerCase().includes(q) ||
        (g.textbook && g.textbook.toLowerCase().includes(q)) ||
        (g.description && g.description.toLowerCase().includes(q))
      );
    }
    return list;
  }

  getGroupById(id) {
    return (this.state.groups || []).find(g => g.id === id) || null;
  }

  getStudentsByGroupId(groupId) {
    return this.state.students.filter(s => s.groupId === groupId && s.status === 'active')
      .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''), 'ru'));
  }

  addGroup(groupData) {
    const id = 'grp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    const textbookName = groupData.textbook?.trim() || '';
    if (textbookName) {
      this.addTextbook(textbookName);
    }
    const newGroup = {
      id,
      name: groupData.name.trim(),
      level: groupData.level || 'Pre-Intermediate',
      textbook: textbookName,
      teacherId: groupData.teacherId || '',
      shift: groupData.shift || 'Первая',
      classroom: groupData.classroom?.trim() || 'Кабинет 1',
      description: groupData.description?.trim() || '',
      // First lesson of a group that starts during the year (its months of 8 lessons count from it)
      startDate: isIsoDay(groupData.startDate) ? groupData.startDate : '',
      status: 'active',
      createdAt: new Date().toISOString()
    };
    if (!this.state.groups) this.state.groups = [];
    this.state.groups.push(newGroup);
    // No lessons are created here: the group's days and times are set in the schedule section.

    this.saveState();
    return newGroup;
  }

  updateGroup(id, groupData) {
    const index = this.state.groups.findIndex(g => g.id === id);
    if (index !== -1) {
      const oldTextbook = this.state.groups[index].textbook;
      const newTextbook = groupData.textbook !== undefined ? (groupData.textbook?.trim() || '') : oldTextbook;

      if (newTextbook) {
        this.addTextbook(newTextbook);
      }

      this.state.groups[index] = {
        ...this.state.groups[index],
        ...groupData,
        textbook: newTextbook
      };

      // If textbook changed, update all enrolled students and group schedule topics
      if (newTextbook && newTextbook !== oldTextbook) {
        if (this.state.students) {
          this.state.students.forEach(s => {
            if (s.groupId === id) {
              s.textbook = newTextbook;
              if (!s.textbooksStudied) s.textbooksStudied = [];
              if (oldTextbook && !s.textbooksStudied.includes(oldTextbook)) {
                s.textbooksStudied.push(oldTextbook);
              }
              if (!s.textbooksStudied.includes(newTextbook)) {
                s.textbooksStudied.push(newTextbook);
              }
              if (!s.vocabularyPool) s.vocabularyPool = {};
              if (!s.vocabularyPool[newTextbook]) s.vocabularyPool[newTextbook] = [];
            }
          });
        }
        if (this.state.schedule) {
          this.state.schedule.forEach(sch => {
            if (sch.groupId === id) {
              const mNum = sch.monthNumber || 1;
              const lNum = sch.lessonNumber || sch.lessonNumberInMonth || 1;
              const hierDetails = this.getLessonDetails(newTextbook, mNum, lNum);
              if (hierDetails && hierDetails.topic) {
                sch.topic = hierDetails.topic;
              }
            }
          });
        }
      }

      this.saveState();
      return this.state.groups[index];
    }
    return null;
  }

  deleteGroup(id) {
    this.state.groups = this.state.groups.filter(g => g.id !== id);
    this.state.students.forEach(s => {
      if (s.groupId === id) s.groupId = null;
    });
    this.state.schedule = this.state.schedule.filter(sch => sch.groupId !== id);
    this.state.deletedGroups = this.state.deletedGroups || [];
    if (!this.state.deletedGroups.includes(id)) {
      this.state.deletedGroups.push(id);
    }
    this.saveState(true);
  }

  // --- Students CRUD ---
  getStudents(filter = {}) {
    let result = [...this.state.students];
    if (!filter.allTeachers) {
      const scopeT = this.scopeTeacherId();
      if (scopeT) result = result.filter(s => this.isStudentInScope(s, scopeT));
    }
    if (filter.status) {
      result = result.filter(s => s.status === filter.status);
    }
    if (filter.groupId && filter.groupId !== 'all') {
      if (filter.groupId === 'none') {
        result = result.filter(s => !s.groupId);
      } else {
        result = result.filter(s => s.groupId === filter.groupId);
      }
    }
    if (filter.level && filter.level !== 'all') {
      result = result.filter(s => s.level === filter.level);
    }
    if (filter.shift && filter.shift !== 'all') {
      result = result.filter(s => s.shift === filter.shift);
    }
    if (filter.search) {
      const q = filter.search.toLowerCase().trim();
      result = result.filter(s =>
        s.fullName.toLowerCase().includes(q) ||
        (s.school && s.school.toLowerCase().includes(q)) ||
        (s.phone && s.phone.includes(q)) ||
        (s.parentName && s.parentName.toLowerCase().includes(q)) ||
        (s.textbook && s.textbook.toLowerCase().includes(q))
      );
    }
    return result;
  }

  getStudentById(id) {
    return this.state.students.find(s => s.id === id) || null;
  }

  addStudent(studentData) {
    const id = 'stu-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    let level = studentData.level || 'Beginner';
    let textbook = studentData.textbook?.trim() || '';

    if (studentData.groupId) {
      const group = this.getGroupById(studentData.groupId);
      if (group) {
        if (!studentData.level) level = group.level;
        if (!textbook) textbook = group.textbook;
      }
    }

    const formattedPhone = formatPhoneForDisplay(studentData.phone);
    const formattedParentPhone = formatPhoneForDisplay(studentData.parentPhone);

    const newStudent = {
      id,
      groupId: studentData.groupId || null,
      // who the student belongs to when they have no group (see studentOwnerId)
      teacherId: studentData.teacherId || (studentData.groupId ? (this.getGroupById(studentData.groupId) || {}).teacherId : null) || this.scopeTeacherId() || null,
      fullName: studentData.fullName.trim(),
      phone: formattedPhone,
      parentName: studentData.parentName?.trim() || '',
      parentPhone: formattedParentPhone,
      grade: normalizeGrade(studentData.grade),
      school: studentData.school?.trim() || '',
      shift: studentData.shift || 'Первая',
      level: level,
      textbook: textbook,
      totalPoints: Number(studentData.totalPoints) || 0,
      createdAt: new Date().toISOString(),
      status: 'active',
      notes: studentData.notes?.trim() || '',
      avatarUrl: studentData.avatarUrl || null,
      avatarFrame: studentData.avatarFrame || 'frame-none',
      studentTitle: studentData.studentTitle || ''
    };
    this.state.students.unshift(newStudent);
    this.saveState();
    return newStudent;
  }

  addStudentsBatch(studentsList = []) {
    if (!Array.isArray(studentsList) || studentsList.length === 0) return [];
    const addedStudents = [];
    const nowIso = new Date().toISOString();

    for (let i = 0; i < studentsList.length; i++) {
      const item = studentsList[i];
      if (!item || !item.fullName || !item.fullName.trim()) continue;

      const id = 'stu-' + Date.now() + '-' + i + '-' + Math.random().toString(36).slice(2, 6);
      let level = item.level || 'Beginner';
      let textbook = item.textbook?.trim() || '';

      if (item.groupId) {
        const group = this.getGroupById(item.groupId);
        if (group) {
          if (!item.level) level = group.level;
          if (!textbook) textbook = group.textbook;
        }
      }

      const formattedPhone = formatPhoneForDisplay(item.phone);
      const formattedParentPhone = formatPhoneForDisplay(item.parentPhone);

      const newStudent = {
        id,
        groupId: item.groupId || null,
        teacherId: item.teacherId || (item.groupId ? (this.getGroupById(item.groupId) || {}).teacherId : null) || this.scopeTeacherId() || null,
        fullName: item.fullName.trim(),
        phone: formattedPhone,
        parentName: item.parentName?.trim() || '',
        parentPhone: formattedParentPhone,
        grade: normalizeGrade(item.grade),
        school: item.school?.trim() || '',
        shift: item.shift || 'Первая',
        level: level,
        textbook: textbook,
        totalPoints: Number(item.totalPoints) || 0,
        lifetimePoints: Number(item.totalPoints) || 0,
        createdAt: nowIso,
        status: 'active',
        notes: item.notes?.trim() || '',
        avatarUrl: item.avatarUrl || '🦁',
        avatarFrame: item.avatarFrame || 'frame-none',
        studentTitle: item.studentTitle || '',
        gameStats: {
          weekly: { weekKey: `${new Date().getFullYear()}-W${Math.ceil((new Date().getDate() + new Date(new Date().getFullYear(), 0, 1).getDay()) / 7)}`, points: 0 },
          unlockedTenseLevels: ['easy'],
          unlockedSecretTitles: [],
          irregularRecentIds: []
        }
      };

      this.state.students.unshift(newStudent);
      addedStudents.push(newStudent);
    }

    this.saveState();
    return addedStudents;
  }

  updateStudentCustomization(id, customizationData = {}) {
    const student = this.getStudentById(id);
    if (!student) return null;
    const patch = {};
    if (customizationData.avatarUrl !== undefined) patch.avatarUrl = customizationData.avatarUrl;
    if (customizationData.avatarFrame !== undefined) patch.avatarFrame = customizationData.avatarFrame;
    if (customizationData.studentTitle !== undefined) patch.studentTitle = customizationData.studentTitle;
    return this.updateStudent(id, patch);
  }

  updateStudent(id, studentData) {
    const index = this.state.students.findIndex(s => s.id === id);
    if (index !== -1) {
      const oldStudent = this.state.students[index];
      const oldTextbook = oldStudent.textbook;
      const newTextbook = studentData.textbook !== undefined ? (studentData.textbook?.trim() || '') : oldTextbook;

      const updated = {
        ...oldStudent,
        ...studentData
      };
      if (studentData.grade !== undefined) updated.grade = normalizeGrade(studentData.grade);
      if (studentData.phone) updated.phone = formatPhoneForDisplay(studentData.phone);
      if (studentData.parentPhone) updated.parentPhone = formatPhoneForDisplay(studentData.parentPhone);

      // Preserve multi-year textbook history
      if (!updated.textbooksStudied) updated.textbooksStudied = [...(oldStudent.textbooksStudied || [])];
      if (oldTextbook && !updated.textbooksStudied.includes(oldTextbook)) {
        updated.textbooksStudied.push(oldTextbook);
      }
      if (newTextbook && !updated.textbooksStudied.includes(newTextbook)) {
        updated.textbooksStudied.push(newTextbook);
      }
      if (!updated.vocabularyPool) updated.vocabularyPool = { ...(oldStudent.vocabularyPool || {}) };
      if (oldTextbook && !updated.vocabularyPool[oldTextbook] && oldStudent.vocabularyPool?.[oldTextbook]) {
        updated.vocabularyPool[oldTextbook] = oldStudent.vocabularyPool[oldTextbook];
      }
      if (newTextbook && !updated.vocabularyPool[newTextbook]) {
        updated.vocabularyPool[newTextbook] = [];
      }

      this.state.students[index] = updated;
      this.saveState();
      if (newTextbook && newTextbook !== oldTextbook) {
        this.ensureVocabularyPoolSynced();
      }
      return this.state.students[index];
    }
    return null;
  }

  deleteStudent(id) {
    if (!Array.isArray(this.state.deletedStudents)) {
      this.state.deletedStudents = [];
    }
    if (!this.state.deletedStudents.includes(id)) {
      this.state.deletedStudents.push(id);
    }
    this.state.students = (this.state.students || []).filter(s => s.id !== id);
    this.state.schedule = (this.state.schedule || []).filter(sch => sch.studentId !== id);
    this.state.pointRecords = (this.state.pointRecords || []).filter(pt => pt.studentId !== id);
    this.saveState(true);
  }

  // --- Teachers CRUD ---
  getTeachers(filter = {}) {
    let result = [...this.state.teachers];
    if (filter.status) {
      result = result.filter(t => t.status === filter.status);
    }
    if (filter.search) {
      const q = filter.search.toLowerCase().trim();
      result = result.filter(t =>
        t.fullName.toLowerCase().includes(q) ||
        (t.specialization && t.specialization.toLowerCase().includes(q)) ||
        (t.email && t.email.toLowerCase().includes(q)) ||
        (t.phone && t.phone.includes(q))
      );
    }
    return result;
  }

  getTeacherById(id) {
    return this.state.teachers.find(t => t.id === id) || null;
  }

  addTeacher(teacherData) {
    const id = 'tch-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    const colors = ['#4f46e5', '#0d9488', '#d97706', '#8b5cf6', '#0284c7', '#e11d48'];
    const randomColor = colors[Math.floor(Math.random() * colors.length)];

    const autoLogin = (teacherData.login?.trim()) || ('teacher' + Math.floor(100 + Math.random() * 900));
    const autoPassword = (teacherData.password?.trim()) || '123';

    const newTeacher = {
      id,
      login: autoLogin,
      password: autoPassword,
      fullName: teacherData.fullName.trim(),
      phone: formatPhoneForDisplay(teacherData.phone),
      email: teacherData.email?.trim() || '',
      specialization: teacherData.specialization?.trim() || 'General English',
      status: teacherData.status || 'active',
      avatarColor: teacherData.avatarColor || randomColor
    };
    this.state.teachers.push(newTeacher);
    this.saveState();
    return newTeacher;
  }

  updateTeacher(id, teacherData) {
    const index = this.state.teachers.findIndex(t => t.id === id);
    if (index !== -1) {
      this.state.teachers[index] = {
        ...this.state.teachers[index],
        ...teacherData
      };
      if (teacherData.phone) this.state.teachers[index].phone = formatPhoneForDisplay(teacherData.phone);
      this.saveState();
      return this.state.teachers[index];
    }
    return null;
  }

  deleteTeacher(id) {
    this.state.teachers = this.state.teachers.filter(t => t.id !== id);
    this.saveState(true);
  }

  // --- Schedule CRUD ---

  /**
   * Helper: Parse lesson date & time into a Date object for automatic completion checks
   */
  parseLessonDateTime(lesson, baseYear = 2026) {
    if (!lesson || !lesson.date) return null;
    let dStr = String(lesson.date).trim();
    let year = baseYear;
    let month = 1;
    let day = 1;

    if (dStr.includes('-')) {
      const parts = dStr.split('-').map(Number);
      if (parts.length >= 3) {
        year = parts[0];
        month = parts[1];
        day = parts[2];
      }
    } else if (dStr.includes('.')) {
      const parts = dStr.split('.').map(Number);
      day = parts[0];
      month = parts[1];
      if (parts.length >= 3) {
        year = parts[2];
      } else {
        if (lesson.monthNumber) {
          year = lesson.monthNumber >= 5 ? (baseYear + 1) : baseYear;
        } else {
          year = month >= 8 ? baseYear : (baseYear + 1);
        }
      }
    } else {
      return null;
    }

    let hours = 23;
    let minutes = 59;
    if (lesson.time && typeof lesson.time === 'string') {
      const timeMatches = lesson.time.match(/(\d{1,2}):(\d{2})/g);
      if (timeMatches && timeMatches.length > 0) {
        const targetTimeStr = timeMatches[timeMatches.length - 1];
        const [h, m] = targetTimeStr.split(':').map(Number);
        hours = h;
        minutes = m;
      }
    }

    return new Date(year, month - 1, day, hours, minutes, 0);
  }

  /**
   * Helper: compute and synchronize the real schedule days and times for a group
   */
  getGroupScheduleSummary(groupId) {
    if (!groupId) return { days: '—', time: '—', full: '—' };
    const group = this.getGroupById(groupId);
    const schedule = this.getSchedule({ groupId });

    if (!schedule || schedule.length === 0) {
      const days = group?.scheduleDays || '—';
      const time = group?.scheduleTime || '—';
      return { days, time, full: `${days} ${time}`.trim() };
    }

    const daysOrder = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
    const daysShortMap = {
      'Понедельник': 'Пн', 'Вторник': 'Вт', 'Среда': 'Ср', 'Четверг': 'Чт',
      'Пятница': 'Пт', 'Суббота': 'Сб', 'Воскресенье': 'Вс'
    };

    const uniqueDays = [...new Set(schedule.map(s => s.dayOfWeek).filter(Boolean))].sort((a, b) => {
      return daysOrder.indexOf(a) - daysOrder.indexOf(b);
    });

    const uniqueTimes = [...new Set(schedule.map(s => s.time).filter(Boolean))];

    const daysShort = uniqueDays.map(d => daysShortMap[d] || d).join(', ');
    const timeStr = uniqueTimes.join(', ') || group?.scheduleTime || '—';

    // Auto-sync to group object if changed
    if (group && (group.scheduleDays !== daysShort || group.scheduleTime !== timeStr)) {
      group.scheduleDays = daysShort;
      group.scheduleTime = timeStr;
    }

    return {
      days: daysShort || group?.scheduleDays || '—',
      time: timeStr,
      full: daysShort ? `${daysShort} ${timeStr}` : timeStr
    };
  }

  /**
   * Automatic Completion: Lessons whose scheduled date/time has passed
   * automatically become 'completed', while preserving explicit 'cancelled' status.
   * Supports both recurring weekly schedule instances and single dated lessons.
   */
  autoCompletePastLessons(now = new Date()) {
    if (!this._serverSynced) return 0;
    // Generated lessons must go before they could be auto-completed (each one moves the textbook on)
    if (this.isStaffSession()) this.removeGeneratedYearlyLessons();
    if (this.isVacation() || this.isSchoolBreak(this.todayDateStr(now))) return 0;
    if (!this.state || !Array.isArray(this.state.schedule)) return 0;
    let updatedCount = 0;

    const nowDay = now.getDay();
    const todayDayIndex = nowDay === 0 ? 7 : nowDay;
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const todayDateStr = `${yyyy}-${mm}-${dd}`;
    const todayShortStr = `${dd}.${mm}`;
    const currentMinutes = now.getHours() * 60 + now.getMinutes();

    // 0. MISSED DAYS: a lesson is completed only by a staff browser that is open after it ends; if nobody opened
    // the site that day (evening and weekend lessons), it stayed unmarked for good. Catch up the last few days,
    // oldest first so the textbook moves on in order. Any mark on that date (cancelled, moved, kept planned,
    // deleted) means a person decided, and is left alone.
    for (let back = CATCH_UP_DAYS; back >= 1; back--) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
      if (day < CATCH_UP_FROM) continue;
      if (this.isSchoolBreak(day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0'))) continue; // winter break: no lessons
      const dayIdx = day.getDay() === 0 ? 7 : day.getDay();
      const dStr = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      const dShort = `${dStr.slice(8, 10)}.${dStr.slice(5, 7)}`;
      this.state.schedule.forEach(lesson => {
        if (!lesson.isRecurring) return;
        const exc = lesson.exceptions && (lesson.exceptions[dStr] || lesson.exceptions[dShort]);
        // One lesson moved to this day ("Только этот"): held here, completed like a regular one
        const movedHere = exc && exc.movedFrom && !exc.deleted;
        if (lesson.dayIndex !== dayIdx && !movedHere) return;
        if (movedHere) {
          if (exc.status === 'completed' || exc.status === 'cancelled' || exc.manualPlanned) return;
          [dStr, dShort].forEach(k => { lesson.exceptions[k] = { ...lesson.exceptions[k], status: 'completed', completedAt: now.toISOString(), autoCaughtUp: true }; });
          updatedCount++;
          if (lesson.groupId) {
            try { this._handleLessonCompletion(lesson, dStr); } catch (err) { console.warn('⚠️ catch-up completion:', err); }
          }
          return;
        }
        // Moved to this weekday later: an earlier day of the new weekday was no lesson (no textbook step for it)
        const activeFrom = this.recurringActiveFrom(lesson);
        if (activeFrom && dStr < activeFrom) return;
        if (exc) return;
        const createdMs = Number((String(lesson.id).match(/^rec-(\d{13})/) || [])[1]) || Date.parse(lesson.createdAt || '') || 0;
        if (createdMs && createdMs > day.getTime() + 86400000) return; // the lesson did not exist yet
        if (!lesson.exceptions) lesson.exceptions = {};
        const mark = { status: 'completed', completedAt: now.toISOString(), autoCaughtUp: true };
        lesson.exceptions[dStr] = { ...mark };
        lesson.exceptions[dShort] = { ...mark };
        updatedCount++;
        if (lesson.groupId) {
          try { this._handleLessonCompletion(lesson, dStr); } catch (err) { console.warn('⚠️ catch-up completion:', err); }
        }
      });
    }

    this.state.schedule.forEach(lesson => {
      // 1. RECURRING WEEKLY LESSONS
      if (lesson.isRecurring) {
        // Check if lesson takes place today
        const isToday = lesson.dayIndex === todayDayIndex ||
          (lesson.dayOfWeek && lesson.dayOfWeek.toLowerCase() === RUSSIAN_DAYS[todayDayIndex - 1]?.toLowerCase());
        if (!isToday) return;

        // Check if already completed, cancelled, deleted, or manually kept planned for today
        const exc = lesson.exceptions && (lesson.exceptions[todayDateStr] || lesson.exceptions[todayShortStr]);
        if (exc && (exc.deleted || exc.status === 'cancelled' || exc.status === 'completed' || exc.status === 'planned' || exc.manualPlanned)) {
          return;
        }

        // Parse lesson end time
        const timeStr = exc?.time || lesson.time || '10:00 - 11:00';
        let endMinutes = null;
        if (timeStr.includes('-')) {
          const parts = timeStr.split('-').map(s => s.trim());
          if (parts[1]) {
            const [eH, eM] = parts[1].split(':').map(Number);
            if (!isNaN(eH) && !isNaN(eM)) {
              endMinutes = eH * 60 + eM;
            }
          }
        }
        if (endMinutes === null && lesson.startTime) {
          const [sH, sM] = lesson.startTime.split(':').map(Number);
          const dur = Number(lesson.duration) || 60;
          if (!isNaN(sH) && !isNaN(sM)) {
            endMinutes = sH * 60 + sM + dur;
          }
        }

        // If lesson has ended today, auto-complete its instance for today
        if (endMinutes !== null && currentMinutes >= endMinutes) {
          if (!lesson.exceptions) lesson.exceptions = {};
          lesson.exceptions[todayDateStr] = {
            ...(lesson.exceptions[todayDateStr] || {}),
            status: 'completed',
            completedAt: now.toISOString()
          };
          lesson.exceptions[todayShortStr] = {
            ...(lesson.exceptions[todayShortStr] || {}),
            status: 'completed',
            completedAt: now.toISOString()
          };
          updatedCount++;

          if (lesson.groupId) {
            try {
              this._handleLessonCompletion(lesson, todayDateStr);
            } catch (err) {
              console.warn('⚠️ _handleLessonCompletion error on auto-complete:', err);
            }
          }
        }
        return;
      }

      // 2. SINGLE DATED LESSONS
      if (lesson.status === 'planned' && !lesson.manualPlanned) {
        const lessonD = this.parseLessonDateTime(lesson);
        if (lessonD && lessonD < now) {
          lesson.status = 'completed';
          updatedCount++;

          if (lesson.groupId) {
            try {
              this._handleLessonCompletion(lesson, lesson.date || todayDateStr);
            } catch (err) {
              console.warn('⚠️ _handleLessonCompletion error on auto-complete:', err);
            }
          }
        }
      }
    });

    if (updatedCount > 0) {
      const currentRole = (typeof localStorage !== 'undefined' ? localStorage.getItem('crm_current_role') : null);
      if (currentRole === 'admin' || currentRole === 'teacher') {
        this.saveState(true);
      }
    }
    return updatedCount;
  }

  // =========================================================================
  // Vacation Mode & Modern Recurring Weekly Schedule Engine
  // =========================================================================

  isVacation() {
    return !!this.state.vacationMode;
  }

  setVacationMode(enabled) {
    this.state.vacationMode = !!enabled;
    this.saveState();
    this.notify();
    return this.state.vacationMode;
  }

  toggleVacation() {
    return this.setVacationMode(!this.state.vacationMode);
  }

  pickColorForGroup(groupId) {
    const palette = [
      '#bbf7d0', // pastel green
      '#fecdd3', // pastel pink
      '#bae6fd', // pastel sky blue
      '#e9d5ff', // pastel purple
      '#fed7aa', // pastel peach
      '#fef08a', // pastel yellow
      '#a7f3d0', // pastel mint
      '#c7d2fe'  // pastel indigo
    ];
    if (!groupId) return palette[0];
    let hash = 0;
    for (let i = 0; i < groupId.length; i++) {
      hash = (hash * 31 + groupId.charCodeAt(i)) & 0xffff;
    }
    return palette[Math.abs(hash) % palette.length];
  }

  normalizeRecurringSchedule(targetState) {
    if (typeof targetState.vacationMode !== 'boolean') {
      targetState.vacationMode = false;
    }
    if (!Array.isArray(targetState.schedule)) {
      targetState.schedule = [];
      return;
    }

    const hasRecurring = targetState.schedule.some(s => s && s.isRecurring);
    if (!hasRecurring && targetState.schedule.length > 0) {
      // Migrate old 80-lesson matrix entries to clean weekly recurring templates
      const recurringRules = [];
      const groups = targetState.groups || [];

      groups.forEach(g => {
        const groupSched = targetState.schedule.filter(s => s.groupId === g.id);
        if (!groupSched.length) return;

        const slotsMap = new Map();
        groupSched.forEach(s => {
          const rawDay = (s.dayOfWeek || 'Понедельник').trim();
          const rawTime = (s.time || '10:00 - 11:00').trim();
          const key = `${rawDay}_${rawTime}`;
          if (!slotsMap.has(key)) {
            slotsMap.set(key, {
              dayOfWeek: rawDay,
              time: rawTime,
              completedDates: []
            });
          }
          if (s.status === 'completed' && s.date) {
            slotsMap.get(key).completedDates.push(s.date);
          }
        });

        slotsMap.forEach(slot => {
          const dayName = slot.dayOfWeek;
          const dayIdx = RUSSIAN_DAYS.indexOf(dayName) !== -1 ? (RUSSIAN_DAYS.indexOf(dayName) + 1) : 1;
          const timeParts = slot.time.split('-').map(t => t.trim());
          const startTime = timeParts[0] || '10:00';
          const endTime = timeParts[1] || '11:00';

          const exceptions = {};
          slot.completedDates.forEach(d => {
            exceptions[d] = { status: 'completed' };
          });

          recurringRules.push({
            id: `rec-${g.id}-${dayIdx}-${startTime.replace(/[^0-9]/g, '')}`,
            targetType: 'group',
            groupId: g.id,
            studentId: null,
            teacherId: g.teacherId || (targetState.teachers[0]?.id || 'tch-1789335916072'),
            dayOfWeek: dayName,
            dayIndex: dayIdx,
            startTime,
            endTime,
            time: slot.time,
            duration: 90,
            topic: `Урок группы ${g.name}`,
            format: g.classroom || 'Очно (Кабинет 1)',
            status: 'planned',
            isRecurring: true,
            color: this.pickColorForGroup(g.id),
            exceptions
          });
        });
      });

      if (recurringRules.length > 0) {
        targetState.schedule = recurringRules;
      }
    }

    targetState.schedule.forEach(l => {
      if (l.isRecurring) {
        if (!l.dayIndex && l.dayOfWeek) {
          const idx = RUSSIAN_DAYS.indexOf(l.dayOfWeek);
          l.dayIndex = idx !== -1 ? idx + 1 : 1;
        }
        if (!l.color && l.groupId) {
          l.color = this.pickColorForGroup(l.groupId);
        }
        if (!l.exceptions) {
          l.exceptions = {};
        } else {
          // Clean legacy September test exceptions so groups never show 12 phantom completed lessons
          Object.keys(l.exceptions).forEach(k => {
            if (k.endsWith('.09') || k.startsWith('2026-09') || k === '01.10' || k === '02.10' || k === '11.01') {
              delete l.exceptions[k];
            }
          });
        }
        if (l.status !== 'planned') {
          l.status = 'planned';
        }
      }
    });
  }

  /**
   * Groups taught in one lesson: the main group plus groups joined to it
   * (e.g. two Wednesday groups that come together on Saturday). Only groups that still exist.
   */
  getLessonGroupIds(lesson, exc = null) {
    if (!lesson || !lesson.groupId) return [];
    const linked = (exc && Array.isArray(exc.linkedGroupIds)) ? exc.linkedGroupIds : (lesson.linkedGroupIds || []);
    return [...new Set([lesson.groupId, ...linked])].filter(id => this.getGroupById(id));
  }

  getSchedule(filter = {}) {
    if (this._serverSynced) {
      this.autoCompletePastLessons();
    }
    let result = [...(this.state.schedule || [])];

    const scopeT = filter.allTeachers ? null : this.scopeTeacherId();
    if (scopeT) {
      const groupTeacher = new Map((this.state.groups || []).map(g => [g.id, g.teacherId]));
      result = result.filter(l => {
        if (l.groupId) return (groupTeacher.get(l.groupId) || l.teacherId || scopeT) === scopeT
          || (l.linkedGroupIds || []).some(id => groupTeacher.get(id) === scopeT);
        if (l.studentId) return this.isStudentInScope(this.getStudentById(l.studentId), scopeT);
        return !l.teacherId || l.teacherId === scopeT;
      });
    }

    if (filter.teacherId && filter.teacherId !== 'all') {
      result = result.filter(s => s.teacherId === filter.teacherId);
    }

    const hasGroup = (s, gid) => s.groupId === gid || (s.linkedGroupIds || []).includes(gid);

    if (filter.groupId && filter.groupId !== 'all') {
      result = result.filter(s => hasGroup(s, filter.groupId));
    }

    if (filter.studentId) {
      const student = this.getStudentById(filter.studentId);
      const studentGroupId = student ? student.groupId : null;
      result = result.filter(s =>
        s.studentId === filter.studentId ||
        (studentGroupId && hasGroup(s, studentGroupId))
      );
    }

    if (filter.status && filter.status !== 'all') {
      result = result.filter(s => s.status === filter.status);
    }

    if (filter.dayOfWeek && filter.dayOfWeek !== 'all') {
      result = result.filter(s => s.dayOfWeek === filter.dayOfWeek);
    }

    return result;
  }

  getLessonById(id) {
    if (!id) return null;
    return (this.state.schedule || []).find(s => s.id === id || s.baseId === id || String(s.id) === String(id) || String(s.baseId) === String(id)) || null;
  }

  /**
   * Earlier weekdays of a recurring lesson: [{ dayIndex, from, until, time }], oldest first.
   * Written when the lesson is moved to another day for all weeks (lesson.dayHistory); for lessons moved before that
   * it is read from the dated marks left on another weekday (a Thursday lesson moved to Saturday keeps its
   * "2026-11-05 completed" marks). Without it the past weeks would show the lesson on the new day.
   */
  recurringDayHistory(lesson) {
    if (!lesson || !lesson.isRecurring) return [];
    if (Array.isArray(lesson.dayHistory) && lesson.dayHistory.length) return lesson.dayHistory;
    const weekday = (d) => { const n = new Date(d + 'T12:00:00').getDay(); return n === 0 ? 7 : n; };
    // Marks on another weekday; one lesson moved there on purpose ("Только этот", movedFrom) is not a change of the day
    const other = Object.keys(lesson.exceptions || {})
      .filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k) && lesson.exceptions[k] && !lesson.exceptions[k].deleted && !lesson.exceptions[k].movedFrom && weekday(k) !== Number(lesson.dayIndex))
      .sort();
    if (!other.length) return [];
    const counts = {};
    other.forEach(k => { counts[weekday(k)] = (counts[weekday(k)] || 0) + 1; });
    const dayIndex = Number(Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]);
    // The move is taken from the next week on (like a move made in the schedule): no extra new-day lesson
    // in the week of the last old-day lesson
    const end = new Date(other[other.length - 1] + 'T12:00:00');
    end.setDate(end.getDate() + (7 - (end.getDay() || 7)));
    const until = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
    return [{ dayIndex, from: other[0], until, inferred: true }];
  }

  /** First date the recurring lesson runs on its current weekday (null = always did) */
  recurringActiveFrom(lesson) {
    const hist = this.recurringDayHistory(lesson);
    if (!hist.length) return null;
    const last = hist.reduce((a, h) => (h.until > a ? h.until : a), '');
    const d = new Date(last + 'T12:00:00');
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /** Days of one week on which a recurring lesson takes place: its weekday from the move on, the old one before */
  recurringDaysInWeek(lesson, weekDays) {
    const out = [];
    const from = this.recurringActiveFrom(lesson);
    const cur = weekDays.find(w => w.dayIndex === lesson.dayIndex || (lesson.dayOfWeek && w.dayName.toLowerCase() === lesson.dayOfWeek.toLowerCase()));
    // Before the move a day of the new weekday counts only when it was marked (a lesson really held that day)
    const markedCur = cur && lesson.exceptions && lesson.exceptions[cur.dateStr] && !lesson.exceptions[cur.dateStr].deleted;
    if (cur && (!from || cur.dateStr >= from || markedCur)) out.push({ targetDay: cur, old: null });
    if (from) {
      const hist = this.recurringDayHistory(lesson);
      weekDays.forEach(w => {
        if (w === cur || w.dateStr >= from) return;
        const old = hist.find(h => Number(h.dayIndex) === w.dayIndex && w.dateStr <= h.until && (!h.from || w.dateStr >= h.from));
        if (old) out.push({ targetDay: w, old });
      });
    }
    // Single lessons moved to another day of this week
    weekDays.forEach(w => {
      const e = lesson.exceptions && lesson.exceptions[w.dateStr];
      if (e && e.movedFrom && !e.deleted && !out.some(o => o.targetDay === w)) out.push({ targetDay: w, old: null });
    });
    return out;
  }

  /**
   * The group's "months" of the school year: blocks of 8 lessons in a row from the start of September, the winter
   * break skipped (getSchoolYear). Moved and cancelled lessons are taken into account.
   * [{ num, key, name, shortName, dates, lessonIds, rangeFrom, until }] — rangeFrom..until is the stretch of days
   * that belongs to the month (marks made on a day off between two months go to the earlier one).
   */
  getGroupLessonMonths(groupId) {
    if (!groupId) return [];
    if (!this._lessonMonthsCache) this._lessonMonthsCache = new Map();
    if (this._lessonMonthsCache.has(groupId)) return this._lessonMonthsCache.get(groupId);
    const year = this.getSchoolYear();
    const group = this.getGroupById(groupId);
    // A group that started later in the year counts its months from its own first lesson
    const start = isIsoDay(group?.startDate) && group.startDate > year.start ? group.startDate : year.start;
    const inBreak = (d) => this.isSchoolBreak(d);
    const lessonOf = new Map();
    const end = new Date(year.end + 'T00:00:00');
    const firstMonday = new Date(start + 'T00:00:00');
    firstMonday.setDate(firstMonday.getDate() - ((firstMonday.getDay() + 6) % 7));
    for (const monday = firstMonday; monday <= end; monday.setDate(monday.getDate() + 7)) {
      (this.getWeekSchedule(new Date(monday), { groupId, allTeachers: true }).lessons || []).forEach(l => {
        if (!l.date || l.date < start || l.date > year.end || inBreak(l.date)) return;
        if (l.actualStatus === 'cancelled') return;
        if (l.groupId !== groupId && !(l.linkedGroupIds || []).includes(groupId)) return;
        if (!lessonOf.has(l.date)) lessonOf.set(l.date, l.baseId || l.id);
      });
    }
    const dates = [...lessonOf.keys()].sort();
    const academic = this.getAcademicMonthsList();
    const out = [];
    for (let i = 0; i * LESSONS_PER_MONTH < dates.length && i < academic.length; i++) {
      const chunk = dates.slice(i * LESSONS_PER_MONTH, (i + 1) * LESSONS_PER_MONTH);
      out.push({ ...academic[i], dates: chunk, lessonIds: chunk.map(d => lessonOf.get(d)) });
    }
    const dayBefore = (d) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() - 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    // A month runs from its first lesson until the day before the next month starts (the first from 1 September)
    out.forEach((m, i) => {
      m.rangeFrom = i === 0 ? (start === year.start ? start.slice(0, 8) + '01' : start) : m.dates[0];
      m.until = out[i + 1] ? dayBefore(out[i + 1].dates[0]) : year.end;
      // A group that started later: its months are the months of its textbook, not calendar months
      if (start !== year.start) { m.name = `${i + 1}-й месяц учебника`; m.shortName = `${i + 1}-й месяц`; }
    });
    this._lessonMonthsCache.set(groupId, out);
    return out;
  }

  /** One month of a group (monthKey 'YYYY-MM' of the academic month list) or null */
  getGroupLessonMonth(groupId, monthKey) {
    return this.getGroupLessonMonths(groupId).find(m => m.key === monthKey) || null;
  }

  /** The group's month that is going on now (or the next one, between months) */
  getGroupCurrentLessonMonth(groupId, today = this.todayDateStr()) {
    const months = this.getGroupLessonMonths(groupId);
    return months.find(m => today <= m.until) || months[months.length - 1] || null;
  }

  /** The month to show a student's attendance for: their group's current month, otherwise the calendar month */
  getStudentAttendanceMonth(studentId) {
    const student = this.getStudentById(studentId);
    return (student?.groupId && this.getGroupCurrentLessonMonth(student.groupId)) || this.getCurrentAcademicMonth();
  }

  /**
   * Move one lesson of a recurring schedule to another date ("Только этот" with another day): the old date is
   * taken out, the new one appears in the schedule, the attendance journal and the teacher's cabinet.
   * A lesson already marked as held keeps that mark on its new date (the textbook does not move twice).
   */
  moveLessonOccurrence(lessonId, fromDate, toDate, data = {}) {
    const lesson = this.getLessonById(lessonId);
    if (!lesson || !lesson.isRecurring || !fromDate || !toDate || fromDate === toDate) return null;
    if (!lesson.exceptions) lesson.exceptions = {};
    const short = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
    const prev = lesson.exceptions[fromDate] || lesson.exceptions[short(fromDate)] || {};
    const moved = { ...data, date: toDate, movedFrom: fromDate };
    delete moved.isRecurring; delete moved.exceptions; delete moved.dayHistory;
    if (prev.status === 'completed') { moved.status = 'completed'; moved.completedAt = prev.completedAt || new Date().toISOString(); }
    if (prev.linkedGroupIds && !moved.linkedGroupIds) moved.linkedGroupIds = prev.linkedGroupIds;
    [fromDate, short(fromDate)].forEach(k => { lesson.exceptions[k] = { deleted: true, movedTo: toDate }; });
    [toDate, short(toDate)].forEach(k => { lesson.exceptions[k] = { ...moved }; });
    const group = lesson.groupId ? this.getGroupById(lesson.groupId) : null;
    this.logActivity({
      type: 'lesson',
      title: 'Урок перенесён',
      details: `Урок группы «${group?.name || lesson.topic || 'Урок'}» перенесён с ${short(fromDate)} на ${short(toDate)}`
    });
    this.saveState(true);
    return { ...lesson, ...moved };
  }

  /**
   * The lesson going on right now (from 10 minutes before its start to 10 minutes after its end), with all its groups
   * (a joined lesson has several). null when there is no lesson now. Respects the admin's teacher filter.
   */
  getLessonNow(now = new Date()) {
    const monday = new Date(now);
    monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const todayIdx = now.getDay() === 0 ? 7 : now.getDay();
    const todayStr = this.todayDateStr(now);
    const minutes = now.getHours() * 60 + now.getMinutes();
    const toMin = (t) => { const m = String(t || '').match(/(\d{1,2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
    const lessons = (this.getWeekSchedule(monday).lessons || []).filter(l =>
      (l.dayIndex === todayIdx || l.date === todayStr) && !l.isVacationPaused && l.status !== 'cancelled' && l.status !== 'vacation');
    for (const l of lessons) {
      const [a, b] = String(l.time || '').split('-');
      const start = toMin(a);
      const end = toMin(b) ?? (start !== null ? start + 90 : null);
      if (start === null || minutes < start - 10 || minutes > end + 10) continue;
      const groupIds = [...new Set([l.groupId, ...(l.linkedGroupIds || [])])].filter(id => id && this.getGroupById(id));
      if (groupIds.length) return { lesson: l, groupIds, time: l.time };
    }
    return null;
  }

  getWeekSchedule(mondayDate, filter = {}) {
    const monday = new Date(mondayDate);
    monday.setHours(0, 0, 0, 0);

    const weekDays = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const dateStr = `${yyyy}-${mm}-${dd}`;
      const shortStr = `${dd}.${mm}`;
      const dayIndex = i + 1;

      weekDays.push({
        dayIndex,
        dayName: RUSSIAN_DAYS[i],
        dayShort: RUSSIAN_DAYS_SHORT[i],
        dateStr,
        shortStr,
        dateObj: d,
        isSunday: dayIndex === 7,
        dayNumber: d.getDate()
      });
    }

    const isVacation = this.isVacation();
    const allLessons = this.getSchedule(filter);
    const resolvedLessons = [];

    allLessons.forEach(l => {
      if (l.isRecurring) {
        // Usually one day a week; a lesson moved to another weekday keeps its old day in the weeks before the move
        this.recurringDaysInWeek(l, weekDays).forEach(({ targetDay, old }) => {
        const exc = l.exceptions && (l.exceptions[targetDay.dateStr] || l.exceptions[targetDay.shortStr]);
        if (exc && exc.deleted) return;

        const status = exc?.status || 'planned';
        const time = exc?.time || old?.time || l.time || '10:00 - 11:00';
        const startTime = exc?.startTime || old?.startTime || l.startTime || time.split('-')[0].trim();
        const duration = Number(exc?.duration || old?.duration || l.duration || 60);
        const group = l.groupId ? this.getGroupById(l.groupId) : null;
        const teacher = l.teacherId ? this.getTeacherById(l.teacherId) : null;
        const lessonGroupIds = this.getLessonGroupIds(l, exc);
        // With a group filter, a joined lesson shows only on the days it includes that group
        if (filter.groupId && filter.groupId !== 'all' && l.groupId !== filter.groupId && !lessonGroupIds.includes(filter.groupId)) return;
        const joinedName = lessonGroupIds.length > 1
          ? lessonGroupIds.map(id => this.getGroupById(id).name).join(' + ')
          : null;

        resolvedLessons.push({
          ...l,
          id: l.id,
          baseId: l.id,
          linkedGroupIds: lessonGroupIds.slice(1),
          date: targetDay.dateStr,
          dateFormatted: targetDay.shortStr,
          dayIndex: targetDay.dayIndex,
          dayOfWeek: targetDay.dayName,
          dayShort: targetDay.dayShort,
          dayNumber: targetDay.dayNumber,
          time,
          startTime,
          duration,
          status: (isVacation || this.isSchoolBreak(targetDay.dateStr)) ? 'vacation' : status,
          actualStatus: status,
          isVacationPaused: isVacation || this.isSchoolBreak(targetDay.dateStr),
          group,
          teacher,
          groupName: joinedName || (group ? group.name : (l.topic || 'Группа')),
          isJoined: !!joinedName,
          color: l.color || this.pickColorForGroup(l.groupId),
          isRecurringInstance: true
        });
        });
      } else {
        const targetDay = weekDays.find(w => w.dateStr === l.date || w.shortStr === l.date);
        if (!targetDay) return;

        const status = l.status || 'planned';
        const group = l.groupId ? this.getGroupById(l.groupId) : null;
        const teacher = l.teacherId ? this.getTeacherById(l.teacherId) : null;
        const lessonGroupIds = this.getLessonGroupIds(l);
        const joinedName = lessonGroupIds.length > 1
          ? lessonGroupIds.map(id => this.getGroupById(id).name).join(' + ')
          : null;

        resolvedLessons.push({
          ...l,
          baseId: l.id,
          linkedGroupIds: lessonGroupIds.slice(1),
          isJoined: !!joinedName,
          date: targetDay.dateStr,
          dateFormatted: targetDay.shortStr,
          dayIndex: targetDay.dayIndex,
          dayOfWeek: targetDay.dayName,
          dayShort: targetDay.dayShort,
          dayNumber: targetDay.dayNumber,
          status: (isVacation || this.isSchoolBreak(targetDay.dateStr)) ? 'vacation' : status,
          actualStatus: status,
          isVacationPaused: isVacation || this.isSchoolBreak(targetDay.dateStr),
          group,
          teacher,
          groupName: joinedName || (group ? group.name : (l.topic || 'Урок')),
          color: l.color || this.pickColorForGroup(l.groupId),
          isRecurringInstance: false
        });
      }
    });

    return {
      weekDays,
      monday,
      sunday: weekDays[6].dateObj,
      isVacation,
      lessons: resolvedLessons
    };
  }

  addLesson(lessonData) {
    const id = 'rec-' + Date.now() + '-' + Math.random().toString(36).substr(2, 5);
    const isGroup = lessonData.targetType === 'group' || !!lessonData.groupId;
    const isRecurring = lessonData.isRecurring !== false;

    let dayName = lessonData.dayOfWeek || 'Понедельник';
    let dayIdx = RUSSIAN_DAYS.indexOf(dayName) !== -1 ? (RUSSIAN_DAYS.indexOf(dayName) + 1) : (lessonData.dayIndex || 1);

    if (lessonData.date && (!lessonData.dayOfWeek || lessonData.dayOfWeek === 'auto')) {
      const d = new Date(lessonData.date);
      if (!isNaN(d.getTime())) {
        const dDay = d.getDay();
        dayIdx = dDay === 0 ? 7 : dDay;
        dayName = RUSSIAN_DAYS[dayIdx - 1];
      }
    }

    const duration = Number(lessonData.duration) || 60;
    let startTime = lessonData.startTime || '10:00';
    if (!startTime && lessonData.time) {
      startTime = lessonData.time.split('-')[0].trim();
    }
    const [sH, sM] = startTime.split(':').map(n => parseInt(n, 10) || 0);
    const totalEndM = sH * 60 + sM + duration;
    const endH = Math.floor(totalEndM / 60) % 24;
    const endM = totalEndM % 60;
    const endTime = `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
    const timeStr = `${startTime} - ${endTime}`;

    const group = lessonData.groupId ? this.getGroupById(lessonData.groupId) : null;
    const teacherId = lessonData.teacherId || group?.teacherId || this.state.teachers[0]?.id || null;

    const newLesson = {
      id,
      targetType: isGroup ? 'group' : 'individual',
      groupId: lessonData.groupId || null,
      studentId: isGroup ? null : (lessonData.studentId || null),
      teacherId,
      dayOfWeek: dayName,
      dayIndex: dayIdx,
      startTime,
      endTime,
      time: timeStr,
      duration,
      date: lessonData.date || new Date().toISOString().split('T')[0],
      topic: lessonData.topic?.trim() || (group ? `Урок группы ${group.name}` : 'English Lesson'),
      status: lessonData.status || 'planned',
      format: lessonData.format || (group?.classroom || 'Очно (Кабинет 1)'),
      isRecurring,
      color: lessonData.color || this.pickColorForGroup(lessonData.groupId),
      linkedGroupIds: isGroup ? (lessonData.linkedGroupIds || []).filter(id => id && id !== lessonData.groupId) : [],
      exceptions: {}
    };

    this.state.schedule.push(newLesson);
    this.saveState(true);
    return newLesson;
  }

  updateLesson(id, lessonData, updateScope = 'recurring', targetDate = null) {
    let index = this.state.schedule.findIndex(s => s.id === id || String(s.id) === String(id));
    if (index === -1 && id) {
      index = this.state.schedule.findIndex(s => s.baseId === id || String(s.baseId) === String(id));
    }
    if (index === -1) return null;

    const lesson = this.state.schedule[index];
    const oldStatus = lesson.status;

    if (lesson.isRecurring && updateScope === 'single') {
      const effectiveDate = targetDate || lesson.date || new Date().toISOString().slice(0, 10);
      if (!lesson.exceptions) lesson.exceptions = {};
      const prevExc = lesson.exceptions[effectiveDate] || {};
      const wasCompleted = prevExc.status === 'completed' || (oldStatus === 'completed' && !prevExc.status);

      const newExcData = { ...lessonData };
      if (lessonData.status === 'planned') {
        newExcData.manualPlanned = true;
        delete newExcData.completedAt;
      } else if (lessonData.status === 'completed') {
        delete newExcData.manualPlanned;
      }

      lesson.exceptions[effectiveDate] = {
        ...(lesson.exceptions[effectiveDate] || {}),
        ...newExcData
      };
      if (lessonData.status === 'planned') {
        delete lesson.exceptions[effectiveDate].completedAt;
      }

      if (typeof effectiveDate === 'string' && effectiveDate.includes('-')) {
        const parts = effectiveDate.split('-');
        if (parts.length === 3) {
          const shortStr = `${parts[2]}.${parts[1]}`;
          lesson.exceptions[shortStr] = {
            ...(lesson.exceptions[shortStr] || {}),
            ...newExcData
          };
          if (lessonData.status === 'planned') {
            delete lesson.exceptions[shortStr].completedAt;
          }
        }
      }

      if (lessonData.status === 'completed' && !wasCompleted) {
        try {
          this._handleLessonCompletion(lesson, effectiveDate);
        } catch (err) {
          console.warn('⚠️ _handleLessonCompletion warning:', err);
        }
        const group = lesson.groupId ? this.getGroupById(lesson.groupId) : null;
        this.logActivity({
          type: 'lesson',
          title: 'Урок проведен',
          details: `Урок группы «${group?.name || lesson.topic || 'Урок'}» (${effectiveDate}) отмечен как проведенный`
        });
      } else if ((lessonData.status === 'planned' || lessonData.status === 'cancelled') && wasCompleted) {
        try {
          this._rollbackLessonCompletion(lesson, effectiveDate);
        } catch (err) {
          console.warn('⚠️ _rollbackLessonCompletion warning:', err);
        }
        const group = lesson.groupId ? this.getGroupById(lesson.groupId) : null;
        this.logActivity({
          type: 'lesson',
          title: lessonData.status === 'planned' ? 'Урок возвращен в запланированные' : 'Урок отменен',
          details: `Статус урока группы «${group?.name || lesson.topic || 'Урок'}» (${effectiveDate}) изменен на ${lessonData.status === 'planned' ? '«Запланирован»' : '«Отменен»'}`
        });
      }

      this.saveState(true);
      return { ...lesson, ...lesson.exceptions[effectiveDate], date: effectiveDate };
    }

    if (lessonData.date && !lessonData.dayOfWeek) {
      const d = new Date(lessonData.date);
      if (!isNaN(d.getTime())) {
        const dDay = d.getDay();
        const dIdx = dDay === 0 ? 7 : dDay;
        lessonData.dayIndex = dIdx;
        lessonData.dayOfWeek = RUSSIAN_DAYS[dIdx - 1];
      }
    } else if (lessonData.dayOfWeek && !lessonData.dayIndex) {
      const idx = RUSSIAN_DAYS.indexOf(lessonData.dayOfWeek);
      if (idx !== -1) lessonData.dayIndex = idx + 1;
    }

    // Moved to another weekday for all weeks: the weeks before the move keep the old day
    // (schedule, attendance journal, lesson counts). The move starts with the week of the chosen date.
    if (lesson.isRecurring && updateScope !== 'single' && lessonData.dayIndex && Number(lessonData.dayIndex) !== Number(lesson.dayIndex)) {
      const base = new Date(String(targetDate || lessonData.date || this.todayDateStr()).slice(0, 10) + 'T12:00:00');
      if (!isNaN(base)) {
        base.setDate(base.getDate() - ((base.getDay() + 6) % 7) - 1); // the Sunday before that week
        const until = `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`;
        const prev = this.recurringDayHistory(lesson);
        const from = this.recurringActiveFrom(lesson) || undefined;
        lesson.dayHistory = [...prev.map(h => ({ ...h })), { dayIndex: Number(lesson.dayIndex), dayOfWeek: lesson.dayOfWeek, time: lesson.time, startTime: lesson.startTime, duration: lesson.duration, ...(from ? { from } : {}), until }]
          .filter(h => !h.until || !h.from || h.from <= h.until);
      }
    }

    if (lessonData.duration) {
      lessonData.duration = Number(lessonData.duration);
    }

    if (lessonData.startTime) {
      const dur = lessonData.duration || lesson.duration || 60;
      const [sH, sM] = lessonData.startTime.split(':').map(n => parseInt(n, 10) || 0);
      const totalEndM = sH * 60 + sM + dur;
      const endH = Math.floor(totalEndM / 60) % 24;
      const endM = totalEndM % 60;
      lessonData.endTime = `${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`;
      lessonData.time = `${lessonData.startTime} - ${lessonData.endTime}`;
    }

    if (lesson.isRecurring && lessonData.status === 'completed' && updateScope !== 'single') {
      delete lessonData.status;
    }

    if (lesson.isRecurring && lessonData.status === 'planned') {
      const effectiveDate = targetDate || lesson.date;
      if (effectiveDate && lesson.exceptions) {
        const prevExc = lesson.exceptions[effectiveDate];
        if (prevExc) {
          const wasCompleted = prevExc.status === 'completed';
          lesson.exceptions[effectiveDate] = {
            ...lesson.exceptions[effectiveDate],
            status: 'planned',
            manualPlanned: true
          };
          delete lesson.exceptions[effectiveDate].completedAt;
          if (wasCompleted) {
            this._rollbackLessonCompletion(lesson, effectiveDate);
          }
        }
        if (typeof effectiveDate === 'string' && effectiveDate.includes('-')) {
          const parts = effectiveDate.split('-');
          if (parts.length === 3) {
            const shortStr = `${parts[2]}.${parts[1]}`;
            if (lesson.exceptions[shortStr]) {
              lesson.exceptions[shortStr] = {
                ...lesson.exceptions[shortStr],
                status: 'planned',
                manualPlanned: true
              };
              delete lesson.exceptions[shortStr].completedAt;
            }
          }
        }
      }
    }

    if (!lesson.isRecurring) {
      if (lessonData.status === 'planned') {
        lessonData.manualPlanned = true;
        delete lessonData.completedAt;
      } else if (lessonData.status === 'completed') {
        delete lessonData.manualPlanned;
      }
    }

    this.state.schedule[index] = {
      ...this.state.schedule[index],
      ...lessonData
    };

    if (lessonData.status === 'completed' && oldStatus !== 'completed') {
      this._handleLessonCompletion(this.state.schedule[index], targetDate || lesson.date);
      const group = this.state.schedule[index].groupId ? this.getGroupById(this.state.schedule[index].groupId) : null;
      this.logActivity({
        type: 'lesson',
        title: 'Урок проведен',
        details: `Урок «${group?.name || this.state.schedule[index].topic || 'Урок'}» (${targetDate || lesson.date || ''}) отмечен как проведенный`
      });
    } else if ((lessonData.status === 'planned' || lessonData.status === 'cancelled') && oldStatus === 'completed' && !lesson.isRecurring) {
      this._rollbackLessonCompletion(this.state.schedule[index], targetDate || lesson.date);
      const group = this.state.schedule[index].groupId ? this.getGroupById(this.state.schedule[index].groupId) : null;
      this.logActivity({
        type: 'lesson',
        title: lessonData.status === 'planned' ? 'Урок возвращен в запланированные' : 'Урок отменен',
        details: `Статус урока «${group?.name || this.state.schedule[index].topic || 'Урок'}» (${targetDate || lesson.date || ''}) изменен на ${lessonData.status === 'planned' ? '«Запланирован»' : '«Отменен»'}`
      });
    }

    this.saveState(true);
    return this.state.schedule[index];
  }

  updateLessonStatus(id, newStatus, targetDate = null, updateScope = 'single') {
    return this.updateLesson(id, { status: newStatus }, updateScope, targetDate);
  }

  deleteLesson(id, deleteScope = 'recurring', targetDate = null) {
    if (!Array.isArray(this.state.schedule)) return;
    let index = this.state.schedule.findIndex(s => s.id === id || String(s.id) === String(id));
    if (index === -1 && id) {
      index = this.state.schedule.findIndex(s => s.baseId === id || String(s.baseId) === String(id));
    }
    if (index === -1) {
      console.warn('deleteLesson: lesson not found by id', id);
      return;
    }

    const lesson = this.state.schedule[index];
    const isRecurring = Boolean(lesson.isRecurring || lesson.id?.startsWith('rec-'));

    if (isRecurring && deleteScope === 'single' && targetDate) {
      if (!lesson.exceptions) lesson.exceptions = {};
      lesson.exceptions[targetDate] = { deleted: true };
      if (typeof targetDate === 'string') {
        if (targetDate.includes('-')) {
          const parts = targetDate.split('-');
          if (parts.length === 3) {
            lesson.exceptions[`${parts[2]}.${parts[1]}`] = { deleted: true };
          }
        } else if (targetDate.includes('.')) {
          const parts = targetDate.split('.');
          if (parts.length >= 2) {
            const year = parts[2] || new Date().getFullYear();
            lesson.exceptions[`${year}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`] = { deleted: true };
          }
        }
      }
      this.saveState(true);
      return;
    }

    this.state.schedule.splice(index, 1);
    this.saveState(true);
  }

  _handleLessonCompletion(lesson, dateStr) {
    // A joined lesson moves every group in it to its next textbook lesson
    const lessonGroupIds = this.getLessonGroupIds(lesson, this._exceptionFor(lesson, dateStr));
    if (lessonGroupIds.length > 1) {
      lessonGroupIds.forEach(gid => this._handleLessonCompletion({ ...lesson, groupId: gid, linkedGroupIds: [], exceptions: {} }, dateStr));
      return;
    }
    const group = lesson.groupId ? this.getGroupById(lesson.groupId) : null;
    const student = lesson.studentId ? this.getStudentById(lesson.studentId) : null;
    const tbName = group?.textbook || student?.textbook;
    if (!tbName) return;
    // Two lessons of the group on the same day (a duplicate in the schedule) move the textbook once
    if (group && this._groupHeldByOtherLesson(group.id, dateStr, lesson.id)) return;

    try {
      if (group) {
        // Advance lesson specifically for this group
        if (!Array.isArray(group.conductedLessons)) {
          group.conductedLessons = [];
        }
        let conducted = false;
        for (let m = 1; m <= 10; m++) {
          for (let l = 1; l <= 8; l++) {
            const key = `${m}-${l}`;
            if (!group.conductedLessons.includes(key)) {
              this.setGroupLessonConducted(group.id, m, l, true);
              conducted = true;
              break;
            }
          }
          if (conducted) break;
        }
      } else {
        // Fallback for non-group individual lessons
        const months = this.getMonthsForTextbook(tbName);
        for (const m of months) {
          const lessons = this.getLessonsForMonth(tbName, m.num);
          const nextL = lessons.find(l => !l.isConducted);
          if (nextL) {
            this.conductLessonByHierarchy(tbName, m.num, nextL.lessonNumber);
            break;
          }
        }
      }
    } catch (err) {
      console.warn('⚠️ Error in _handleLessonCompletion for', tbName, err);
    }
  }

  /** Another lesson of the schedule (not lessonId) is marked held for this group on that day */
  _groupHeldByOtherLesson(groupId, dateStr, lessonId) {
    if (!groupId || !dateStr) return false;
    const day = String(dateStr).slice(0, 10);
    return (this.state.schedule || []).some(l => {
      if (!l || String(l.id) === String(lessonId)) return false;
      if (l.groupId !== groupId && !(l.linkedGroupIds || []).includes(groupId)) return false;
      if (l.isRecurring) {
        const e = l.exceptions && l.exceptions[day];
        return Boolean(e && !e.deleted && e.status === 'completed');
      }
      return l.date === day && l.status === 'completed';
    });
  }

  _exceptionFor(lesson, dateStr) {
    if (!lesson || !lesson.isRecurring || !lesson.exceptions || !dateStr) return null;
    return lesson.exceptions[dateStr] || null;
  }

  _rollbackLessonCompletion(lesson, dateStr) {
    const lessonGroupIds = this.getLessonGroupIds(lesson, this._exceptionFor(lesson, dateStr));
    if (lessonGroupIds.length > 1) {
      lessonGroupIds.forEach(gid => this._rollbackLessonCompletion({ ...lesson, groupId: gid, linkedGroupIds: [], exceptions: {} }, dateStr));
      return;
    }
    const group = lesson.groupId ? this.getGroupById(lesson.groupId) : null;
    if (!group || !Array.isArray(group.conductedLessons) || group.conductedLessons.length === 0) return;
    // Another lesson of the group that day is still held: the textbook step stays
    if (this._groupHeldByOtherLesson(group.id, dateStr, lesson.id)) return;
    try {
      // Find and remove the latest conducted lesson key for this group
      for (let m = 10; m >= 1; m--) {
        for (let l = 8; l >= 1; l--) {
          const key = `${m}-${l}`;
          if (group.conductedLessons.includes(key)) {
            this.setGroupLessonConducted(group.id, m, l, false);
            return;
          }
        }
      }
    } catch (err) {
      console.warn('⚠️ Error in _rollbackLessonCompletion:', err);
    }
  }

  // =========================================================================
  // Yearly Schedule Matrix & Generator (10 Months x 8 Lessons = 80 Dates)
  // =========================================================================

  calculateDefaultYearlyDates(param1 = 'пн-чт', param2 = 2026, param3 = '11.01') {
    let startDate = '07.09';
    let dayPair = 'пн-чт';
    let customWeekdays = null;
    let holidayStart = '25.12';
    let holidayEnd = '10.01';
    let baseYear = 2026;

    if (typeof param1 === 'object' && param1 !== null) {
      startDate = param1.startDate || '07.09';
      dayPair = param1.dayPair || 'пн-чт';
      customWeekdays = param1.customWeekdays || null;
      holidayStart = param1.holidayStart || '25.12';
      holidayEnd = param1.holidayEnd || (param1.januaryResumeDate ? param1.januaryResumeDate : '10.01');
      if (param1.januaryResumeDate && !param1.holidayEnd) {
        holidayEnd = '10.01';
      }
      baseYear = param1.baseYear || 2026;
    } else {
      dayPair = param1 || 'пн-чт';
      baseYear = param2 || 2026;
      if (param3) {
        if (typeof param3 === 'string' && param3.includes('-')) {
          const parts = param3.split('-');
          holidayStart = parts[0];
          holidayEnd = parts[1];
        } else {
          holidayEnd = '10.01';
        }
      }
    }

    // Parse start date
    let startD = new Date(baseYear, 8, 7); // Default 07.09
    if (typeof startDate === 'string') {
      if (startDate.includes('-')) {
        const p = startDate.split('-').map(Number);
        startD = new Date(p[0], p[1] - 1, p[2]);
      } else if (startDate.includes('.')) {
        const p = startDate.split('.').map(Number);
        const y = p.length > 2 ? p[2] : baseYear;
        startD = new Date(y, p[1] - 1, p[0]);
      }
    }

    // Parse holiday interval
    let holStartD = new Date(baseYear, 11, 25); // Default 25.12
    if (typeof holidayStart === 'string' && holidayStart.includes('.')) {
      const p = holidayStart.split('.').map(Number);
      const y = p.length > 2 ? p[2] : baseYear;
      holStartD = new Date(y, p[1] - 1, p[0]);
    }

    let holEndD = new Date(baseYear + 1, 0, 10); // Default 10.01
    if (typeof holidayEnd === 'string' && holidayEnd.includes('.')) {
      const p = holidayEnd.split('.').map(Number);
      const y = p.length > 2 ? p[2] : (baseYear + 1);
      holEndD = new Date(y, p[1] - 1, p[0]);
    }

    // Target weekdays (Sun=0, Mon=1, Tue=2, Wed=3, Thu=4, Fri=5, Sat=6)
    const pairMap = {
      'пн-чт': [1, 4],
      'вт-пт': [2, 5],
      'ср-пт': [3, 5],
      'ср-сб': [3, 6],
      'пн-ср': [1, 3],
      'вт-чт': [2, 4],
      'сб-вс': [6, 0],
      'пн-ср-пт': [1, 3, 5]
    };

    let targetWeekdays = [1, 4];
    if (customWeekdays && Array.isArray(customWeekdays) && customWeekdays.length > 0) {
      targetWeekdays = customWeekdays;
    } else if (typeof dayPair === 'string') {
      const cleaned = dayPair.toLowerCase().replace(/\s+/g, '');
      targetWeekdays = pairMap[cleaned] || [1, 4];
    }

    const dayNames = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
    const shortDayNames = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

    const monthNamesList = [
      '', '01. Сентябрь', '02. Октябрь', '03. Ноябрь', '04. Декабрь',
      '05. Январь', '06. Февраль', '07. Март', '08. Апрель', '09. Май', '10. Июнь'
    ];

    let curr = new Date(startD);
    while (!targetWeekdays.includes(curr.getDay())) {
      curr.setDate(curr.getDate() + 1);
    }

    const matrix = [];

    for (let m = 1; m <= 10; m++) {
      const monthLessons = [];

      // If month 5 (Jan) and curr <= holEndD, jump past holiday
      if (m === 5 && curr <= holEndD) {
        curr = new Date(holEndD);
        curr.setDate(curr.getDate() + 1);
        while (!targetWeekdays.includes(curr.getDay())) {
          curr.setDate(curr.getDate() + 1);
        }
      }

      for (let l = 1; l <= 8; l++) {
        // Check if inside holiday
        if (curr >= holStartD && curr <= holEndD) {
          curr = new Date(holEndD);
          curr.setDate(curr.getDate() + 1);
          while (!targetWeekdays.includes(curr.getDay())) {
            curr.setDate(curr.getDate() + 1);
          }
        }

        const y = curr.getFullYear();
        const mm = String(curr.getMonth() + 1).padStart(2, '0');
        const dd = String(curr.getDate()).padStart(2, '0');
        const isoDate = `${y}-${mm}-${dd}`;
        const shortDisplay = `${dd}.${mm}`;
        const dayOfWeek = dayNames[curr.getDay()];
        const shortDay = shortDayNames[curr.getDay()];

        monthLessons.push({
          monthNumber: m,
          monthIndex: m,
          lessonNumber: l,
          lessonNumberInMonth: l,
          date: shortDisplay,
          isoDate,
          shortDisplay,
          displayDate: shortDisplay,
          dayOfWeek,
          dayOfWeekShort: shortDay,
          shortDay
        });

        // Advance to next target weekday
        curr.setDate(curr.getDate() + 1);
        while (!targetWeekdays.includes(curr.getDay())) {
          curr.setDate(curr.getDate() + 1);
        }
      }

      matrix.push({
        monthNumber: m,
        monthIndex: m,
        monthName: monthNamesList[m] || `Месяц ${m}`,
        lessons: monthLessons,
        dates: monthLessons
      });
    }

    return matrix;
  }

  generateYearlyScheduleForGroup({
    groupId,
    teacherId = null,
    time = '16:00 - 17:00',
    format = 'Очно (Кабинет 2)',
    startDate = '07.09',
    dayPair = 'пн-чт',
    customWeekdays = null,
    holidayStart = '25.12',
    holidayEnd = '10.01',
    baseYear = 2026,
    januaryResumeDate = '11.01',
    customDatesMatrix = null,
    replaceExisting = true
  }) {
    if (!groupId) return null;
    const group = this.getGroupById(groupId);
    if (!group) return null;

    const teacher = teacherId ? this.getTeacherById(teacherId) : this.getTeacherById(group.teacherId);
    const assignedTeacherId = teacher ? teacher.id : (group.teacherId || (this.state.teachers[0]?.id || ''));
    const textbookName = group.textbook || (this.getTextbooks()[0] || 'English world 1');

    if (replaceExisting) {
      // Remove previous group lessons so clean 80 lessons are installed
      this.state.schedule = this.state.schedule.filter(s => s.groupId !== groupId);
    }

    const matrix = customDatesMatrix || this.calculateDefaultYearlyDates({
      startDate,
      dayPair,
      customWeekdays,
      holidayStart,
      holidayEnd: holidayEnd || (januaryResumeDate === '11.01' ? '10.01' : holidayEnd),
      baseYear
    });

    const createdLessons = [];

    matrix.forEach(mObj => {
      const mNum = mObj.monthNumber || mObj.monthIndex || 1;
      const lessonList = mObj.lessons || mObj.dates || [];

      lessonList.forEach(lObj => {
        const lNum = lObj.lessonNumber || lObj.lessonNumberInMonth || 1;
        const hierDetails = this.getLessonDetails(textbookName, mNum, lNum);
        const topic = hierDetails.topic || `Урок ${lNum}: Материалы ${mNum} месяца`;

        const id = 'sch-' + groupId + '-m' + mNum + '-l' + lNum + '-' + Date.now().toString(36);
        const newLesson = {
          id,
          targetType: 'group',
          groupId,
          studentId: null,
          teacherId: assignedTeacherId,
          monthNumber: mNum,
          lessonNumber: lNum,
          lessonNumberInMonth: lNum,
          dayOfWeek: lObj.dayOfWeek || 'Понедельник',
          dayOfWeekShort: lObj.dayOfWeekShort || lObj.shortDay || 'пн',
          time: lObj.time || time,
          date: lObj.date || lObj.shortDisplay || '01.09',
          topic,
          status: (mNum === 1 && lNum <= 4) ? 'completed' : 'planned',
          format
        };

        this.state.schedule.push(newLesson);
        createdLessons.push(newLesson);
      });
    });

    group.scheduleDays = dayPair;
    group.scheduleTime = time;
    if (teacher) group.teacherId = teacher.id;
    if (format) group.classroom = format;

    this.saveState();
    return createdLessons;
  }

  copyScheduleToGroup({
    sourceGroupId,
    targetGroupId,
    newTime = '18:00 - 19:00',
    newTeacherId = null,
    newFormat = null,
    replaceExisting = true
  }) {
    if (!sourceGroupId || !targetGroupId) return null;
    const sourceGroup = this.getGroupById(sourceGroupId);
    const targetGroup = this.getGroupById(targetGroupId);
    if (!sourceGroup || !targetGroup) return null;

    let sourceSchedule = this.getSchedule({ groupId: sourceGroupId });
    if (!sourceSchedule.length) {
      // If source group doesn't have schedule yet, generate one for it first
      sourceSchedule = this.generateYearlyScheduleForGroup({
        groupId: sourceGroupId,
        time: sourceGroup.scheduleTime || '16:00 - 17:00',
        format: sourceGroup.classroom || 'Кабинет 2'
      });
    }

    const targetTeacherId = newTeacherId || targetGroup.teacherId || sourceGroup.teacherId;
    const targetFormat = newFormat || targetGroup.classroom || 'Кабинет 2';
    const targetTextbook = targetGroup.textbook || sourceGroup.textbook;

    if (replaceExisting) {
      this.state.schedule = this.state.schedule.filter(s => s.groupId !== targetGroupId);
    }

    const createdLessons = [];
    sourceSchedule.forEach(sLesson => {
      const mNum = sLesson.monthNumber || 1;
      const lNum = sLesson.lessonNumber || sLesson.lessonNumberInMonth || 1;
      const hierDetails = this.getLessonDetails(targetTextbook, mNum, lNum);
      const topic = hierDetails.topic || sLesson.topic;

      const id = 'sch-' + targetGroupId + '-m' + mNum + '-l' + lNum + '-' + Date.now().toString(36);
      const newLesson = {
        id,
        targetType: 'group',
        groupId: targetGroupId,
        studentId: null,
        teacherId: targetTeacherId,
        monthNumber: mNum,
        lessonNumber: lNum,
        lessonNumberInMonth: lNum,
        dayOfWeek: sLesson.dayOfWeek,
        dayOfWeekShort: sLesson.dayOfWeekShort || sLesson.dayOfWeek?.slice(0, 2).toLowerCase() || 'пн',
        time: newTime || sLesson.time,
        date: sLesson.date,
        topic,
        status: 'planned',
        format: targetFormat
      };

      this.state.schedule.push(newLesson);
      createdLessons.push(newLesson);
    });

    targetGroup.scheduleDays = sourceGroup.scheduleDays || 'пн - чт';
    targetGroup.scheduleTime = newTime || sourceGroup.scheduleTime;
    if (newTeacherId) targetGroup.teacherId = newTeacherId;
    if (newFormat) targetGroup.classroom = newFormat;

    this.saveState();
    return createdLessons;
  }

  getYearlyScheduleMatrix(groupId) {
    if (!groupId) return [];
    const group = this.getGroupById(groupId);
    if (!group) return [];

    const groupLessons = this.getSchedule({ groupId });

    const textbookName = group.textbook || (this.getTextbooks()[0] || 'English world 1');

    return MONTH_NAMES.map(m => {
      const monthNumber = m.num;
      const monthScheduleLessons = groupLessons.filter(s => s.monthNumber === monthNumber);

      const lessons = [];
      for (let l = 1; l <= 8; l++) {
        const existing = monthScheduleLessons.find(s => (s.lessonNumber === l || s.lessonNumberInMonth === l));
        const hierDetails = this.getLessonDetails(textbookName, monthNumber, l);

        if (existing) {
          lessons.push({
            id: existing.id,
            monthNumber,
            monthIndex: monthNumber,
            lessonNumber: l,
            lessonNumberInMonth: l,
            date: existing.date,
            displayDate: existing.date,
            dayOfWeek: existing.dayOfWeek,
            dayOfWeekShort: existing.dayOfWeekShort || existing.dayOfWeek?.slice(0, 2).toLowerCase() || 'пн',
            time: existing.time,
            status: existing.status,
            topic: existing.topic,
            format: existing.format,
            isConducted: existing.status === 'completed' || hierDetails.isConducted,
            hasFiles: (hierDetails.files && hierDetails.files.length > 0),
            hasHomework: (hierDetails.homework && !!hierDetails.homework.text),
            vocabularyCount: (hierDetails.vocabulary ? hierDetails.vocabulary.length : 0)
          });
        } else {
          lessons.push({
            id: null,
            monthNumber,
            monthIndex: monthNumber,
            lessonNumber: l,
            lessonNumberInMonth: l,
            date: '',
            displayDate: '—',
            dayOfWeek: '',
            dayOfWeekShort: '',
            time: group.scheduleTime || '16:00 - 17:00',
            status: 'unassigned',
            topic: hierDetails.topic || `Урок ${l}`,
            format: group.classroom || 'Очно',
            isConducted: false,
            hasFiles: false,
            hasHomework: false,
            vocabularyCount: 0
          });
        }
      }

      return {
        monthNumber,
        monthIndex: monthNumber,
        monthName: m.name,
        lessons,
        dates: lessons
      };
    });
  }

  // --- Points & Grades System ---
  getPointRecords(studentId = null) {
    // Also accepts { studentId } (used by the classroom window)
    if (studentId && typeof studentId === 'object') studentId = studentId.studentId || null;
    let list = [...this.state.pointRecords];
    if (studentId) {
      list = list.filter(p => p.studentId === studentId);
    }
    return list.sort((a, b) => new Date(b.date) - new Date(a.date));
  }

  awardPoints({ studentId, teacherId, points, type = 'add', category, comment, date, excludeFromRating = false }) {
    let parsedPoints = Math.abs(Number(points));
    if (isNaN(parsedPoints) || parsedPoints === 0) return null;

    if (type === 'deduct') {
      parsedPoints = -parsedPoints;
    }

    const defaultCategory = parsedPoints >= 0 ? 'Активность' : 'Несданное ДЗ';
    const finalCategory = category || defaultCategory;
    const finalComment = comment?.trim() || finalCategory;

    // Guard against awarding one-time Survey (+200) bonus more than once
    if (finalCategory === 'Анкета' && parsedPoints > 0) {
      const alreadyHasSurveyRecord = Array.isArray(this.state.pointRecords) &&
        this.state.pointRecords.some(r => r.studentId === studentId && r.category === 'Анкета');
      const student = this.getStudentById(studentId);
      if (alreadyHasSurveyRecord || student?.surveyBonusAwarded) {
        console.warn(`[Store] Survey bonus already awarded to student ${studentId}. Skipping duplicate.`);
        return null;
      }
      if (student) {
        student.surveyBonusAwarded = true;
      }
    }

    const id = 'pt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    const record = {
      id,
      studentId,
      teacherId: teacherId || 'admin',
      type: parsedPoints >= 0 ? 'add' : 'deduct',
      date: date || new Date().toISOString(),
      points: parsedPoints,
      category: finalCategory,
      comment: finalComment,
      excludeFromRating: Boolean(excludeFromRating)
    };

    this.state.pointRecords.unshift(record);

    const student = this.getStudentById(studentId);
    if (student) {
      student.totalPoints = Math.max(0, (student.totalPoints || 0) + parsedPoints);
      if (parsedPoints > 0 && !excludeFromRating) {
        student.lifetimePoints = (student.lifetimePoints || 0) + parsedPoints;
      }
    }

    this.logActivity({
      type: 'points',
      title: parsedPoints >= 0 ? 'Начисление баллов' : 'Списание баллов',
      details: `${parsedPoints > 0 ? '+' : ''}${parsedPoints} ⭐ ученику ${student?.fullName || studentId} (${finalCategory}${finalComment && finalComment !== finalCategory ? ': ' + finalComment : ''})${excludeFromRating ? ' [Вне рейтинга]' : ''}`
    });

    this.saveState();
    return record;
  }

  /**
   * Group award. Students marked absent at today's lesson are skipped (unless options.includeAbsent).
   * Accepts a list of items or { studentIds, points, type, category, comment, teacherId }.
   * The returned array has .skippedAbsent (names of skipped students).
   */
  awardPointsBatch(items = [], options = {}) {
    if (items && !Array.isArray(items) && Array.isArray(items.studentIds)) {
      const { studentIds, ...rest } = items;
      items = studentIds.map(studentId => ({ ...rest, studentId }));
    }
    if (!Array.isArray(items) || items.length === 0) return Object.assign([], { skippedAbsent: [] });
    const skippedAbsent = [];
    // A single chosen student is awarded on purpose even if marked absent
    if (!options.includeAbsent && items.length > 1) {
      const absentByGroup = new Map();
      items = items.filter(item => {
        const st = this.getStudentById(item.studentId);
        const gid = st ? st.groupId : null;
        if (!absentByGroup.has(gid)) absentByGroup.set(gid, this.getAbsentStudentIdsToday(gid));
        if (absentByGroup.get(gid).has(item.studentId)) {
          skippedAbsent.push(st ? st.fullName : item.studentId);
          return false;
        }
        return true;
      });
    }
    const nowIso = new Date().toISOString();
    const createdRecords = [];
    const batchExcludeFromRating = Boolean(options.excludeFromRating);

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      let parsedPoints = Math.abs(Number(item.points));
      if (isNaN(parsedPoints) || parsedPoints === 0) continue;

      if (item.type === 'deduct') {
        parsedPoints = -parsedPoints;
      }

      const defaultCategory = parsedPoints >= 0 ? 'Активность' : 'Несданное ДЗ';
      const finalCategory = item.category || defaultCategory;
      const finalComment = item.comment?.trim() || finalCategory;
      const excludeFromRating = Boolean(item.excludeFromRating !== undefined ? item.excludeFromRating : batchExcludeFromRating);

      const id = 'pt-' + Date.now() + '-' + i + '-' + Math.random().toString(36).slice(2, 6);
      const record = {
        id,
        studentId: item.studentId,
        teacherId: item.teacherId || 'admin',
        type: parsedPoints >= 0 ? 'add' : 'deduct',
        date: item.date || nowIso,
        points: parsedPoints,
        category: finalCategory,
        comment: finalComment,
        excludeFromRating
      };

      createdRecords.push(record);
      this.state.pointRecords.unshift(record);

      const student = this.getStudentById(item.studentId);
      if (student) {
        student.totalPoints = Math.max(0, (student.totalPoints || 0) + parsedPoints);
        if (parsedPoints > 0 && !excludeFromRating) {
          student.lifetimePoints = (student.lifetimePoints || 0) + parsedPoints;
        }
      }
    }

    if (createdRecords.length > 0) {
      this.logActivity({
        type: 'points',
        title: 'Групповое начисление баллов',
        details: `Баллы выставлены ${createdRecords.length} ученикам`
      });
      this.saveState();
    }

    createdRecords.skippedAbsent = skippedAbsent;
    return createdRecords;
  }

  deletePointRecord(id) {
    const record = this.state.pointRecords.find(p => p.id === id);
    if (record) {
      const student = this.getStudentById(record.studentId);
      if (student) {
        student.totalPoints = Math.max(0, (student.totalPoints || 0) - record.points);
        if (record.points > 0) {
          student.lifetimePoints = Math.max(0, (student.lifetimePoints || 0) - record.points);
        }
      }
      this.state.pointRecords = this.state.pointRecords.filter(p => p.id !== id);
      this.logActivity({
        type: 'points',
        title: 'Удаление записи баллов',
        details: `Удалена запись на ${record.points} ⭐ у ученика ${student?.fullName || record.studentId}`
      });
      this.saveState(true);
    }
  }

  // --- Monthly Group Competition & Leaderboard System ---
  /** Months of the school year, from the month of its start to the month of its end (keys 'YYYY-MM', num 1…) */
  getAcademicMonthsList() {
    const year = this.getSchoolYear();
    if (this._academicMonths && this._academicMonths.stamp === year.start + year.end) return this._academicMonths.list;
    const list = [];
    let y = Number(year.start.slice(0, 4));
    let m = Number(year.start.slice(5, 7)) - 1;
    const endKey = year.end.slice(0, 7);
    for (let num = 1; num <= 14; num++) {
      const key = `${y}-${String(m + 1).padStart(2, '0')}`;
      list.push({ key, name: `${MONTH_NAMES_RU[m]} ${y}`, shortName: MONTH_NAMES_RU[m], year: y, monthIndex: m, num });
      if (key >= endKey) break;
      m++; if (m > 11) { m = 0; y++; }
    }
    this._academicMonths = { stamp: year.start + year.end, list };
    return list;
  }

  /** The school year: { start, breakFrom, breakTo, end } (YYYY-MM-DD), set by the admin in «Учебный год» */
  getSchoolYear() {
    const s = this.state.schoolYear || {};
    const ok = isIsoDay(s.start) && isIsoDay(s.end) && s.start < s.end;
    const y = ok ? s : DEFAULT_SCHOOL_YEAR;
    const hasBreak = ok ? isIsoDay(s.breakFrom) && isIsoDay(s.breakTo) && s.breakFrom <= s.breakTo : true;
    return { start: y.start, end: y.end, breakFrom: hasBreak ? y.breakFrom : null, breakTo: hasBreak ? y.breakTo : null };
  }

  /** Save the school year (admin). Returns { success, message } */
  setSchoolYear({ start, breakFrom, breakTo, end }) {
    if (!isIsoDay(start) || !isIsoDay(end)) return { success: false, message: 'Укажите начало и конец учебного года' };
    if (start >= end) return { success: false, message: 'Конец учебного года должен быть позже начала' };
    const hasBreak = isIsoDay(breakFrom) || isIsoDay(breakTo);
    if (hasBreak) {
      if (!isIsoDay(breakFrom) || !isIsoDay(breakTo)) return { success: false, message: 'Укажите обе даты каникул' };
      if (breakFrom > breakTo) return { success: false, message: 'Каникулы: дата «по» раньше даты «с»' };
      if (breakFrom <= start || breakTo >= end) return { success: false, message: 'Каникулы должны быть внутри учебного года' };
    }
    this.state.schoolYear = { start, end, breakFrom: hasBreak ? breakFrom : '', breakTo: hasBreak ? breakTo : '' };
    this._lessonMonthsCache = null;
    this._academicMonths = null;
    this.logActivity({ type: 'system', title: 'Учебный год изменён', details: `Начало ${start}, каникулы ${hasBreak ? breakFrom + ' – ' + breakTo : 'нет'}, конец ${end}` });
    this.saveState(true);
    this.notify();
    return { success: true, message: 'Учебный год сохранён' };
  }

  /** New Year look for everyone: { on, style } (settings key festive). Only the admin changes it; the server checks too. */
  setFestive({ on, style }) {
    if (readSession()?.role !== 'admin') return { success: false, message: 'Оформление меняет администратор' };
    const known = FESTIVE_STYLES.find(s => s.id === style) || FESTIVE_STYLES[0];
    this.state.festive = { on: Boolean(on), style: known.id, at: new Date().toISOString() };
    this.logActivity({ type: 'system', title: 'Новогоднее оформление', details: on ? `Включено: «${known.name}»` : 'Выключено' });
    this.saveState(true);
    this.notify();
    return { success: true, message: on ? `Новогоднее оформление включено: «${known.name}»` : 'Новогоднее оформление выключено' };
  }

  /** A day of the winter break of the school year */
  isSchoolBreak(dateStr) {
    const y = this.getSchoolYear();
    return Boolean(y.breakFrom && dateStr && dateStr >= y.breakFrom && dateStr <= y.breakTo);
  }

  /**
   * Calculates monthly leaderboard for a group strictly within the specified month/year.
   * Total/previous months' points are completely ignored.
   * Only positive additions and negative deductions that occurred in this month are calculated.
   */
  /**
   * Monthly Group Leaderboard - calculates points strictly for the target academic month
   * Excludes bonus points (excludeFromRating: true) and limits to students of this group
   */
  /**
   * Does a point record count for the monthly rating? Spending points (shop, prize exchange) must not
   * lower a student's place; penalties from the teacher still do.
   */
  countsForRating(r) {
    if (!r || r.excludeFromRating || r.noRating) return false;
    const pts = Number(r.points) || 0;
    if (pts < 0 && /приз|покупк|магазин|обмен/i.test(String(r.category || ''))) return false;
    return true;
  }

  /** A mini-game point record (the server marks them with category «Мини-игры») */
  isGamePointRecord(r) {
    return Boolean(r && (r.category === 'Мини-игры' || r.gameKey));
  }

  /**
   * Rating points of every student in one calendar month: Map studentId → { added, deducted, count, gameCut }.
   * Mini-games count only up to GAME_RULES.BASE (100) points per student per week, even when the student's
   * own weekly limit is higher thanks to a streak: the extra points stay on the balance but do not lift the place.
   * gameCut = game points earned this month that the rating did not count.
   */
  monthlyRatingTotals(year, monthIndex) {
    const recs = this.state.pointRecords || [];
    const key = year + '-' + monthIndex + '|' + recs.length + '|' + (recs[0]?.id || '') + '|' + (recs[recs.length - 1]?.id || '');
    if (this._ratingCache && this._ratingCache.key === key) return this._ratingCache.totals;

    const cap = GAME_RULES.BASE;
    const monthOf = (d) => d.getFullYear() === year && d.getMonth() === monthIndex;
    const totals = new Map();
    const row = (id) => {
      let t = totals.get(id);
      if (!t) { t = { added: 0, deducted: 0, count: 0, gameCut: 0 }; totals.set(id, t); }
      return t;
    };
    // Game records in time order, so the first 100 points of a week are the ones that count
    const games = [];
    for (const r of recs) {
      if (!r || !r.studentId || !r.date || !this.countsForRating(r)) continue;
      const d = new Date(r.date);
      if (isNaN(d.getTime())) continue;
      const pts = Number(r.points) || 0;
      if (this.isGamePointRecord(r) && pts > 0) {
        // Weeks around the month edge matter too: look one week before and after
        const t = d.getTime();
        if (t >= new Date(year, monthIndex, 1).getTime() - 8 * 86400000 && t < new Date(year, monthIndex + 1, 1).getTime() + 8 * 86400000) games.push({ r, d, t, pts });
        continue;
      }
      if (!monthOf(d)) continue;
      const tot = row(r.studentId);
      tot.count++;
      if (pts > 0) tot.added += pts; else if (pts < 0) tot.deducted += -pts;
    }
    games.sort((x, y) => x.t - y.t);
    const used = new Map();
    for (const g of games) {
      const wk = g.r.studentId + '|' + weekKeyOfDay(schoolDay(g.d));
      const already = used.get(wk) || 0;
      const counted = Math.min(g.pts, Math.max(0, cap - already));
      used.set(wk, already + g.pts);
      if (!monthOf(g.d)) continue;
      const tot = row(g.r.studentId);
      tot.count++;
      tot.added += counted;
      tot.gameCut += g.pts - counted;
    }
    this._ratingCache = { key, totals };
    return totals;
  }

  /** Ranked rating rows for the given students in one month (shared by group, school and the «Рейтинг» page) */
  buildMonthlyLeaderboard(students, year, monthIndex) {
    let targetYear = Number(year);
    let targetMonth = Number(monthIndex);
    if (isNaN(targetYear) || isNaN(targetMonth)) {
      const now = new Date();
      targetYear = now.getFullYear();
      targetMonth = now.getMonth();
    }
    const totals = this.monthlyRatingTotals(targetYear, targetMonth);
    const groupsMap = new Map((this.state.groups || []).map(g => [g.id, g.name]));
    const empty = { added: 0, deducted: 0, count: 0, gameCut: 0 };
    const leaderboard = (students || []).map(student => {
      const t = totals.get(student.id) || empty;
      return {
        studentId: student.id,
        fullName: student.fullName,
        grade: student.grade,
        school: student.school,
        level: student.level,
        groupId: student.groupId,
        groupName: groupsMap.get(student.groupId) || 'Индивидуально',
        lifetimePoints: student.totalPoints || 0,
        addedPoints: t.added,
        deductedPoints: t.deducted,
        netMonthlyPoints: t.added - t.deducted,
        gamePointsNotCounted: t.gameCut,
        operationsCount: t.count
      };
    });
    leaderboard.sort((a, b) => {
      if (b.netMonthlyPoints !== a.netMonthlyPoints) return b.netMonthlyPoints - a.netMonthlyPoints;
      if (b.addedPoints !== a.addedPoints) return b.addedPoints - a.addedPoints;
      return String(a.fullName || '').localeCompare(String(b.fullName || ''), 'ru');
    });
    return leaderboard.map((item, idx) => ({
      ...item,
      rank: idx + 1,
      isFirstPlace: idx === 0 && item.netMonthlyPoints > 0,
      isSecondPlace: idx === 1 && item.netMonthlyPoints > 0,
      isThirdPlace: idx === 2 && item.netMonthlyPoints > 0
    }));
  }

  getGroupMonthlyLeaderboard(groupId, year, monthIndex) {
    if (!groupId) return [];
    let students = this.getStudentsByGroupId(groupId);
    if (!students || students.length === 0) {
      students = this.getStudents({ allTeachers: true }).filter(s => s.groupId === groupId);
    }
    if (!students || students.length === 0) return [];
    return this.buildMonthlyLeaderboard(students, year, monthIndex);
  }

  /** School-wide monthly rating: all students of all teachers */
  getSchoolMonthlyLeaderboard(year, monthIndex) {
    return this.buildMonthlyLeaderboard(this.getStudents({ allTeachers: true }), year, monthIndex);
  }

  /** Game key of a mini-game record; old records without gameKey are recognised by their title / comment */
  gameKeyOfRecord(r) {
    if (r.gameKey) return String(r.gameKey);
    const t = String(r.gameTitle || r.comment || '');
    const known = [
      ['Тест по словам', 'words'], ['Цвета', 'colors'], ['Животные', 'animals'], ['Числа', 'numbers'],
      ['Неправильные глаголы', 'irregular'], ['Определение времён', 'tenses'], ['Conditionals', 'conditionals'],
      ['Найди ошибку', 'mistakes'], ['Синонимы', 'synonyms'], ['Ловец предлогов', 'prepositions'],
      ['Конструктор', 'builder'], ['Фразовые глаголы', 'phrasal']
    ];
    const hit = known.find(([name]) => t.includes(name));
    return hit ? hit[1] : 'other';
  }

  /**
   * Mini-game statistics from the point records (only rounds that gave points are stored).
   * @param studentIds  Set of students to count, or null for everyone
   * @param from / to   Date range (to is exclusive), or null
   * Returns { rounds, points, players, byGame: [{ key, rounds, points, players }], byStudent: Map id → { rounds, points, games: Map key → rounds } }
   */
  getGameStats({ studentIds = null, from = null, to = null } = {}) {
    const fromT = from ? from.getTime() : -Infinity;
    const toT = to ? to.getTime() : Infinity;
    const games = new Map();
    const byStudent = new Map();
    let rounds = 0;
    let points = 0;
    for (const r of this.state.pointRecords || []) {
      if (!r || !this.isGamePointRecord(r) || !r.studentId) continue;
      if (studentIds && !studentIds.has(r.studentId)) continue;
      const t = new Date(r.date).getTime();
      if (!(t >= fromT && t < toT)) continue;
      const key = this.gameKeyOfRecord(r);
      const pts = Math.max(0, Number(r.points) || 0);
      rounds++;
      points += pts;
      let g = games.get(key);
      if (!g) { g = { key, rounds: 0, points: 0, players: new Set() }; games.set(key, g); }
      g.rounds++; g.points += pts; g.players.add(r.studentId);
      let st = byStudent.get(r.studentId);
      if (!st) { st = { rounds: 0, points: 0, games: new Map() }; byStudent.set(r.studentId, st); }
      st.rounds++; st.points += pts; st.games.set(key, (st.games.get(key) || 0) + 1);
    }
    const byGame = [...games.values()].map(g => ({ key: g.key, rounds: g.rounds, points: g.points, players: g.players.size }))
      .sort((a, b) => b.rounds - a.rounds || b.players - a.players);
    return { rounds, points, players: byStudent.size, byGame, byStudent };
  }

  /** This week's mini-game points against the student's weekly limit: { points, limit, pct, streak, freezes, bucket } */
  getStudentWeeklyGameProgress(student) {
    const g = viewLedger(this.effectiveGameLedger(student));
    const limit = g.weeklyLimit || GAME_RULES.BASE;
    const points = g.weeklyPoints || 0;
    const pct = limit > 0 ? Math.min(100, Math.round(points * 100 / limit)) : 0;
    const bucket = points >= limit ? 'full' : pct >= 50 ? 'high' : points > 0 ? 'low' : 'none';
    return { points, limit, pct, streak: g.dailyStreak || 0, freezes: g.freezes || 0, bucket };
  }

  // --- Analytics ---
  getAnalytics() {
    const totalStudents = this.state.students.filter(s => s.status === 'active').length;
    const totalTeachers = this.state.teachers.filter(t => t.status === 'active').length;
    const totalGroups = (this.state.groups || []).filter(g => g.status === 'active').length;
    const totalLessons = this.state.schedule.length;
    const completedLessons = this.state.schedule.filter(s => s.status === 'completed').length;
    const plannedLessons = this.state.schedule.filter(s => s.status === 'planned').length;

    const allPoints = this.state.students.map(s => s.totalPoints || 0);
    const avgPoints = allPoints.length ? Math.round(allPoints.reduce((a, b) => a + b, 0) / allPoints.length) : 0;

    return {
      totalStudents,
      totalTeachers,
      totalGroups,
      totalLessons,
      completedLessons,
      plannedLessons,
      avgPoints
    };
  }

  // --- Student Survey (Анкета) System (+200 баллов) ---
  saveStudentSurvey(studentId, surveyData = {}) {
    const student = this.getStudentById(studentId);
    if (!student) return { success: false, error: 'Ученик не найден' };

    const wasCompleted = Boolean(student.surveyCompleted);
    if (surveyData.fullName && surveyData.fullName.trim()) student.fullName = surveyData.fullName.trim();
    if (surveyData.birthDate) student.birthDate = surveyData.birthDate.trim();
    if (surveyData.phone) student.phone = surveyData.phone.trim();
    if (surveyData.parent1Name) student.parent1Name = surveyData.parent1Name.trim();
    if (surveyData.parent1Phone) student.parent1Phone = surveyData.parent1Phone.trim();
    if (student.parent1Name) student.parentName = student.parent1Name;
    if (student.parent1Phone) student.parentPhone = student.parent1Phone;
    if (surveyData.parent2Name !== undefined) student.parent2Name = surveyData.parent2Name?.trim() || '';
    if (surveyData.parent2Phone !== undefined) student.parent2Phone = surveyData.parent2Phone?.trim() || '';
    if (surveyData.parent1Role) student.parent1Role = surveyData.parent1Role.trim();
    if (surveyData.parent2Role) student.parent2Role = surveyData.parent2Role.trim();
    if (surveyData.school) student.school = surveyData.school.trim();
    if (surveyData.grade) student.grade = normalizeGrade(surveyData.grade);
    if (surveyData.shift) student.shift = surveyData.shift.trim();

    student.surveyCompleted = true;
    student.surveyCompletedAt = student.surveyCompletedAt || new Date().toISOString();

    let bonusAwarded = false;
    if (!wasCompleted) {
      this.awardPoints({
        studentId: student.id,
        teacherId: 'admin',
        points: 200,
        type: 'add',
        category: 'Анкета',
        comment: 'Бонус за заполнение анкеты ученика (+200 ⭐)',
        excludeFromRating: false
      });
      bonusAwarded = true;
    }

    this.saveState(true);
    return { success: true, bonusAwarded, student };
  }

  // --- Birthday Bonus System (+500 баллов) ---
  /**
   * The latest birthday of the student (day and month from the survey; the year is ignored, kids often get it wrong).
   * Returns { year, daysAgo, label } — daysAgo 0 = today — or null when the date is missing or unreadable.
   */
  birthdayOccurrence(student, now = new Date()) {
    const raw = String(student?.birthDate || '').trim();
    let m = raw.match(/^\d{4}-(\d{1,2})-(\d{1,2})/);
    let month, day;
    if (m) { month = Number(m[1]); day = Number(m[2]); }
    else if ((m = raw.match(/^(\d{1,2})[./](\d{1,2})/))) { day = Number(m[1]); month = Number(m[2]); }
    if (!month || !day || month > 12 || day > 31) return null;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let year = now.getFullYear();
    let occ = new Date(year, month - 1, day);
    if (occ > today) { year -= 1; occ = new Date(year, month - 1, day); }
    const daysAgo = Math.round((today - occ) / 86400000);
    return { year, daysAgo, date: occ, label: `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}` };
  }

  /** A birthday present already given by hand (any record about a birthday close to the date) */
  hasBirthdayRecord(student, occ) {
    const from = Date.now() - (occ.daysAgo + 3) * 86400000;
    return (this.state.pointRecords || []).some(r => r && r.studentId === student.id && Number(r.points) > 0
      && new Date(r.date || 0).getTime() >= from
      && (r.category === 'День рождения' || /рожд|birthday/i.test(`${r.category || ''} ${r.comment || ''}`)));
  }

  /**
   * Birthday present: BIRTHDAY_BONUS points once a year. The student gets it on opening the site on the birthday
   * or within BIRTHDAY_WINDOW_DAYS after it; a staff browser gives it from the next day on to those who did not come.
   */
  checkAndAwardBirthdayBonus(studentId, { byStaff = false } = {}) {
    const student = this.getStudentById(studentId);
    const occ = student ? this.birthdayOccurrence(student) : null;
    if (!occ || occ.daysAgo > BIRTHDAY_WINDOW_DAYS || occ.date < BIRTHDAY_AUTO_FROM) return { isBirthday: false, awarded: false };
    const isBirthday = occ.daysAgo === 0;
    // The cabinet may be drawn from the browser cache first: decide on the server data, it is redrawn when they come
    if (!this._serverSynced) return { isBirthday, awarded: false, student };

    if (student.lastBirthdayBonusYear === occ.year) {
      return { isBirthday, awarded: false, alreadyAwardedThisYear: true, student };
    }
    if (this.hasBirthdayRecord(student, occ)) {
      // Given by hand already: just remember it (staff sessions store the mark)
      if (byStaff) { student.lastBirthdayBonusYear = occ.year; this.saveState(); }
      return { isBirthday, awarded: false, alreadyAwardedThisYear: true, student };
    }
    if (byStaff && isBirthday) return { isBirthday, awarded: false, student }; // the day itself is the child's

    student.lastBirthdayBonusYear = occ.year;
    this.awardPoints({
      studentId: student.id,
      teacherId: 'admin',
      points: BIRTHDAY_BONUS,
      type: 'add',
      category: 'День рождения',
      comment: `🎂 Подарок от Step Up English на день рождения (${occ.label})! (без рейтинга)`,
      excludeFromRating: true
    });

    this.saveState(true);
    return { isBirthday, awarded: true, points: BIRTHDAY_BONUS, student };
  }

  /** Staff browser: presents for birthdays of the last days that the students have not collected themselves */
  awardMissedBirthdayBonuses() {
    if (this._birthdaysChecked || !this._serverSynced) return;
    this._birthdaysChecked = true;
    (this.state.students || []).forEach(s => {
      if (s && s.status !== 'archived' && s.birthDate) {
        try { this.checkAndAwardBirthdayBonus(s.id, { byStaff: true }); } catch (e) { /* ignore */ }
      }
    });
  }

  // --- Curriculum Helper: Next upcoming lesson in current month ---
  getNextUpcomingLessonForTextbook(textbookName) {
    if (!textbookName) return null;
    const currentMonth = this.getCurrentAcademicMonth();
    const mNum = currentMonth ? currentMonth.num : 2; // Default to October (Month 2)
    const monthLessons = this.getLessonsForMonth(textbookName, mNum);
    
    // First unconducted lesson in current month
    const nextLesson = monthLessons.find(l => !l.isConducted) || monthLessons[0];
    const prevConducted = monthLessons.filter(l => l.isConducted).slice(-1)[0] || this.getLatestUnlockedLessonForTextbook(textbookName);

    return {
      ...nextLesson,
      monthName: currentMonth ? currentMonth.name : 'Октябрь 2026',
      prevConductedLesson: prevConducted
    };
  }

  // =========================================================================
  // Lesson Attendance Management
  // =========================================================================

  // Attendance is stored per lesson DATE (state.attendance), not on the weekly schedule entry,
  // so every lesson keeps its own record. Key: <groupId | ind-studentId>_<YYYY-MM-DD>
  todayDateStr(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /** 'YYYY-MM-DD' from 'YYYY-MM-DD' | 'DD.MM' | Date; null if unknown */
  toIsoDate(value) {
    if (!value) return null;
    if (value instanceof Date) return this.todayDateStr(value);
    const s = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const m = s.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/);
    if (m) return `${m[3] || new Date().getFullYear()}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return null;
  }

  lessonDateFor(lesson, date) {
    return this.toIsoDate(date) || (!lesson.isRecurring && this.toIsoDate(lesson.date)) || this.todayDateStr();
  }

  attendanceKey(lesson, date) {
    const owner = lesson.groupId || (lesson.studentId ? 'ind-' + lesson.studentId : 'lesson-' + (lesson.baseId || lesson.id));
    return `${owner}_${this.lessonDateFor(lesson, date)}`;
  }

  getAttendanceRecord(lesson, date) {
    if (!lesson) return null;
    return (this.state.attendance || {})[this.attendanceKey(lesson, date)] || null;
  }

  /** Students of every group in the lesson (joined lessons have several groups) */
  getLessonStudents(lesson, date = null) {
    if (!lesson) return [];
    if (!lesson.groupId) return lesson.studentId ? [this.getStudentById(lesson.studentId)].filter(Boolean) : [];
    const day = this.lessonDateFor(lesson, date);
    return this.getLessonGroupIds(lesson, this._exceptionFor(lesson, day)).flatMap(gid => this.getStudentsByGroupId(gid));
  }

  getLessonAttendance(lessonId, date = null) {
    const lesson = this.getLessonById(lessonId);
    if (!lesson) return {};
    const day = this.lessonDateFor(lesson, date);
    const groupIds = this.getLessonGroupIds(lesson, this._exceptionFor(lesson, day));
    if (groupIds.length > 1) {
      // A joined lesson keeps one record per group, so each group's attendance stays its own
      const marks = {};
      groupIds.forEach(gid => Object.assign(marks, this.state.attendance?.[`${gid}_${day}`]?.marks || {}));
      return marks;
    }
    const rec = this.getAttendanceRecord(lesson, date);
    if (rec) return { ...rec.marks };
    // Older one-off lessons kept marks on the lesson itself
    return (!lesson.isRecurring && lesson.attendance) ? { ...lesson.attendance } : {};
  }

  saveLessonAttendance(lessonId, attendanceMap, date = null) {
    const lesson = this.getLessonById(lessonId);
    if (!lesson) return null;
    const day = this.lessonDateFor(lesson, date);
    if (!this.state.attendance) this.state.attendance = {};
    const groupIds = this.getLessonGroupIds(lesson, this._exceptionFor(lesson, day));
    if (groupIds.length > 1) {
      const byGroup = {};
      Object.entries(attendanceMap).forEach(([sid, st]) => {
        const gid = this.getStudentById(sid)?.groupId;
        const target = groupIds.includes(gid) ? gid : lesson.groupId;
        (byGroup[target] = byGroup[target] || {})[sid] = st;
      });
      Object.entries(byGroup).forEach(([gid, marks]) => this._writeAttendance({ ...lesson, groupId: gid }, day, marks));
      this.saveState(true);
      return this.getLessonAttendance(lessonId, day);
    }
    this._writeAttendance(lesson, day, attendanceMap);
    this.saveState(true);
    return this.state.attendance[this.attendanceKey(lesson, day)].marks;
  }

  _writeAttendance(lesson, day, attendanceMap) {
    const key = this.attendanceKey(lesson, day);
    const prev = this.state.attendance[key];
    this.state.attendance[key] = {
      date: day,
      groupId: lesson.groupId || null,
      studentId: lesson.groupId ? null : (lesson.studentId || null),
      lessonId: lesson.baseId || lesson.id,
      teacherId: (typeof localStorage !== 'undefined' && localStorage.getItem('crm_current_teacher_id')) || lesson.teacherId || null,
      marks: { ...(prev ? prev.marks : {}), ...attendanceMap },
      updatedAt: new Date().toISOString()
    };
  }

  /** Mark one student; status 'present' | 'absent' */
  setAttendanceMark(lessonId, studentId, status, date = null) {
    return this.saveLessonAttendance(lessonId, { [studentId]: status }, date);
  }

  /** Students of the group marked absent today (used to skip them in group point awards) */
  getAbsentStudentIdsToday(groupId) {
    const today = this.todayDateStr();
    const out = new Set();
    Object.values(this.state.attendance || {}).forEach(rec => {
      if (!rec || rec.date !== today || !rec.marks) return;
      if (groupId && rec.groupId && rec.groupId !== groupId) return;
      Object.entries(rec.marks).forEach(([sid, st]) => { if (st === 'absent') out.add(sid); });
    });
    return out;
  }

  /** Attendance of a student; { monthKey: 'YYYY-MM' } counts one month only (as the attendance journal shows it) */
  getStudentAttendanceStats(studentId, { monthKey = null } = {}) {
    const student = this.getStudentById(studentId);
    if (!student) return { total: 0, attended: 0, missed: 0, percentage: 100, history: [] };
    const history = [];
    Object.values(this.state.attendance || {}).forEach(rec => {
      const st = rec && rec.marks ? rec.marks[studentId] : undefined;
      if (!st) return;
      const lesson = rec.lessonId ? this.getLessonById(rec.lessonId) : null;
      history.push({ lessonId: rec.lessonId, date: rec.date, time: lesson ? lesson.time : '', topic: lesson ? lesson.topic : '', status: st === 'absent' ? 'absent' : 'present' });
    });
    // Older one-off (dated) lessons with marks stored on the lesson
    (this.state.schedule || []).forEach(l => {
      if (l.isRecurring || !l.attendance || !l.attendance[studentId] || !l.date) return;
      if (history.some(h => h.date === l.date && h.lessonId === l.id)) return;
      history.push({ lessonId: l.id, date: l.date, time: l.time, topic: l.topic, status: l.attendance[studentId] === 'absent' ? 'absent' : 'present' });
    });
    if (monthKey) {
      // The group's month of 8 lessons (as in the attendance journal); without a group — the calendar month
      const m = student.groupId ? this.getGroupLessonMonth(student.groupId, monthKey) : null;
      const inMonth = (d) => (m ? d >= m.rangeFrom && d <= m.until : String(d || '').startsWith(monthKey));
      for (let i = history.length - 1; i >= 0; i--) if (!inMonth(String(history[i].date || ''))) history.splice(i, 1);
    }
    history.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const attended = history.filter(h => h.status === 'present').length;
    const missed = history.length - attended;
    return {
      total: history.length,
      attended,
      missed,
      percentage: history.length ? Math.round((attended / history.length) * 100) : 100,
      history
    };
  }

  // =========================================================================
  // Monthly Payments & Warning System
  // =========================================================================

  getCurrentAcademicMonth() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const key = `${year}-${month}`;
    const list = this.getAcademicMonthsList();
    return list.find(m => m.key === key) || list[0]; // defaults to 2026-09
  }

  getPayment(studentId, monthKey) {
    if (!this.state.payments) this.state.payments = {};
    const key = `${studentId}_${monthKey}`;
    return this.state.payments[key] || {
      studentId,
      monthKey,
      status: 'unpaid',
      paidAt: null,
      amount: 25000,
      notes: ''
    };
  }

  setPaymentStatus(studentId, monthKey, status, extra = {}) {
    if (!this.state.payments) this.state.payments = {};
    const key = `${studentId}_${monthKey}`;
    const existing = this.getPayment(studentId, monthKey);
    const newStatus = status === 'paid' ? 'paid' : 'unpaid';
    this.state.payments[key] = {
      ...existing,
      studentId,
      monthKey,
      status: newStatus,
      paidAt: newStatus === 'paid' ? (existing.paidAt || new Date().toISOString()) : null,
      ...extra
    };
    this.saveState();
    return this.state.payments[key];
  }

  bulkSetPaymentStatus(studentIds, monthKey, status) {
    if (!Array.isArray(studentIds) || !monthKey) return;
    if (!this.state.payments) this.state.payments = {};
    studentIds.forEach(id => {
      this.setPaymentStatus(id, monthKey, status);
    });
  }

  isPaymentDueWarningActive(studentId, monthKey = null) {
    if (!studentId) return false;
    const targetMonth = monthKey ? (this.getAcademicMonthsList().find(m => m.key === monthKey) || this.getCurrentAcademicMonth()) : this.getCurrentAcademicMonth();
    
    // If payment is made, warning is strictly hidden
    const payment = this.getPayment(studentId, targetMonth.key);
    if (payment && payment.status === 'paid') {
      return false;
    }

    // "предупреждение включать с первого дня. убирать если оплата есть"
    const now = new Date();
    const firstDay = new Date(targetMonth.year, targetMonth.monthIndex, 1);

    // If today is on or past the 1st of the target academic month (or within current academic year)
    if (now >= firstDay || now.getFullYear() >= targetMonth.year) {
      return true;
    }

    return true;
  }

  /** Contract with the school: student.contract = { signed, at, by } (marked by a teacher or the admin) */
  setStudentContract(studentId, signed, byName = '') {
    return this.updateStudent(studentId, {
      contract: signed ? { signed: true, at: new Date().toISOString(), by: byName } : { signed: false }
    });
  }

  /**
   * What the student's cabinet warns about: an unpaid previous academic month (a debt) and the unpaid current one.
   * The previous month counts only if the student already studied then (card created before that month ended).
   */
  getStudentPaymentDue(studentId) {
    const months = this.getAcademicMonthsList();
    const current = this.getCurrentAcademicMonth();
    const idx = months.findIndex(m => m.key === current.key);
    const prev = idx > 0 ? months[idx - 1] : null;
    const student = this.getStudentById(studentId);
    const created = student?.createdAt ? new Date(student.createdAt) : null;
    const studiedInPrev = prev && (!created || isNaN(created) || created < new Date(prev.year, prev.monthIndex + 1, 1));
    const isPaid = (m) => this.getPayment(studentId, m.key).status === 'paid';
    return {
      debtMonth: prev && studiedInPrev && !isPaid(prev) ? prev : null,
      currentMonth: current,
      currentUnpaid: !isPaid(current)
    };
  }

  getMonthPaymentsSummary(monthKey, groupId = 'all') {
    let students = this.getStudents();
    if (groupId && groupId !== 'all') {
      students = students.filter(s => s.groupId === groupId);
    }
    const total = students.length;
    let paidCount = 0;
    let unpaidCount = 0;

    students.forEach(s => {
      const p = this.getPayment(s.id, monthKey);
      if (p.status === 'paid') {
        paidCount++;
      } else {
        unpaidCount++;
      }
    });

    const percent = total > 0 ? Math.round((paidCount / total) * 100) : 0;
    return {
      total,
      paidCount,
      unpaidCount,
      percent
    };
  }

  // =========================================================================
  // Mini-Games & Quizzes System (Points, 100-pt Weekly Cap, Progress & Titles)
  // =========================================================================

  getCurrentIsoWeekKey(date = new Date()) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }

  getLocalDateString(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  getStudentGameProgress(studentId) {
    const student = this.getStudentById(studentId);
    if (!student) {
      return {
        weeklyPoints: 0,
        weeklyLimit: 100,
        dailyStreak: 0,
        streakBonus: 0,
        currentWeekKey: this.getCurrentIsoWeekKey(),
        irregularStreak: 0,
        conditionalStreak: 0,
        unlockedTenseLevels: ['easy'],
        unlockedSecretTitles: [],
        irregularRecentIds: []
      };
    }

    if (!student.gameStats) {
      student.gameStats = {};
    }

    const currentWeekKey = this.getCurrentIsoWeekKey();
    if (!student.gameStats.weekly) {
      student.gameStats.weekly = { weekKey: currentWeekKey, points: 0 };
    } else if (student.gameStats.weekly.weekKey !== currentWeekKey) {
      student.gameStats.weekly = { weekKey: currentWeekKey, points: 0 };
    }

    // Weekly limit and streak are kept by the server (student.gameLedger); a just-played game is shown until the server answers
    const game = viewLedger(this.effectiveGameLedger(student));

    if (!Array.isArray(student.gameStats.unlockedTenseLevels) || student.gameStats.unlockedTenseLevels.length === 0) {
      student.gameStats.unlockedTenseLevels = ['easy'];
    }

    if (!Array.isArray(student.unlockedTitles)) {
      student.unlockedTitles = [];
    }

    if (!Array.isArray(student.gameStats.unlockedSecretTitles)) {
      student.gameStats.unlockedSecretTitles = [...student.unlockedTitles];
    }

    if (!Array.isArray(student.gameStats.irregularRecentIds)) {
      student.gameStats.irregularRecentIds = [];
    }

    return {
      weeklyPoints: game.weeklyPoints,
      weeklyLimit: game.weeklyLimit,
      dailyStreak: game.dailyStreak,
      streakBonus: game.streakBonus,
      daysToNextLevel: game.daysToNextLevel,
      todayScore: game.todayScore,
      todayCounted: game.todayCounted,
      minDailyScore: GAME_RULES.MIN_DAILY_SCORE,
      freezes: game.freezes,
      maxFreezes: game.maxFreezes,
      currentWeekKey: game.currentWeekKey,
      wordsStreak: student.gameStats.wordsStreak || 0,
      irregularStreak: student.gameStats.irregularStreak || 0,
      conditionalStreak: student.gameStats.conditionalStreak || 0,
      tensesStreak: student.gameStats.tensesStreak || 0,
      builderStreak: student.gameStats.builderStreak || 0,
      prepositionsStreak: student.gameStats.prepositionsStreak || 0,
      phrasalStreak: student.gameStats.phrasalStreak || 0,
      mistakesStreak: student.gameStats.mistakesStreak || 0,
      synonymsStreak: student.gameStats.synonymsStreak || 0,
      colorsStreak: student.gameStats.colorsStreak || 0,
      animalsStreak: student.gameStats.animalsStreak || 0,
      numbersStreak: student.gameStats.numbersStreak || 0,
      unlockedNumberLevels: Array.isArray(student.gameStats.unlockedNumberLevels) && student.gameStats.unlockedNumberLevels.length ? student.gameStats.unlockedNumberLevels : ['easy'],
      unlockedTenseLevels: student.gameStats.unlockedTenseLevels,
      unlockedSecretTitles: (student.unlockedTitles || []).filter(t => SECRET_TITLE_NAMES.includes(t)),
      irregularRecentIds: student.gameStats.irregularRecentIds,
      conditionalModesCompleted: student.gameStats.conditionalModesCompleted || []
    };
  }

  awardGamePoints(studentId, pointsEarned, gameKey, gameTitle = 'Мини-игра') {
    const student = this.getStudentById(studentId);
    if (!student) return { pointsEarned: 0, pointsAwarded: 0, weeklyTotal: 0, weeklyLimit: 100, dailyStreak: 0, streakBonus: 0, capReached: false };

    if (!student.gameStats) student.gameStats = {};

    const rawPoints = Math.max(0, Math.floor(Number(pointsEarned) || 0));
    if (rawPoints <= 0) {
      trackGameEnd(gameKey, 0, 0);
      const g = viewLedger(this.effectiveGameLedger(student));
      return { pointsEarned: 0, pointsAwarded: 0, weeklyTotal: g.weeklyPoints, weeklyLimit: g.weeklyLimit, dailyStreak: g.dailyStreak, streakBonus: g.streakBonus, capReached: g.weeklyPoints >= g.weeklyLimit };
    }

    // Colours / animals: once a week for groups past the first textbook (the server checks it too)
    const easy = easyGameCheck(student.easyGameWeeks, gameKey, this.studentTextbook(student));
    if (!easy.allowed) {
      const g = viewLedger(this.effectiveGameLedger(student));
      return { pointsEarned: rawPoints, pointsAwarded: 0, weeklyTotal: g.weeklyPoints, weeklyLimit: g.weeklyLimit, dailyStreak: g.dailyStreak, streakBonus: g.streakBonus, capReached: false, weekLocked: true };
    }
    if (easy.limited) student.easyGameWeeks = easy.weeks;

    // Same calculation the server makes; the server's answer replaces this preview
    const result = playGame(this.effectiveGameLedger(student), rawPoints);
    this._gameOverlay.set(studentId, result.ledger);
    trackGameEnd(gameKey, result.score, result.award);

    this.state.pointRecords.unshift({
      id: 'pt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      studentId,
      teacherId: 'admin',
      type: 'add',
      date: new Date().toISOString(),
      points: result.award,
      gameScore: result.score,
      gameKey,
      gameTitle,
      category: 'Мини-игры',
      comment: `🎮 ${gameTitle}: набрано ${result.score} (начислено +${result.award} ⭐ в профиль)`,
      excludeFromRating: false
    });
    if (result.award > 0) {
      student.totalPoints = Math.max(0, (student.totalPoints || 0) + result.award);
      student.lifetimePoints = (student.lifetimePoints || 0) + result.award;
    }
    this.saveState(true);

    return {
      pointsEarned: rawPoints,
      pointsAwarded: result.award,
      weeklyTotal: result.weeklyPoints,
      weeklyLimit: result.weeklyLimit,
      dailyStreak: result.dailyStreak,
      streakBonus: result.streakBonus,
      capReached: result.weeklyPoints >= result.weeklyLimit
    };
  }

  /** Textbook that sets the student's level: the group's, otherwise the student's own */
  studentTextbook(student) {
    const group = student?.groupId ? this.getGroupById(student.groupId) : null;
    return group?.textbook || student?.textbook || '';
  }

  /** Easy game (colours / animals / numbers): { limited, locked, perWeek, left } — locked = no rounds left this week */
  easyGameStatus(studentId, gameKey) {
    const student = this.getStudentById(studentId);
    if (!student) return { limited: false, locked: false };
    const check = easyGameCheck(student.easyGameWeeks, gameKey, this.studentTextbook(student));
    return { limited: check.limited, locked: !check.allowed, perWeek: check.perWeek, left: check.left };
  }

  /** Server ledger, or the local preview of games the server has not confirmed yet */
  effectiveGameLedger(student) {
    const server = migrateLedger(student.gameLedger, student.gameStats);
    const local = this._gameOverlay.get(student.id);
    if (local && local.n > (server.n || 0)) return local;
    if (local) this._gameOverlay.delete(student.id);
    return server;
  }

  unlockSecretTitle(studentId, titleName) {
    const student = this.getStudentById(studentId);
    if (!student) return false;

    if (!Array.isArray(student.unlockedTitles)) {
      student.unlockedTitles = [];
    }
    if (!student.gameStats) {
      student.gameStats = {};
    }
    if (!Array.isArray(student.gameStats.unlockedSecretTitles)) {
      student.gameStats.unlockedSecretTitles = [];
    }

    const alreadyUnlocked = student.unlockedTitles.includes(titleName);
    if (!alreadyUnlocked) {
      student.unlockedTitles.push(titleName);
      student.gameStats.unlockedSecretTitles.push(titleName);
      this.saveState();
      return true; // newly unlocked
    }
    return false;
  }

  recordGameResult(studentId, gameKey, score, total = 10, meta = {}) {
    const student = this.getStudentById(studentId);
    if (!student) return { newTitleUnlocked: null, levelUnlocked: null };

    this.getStudentGameProgress(studentId); // ensure gameStats is initialized
    let newTitleUnlocked = null;
    let levelUnlocked = null;

    if (gameKey === 'words') {
      if (score === total && total >= 10) {
        student.gameStats.wordsStreak = (student.gameStats.wordsStreak || 0) + 1;
        if (student.gameStats.wordsStreak >= 3) {
          const unlocked = this.unlockSecretTitle(studentId, 'Словарный ниндзя');
          if (unlocked) {
            newTitleUnlocked = 'Словарный ниндзя';
          }
        }
      } else {
        student.gameStats.wordsStreak = 0;
      }
    } else if (gameKey === 'irregular') {
      if (score === total && total >= 10) {
        student.gameStats.irregularStreak = (student.gameStats.irregularStreak || 0) + 1;
        if (student.gameStats.irregularStreak >= 3) {
          const unlocked = this.unlockSecretTitle(studentId, 'Укротитель глаголов');
          if (unlocked) {
            newTitleUnlocked = 'Укротитель глаголов';
          }
        }
      } else {
        student.gameStats.irregularStreak = 0;
      }

      if (Array.isArray(meta.verbIds) && meta.verbIds.length > 0) {
        student.gameStats.irregularRecentIds = meta.verbIds.slice(0, 10);
      }
    } else if (gameKey === 'conditionals') {
      if (score === total && total >= 10) {
        student.gameStats.conditionalStreak = (student.gameStats.conditionalStreak || 0) + 1;
        if (student.gameStats.conditionalStreak >= 3) {
          const unlocked = this.unlockSecretTitle(studentId, 'Мастер «если бы»');
          if (unlocked) {
            newTitleUnlocked = 'Мастер «если бы»';
          }
        }
        if (meta.mode) {
          if (!Array.isArray(student.gameStats.conditionalModesCompleted)) {
            student.gameStats.conditionalModesCompleted = [];
          }
          if (!student.gameStats.conditionalModesCompleted.includes(meta.mode)) {
            student.gameStats.conditionalModesCompleted.push(meta.mode);
          }
          if (['type1', 'type2', 'type3', 'mixed'].every(m => student.gameStats.conditionalModesCompleted.includes(m))) {
            const unlockedArch = this.unlockSecretTitle(studentId, 'Архитектор миров');
            if (unlockedArch) {
              newTitleUnlocked = newTitleUnlocked || 'Архитектор миров';
            }
          }
        }
      } else {
        student.gameStats.conditionalStreak = 0;
      }
    } else if (gameKey === 'tenses') {
      const currentLevel = meta.level || 'easy';
      const tiersOrder = ['easy', 'middle', 'hard', 'impossible', 'rampage'];
      const curIndex = tiersOrder.indexOf(currentLevel);

      // Streak tracking for 10/10 in Tenses
      if (score === total && total >= 10) {
        student.gameStats.tensesStreak = (student.gameStats.tensesStreak || 0) + 1;
        if (student.gameStats.tensesStreak >= 3) {
          const unlocked = this.unlockSecretTitle(studentId, 'Хранитель времени');
          if (unlocked) {
            newTitleUnlocked = 'Хранитель времени';
          }
        }
      } else {
        student.gameStats.tensesStreak = 0;
      }

      if (score >= 8) {
        if (curIndex !== -1 && curIndex < tiersOrder.length - 1) {
          const nextTier = tiersOrder[curIndex + 1];
          if (!student.gameStats.unlockedTenseLevels.includes(nextTier)) {
            student.gameStats.unlockedTenseLevels.push(nextTier);
            levelUnlocked = nextTier;
          }
        }
        if (currentLevel === 'rampage') {
          const unlocked = this.unlockSecretTitle(studentId, 'Повелитель Rampage');
          if (unlocked) {
            newTitleUnlocked = newTitleUnlocked || 'Повелитель Rampage';
          }
        }
      }
    } else if (gameKey === 'builder') {
      if (score === total && total >= 10) {
        student.gameStats.builderStreak = (student.gameStats.builderStreak || 0) + 1;
        if (student.gameStats.builderStreak >= 3) {
          const unlocked = this.unlockSecretTitle(studentId, 'Инженер предложений');
          if (unlocked) {
            newTitleUnlocked = 'Инженер предложений';
          }
        }
      } else {
        student.gameStats.builderStreak = 0;
      }
    } else if (gameKey === 'prepositions') {
      if (score === total && total >= 10) {
        student.gameStats.prepositionsStreak = (student.gameStats.prepositionsStreak || 0) + 1;
        if (student.gameStats.prepositionsStreak >= 3) {
          const unlocked = this.unlockSecretTitle(studentId, 'Снайпер предлогов');
          if (unlocked) {
            newTitleUnlocked = 'Снайпер предлогов';
          }
        }
      } else {
        student.gameStats.prepositionsStreak = 0;
      }
    } else if (gameKey === 'phrasal') {
      if (score === total && total >= 10) {
        student.gameStats.phrasalStreak = (student.gameStats.phrasalStreak || 0) + 1;
        if (student.gameStats.phrasalStreak >= 3) {
          const unlocked = this.unlockSecretTitle(studentId, 'Фразовый хакер');
          if (unlocked) {
            newTitleUnlocked = 'Фразовый хакер';
          }
        }
      } else {
        student.gameStats.phrasalStreak = 0;
      }
    } else if (gameKey === 'mistakes') {
      if (score === total && total >= 10) {
        student.gameStats.mistakesStreak = (student.gameStats.mistakesStreak || 0) + 1;
        if (student.gameStats.mistakesStreak >= 3) {
          const unlocked = this.unlockSecretTitle(studentId, 'Грамматический детектив');
          if (unlocked) {
            newTitleUnlocked = 'Грамматический детектив';
          }
        }
      } else {
        student.gameStats.mistakesStreak = 0;
      }
    } else if (gameKey === 'colors' || gameKey === 'animals' || gameKey === 'numbers') {
      // Games for the youngest: 3 perfect rounds in a row open a secret title
      const key = `${gameKey}Streak`;
      student.gameStats[key] = (score === total && total >= 10) ? (student.gameStats[key] || 0) + 1 : 0;
      const streakTitle = { colors: 'Художник радуги', animals: 'Смотритель зоопарка', numbers: 'Повелитель чисел' }[gameKey];
      if (student.gameStats[key] >= 3 && this.unlockSecretTitle(studentId, streakTitle)) newTitleUnlocked = streakTitle;
      if (gameKey === 'numbers') {
        // Levels open like in the tenses game: 8 of 10 opens the next one; the hard level gives its own title
        const order = ['easy', 'middle', 'hard'];
        const level = order.includes(meta.level) ? meta.level : 'easy';
        if (!Array.isArray(student.gameStats.unlockedNumberLevels)) student.gameStats.unlockedNumberLevels = ['easy'];
        if (score >= 8) {
          const next = order[order.indexOf(level) + 1];
          if (next && !student.gameStats.unlockedNumberLevels.includes(next)) {
            student.gameStats.unlockedNumberLevels.push(next);
            levelUnlocked = next;
          }
          if (level === 'hard' && this.unlockSecretTitle(studentId, 'Мастер дробей')) newTitleUnlocked = newTitleUnlocked || 'Мастер дробей';
        }
      }
    } else if (gameKey === 'synonyms') {
      if (score === total && total >= 10) {
        student.gameStats.synonymsStreak = (student.gameStats.synonymsStreak || 0) + 1;
        if (student.gameStats.synonymsStreak >= 3) {
          const unlocked = this.unlockSecretTitle(studentId, 'Молния синонимов');
          if (unlocked) {
            newTitleUnlocked = 'Молния синонимов';
          }
        }
      } else {
        student.gameStats.synonymsStreak = 0;
      }
    }

    // Meta check: Unlocking 5 secret titles awards "Легенда Step Up"
    const SECRET_NAMES = ['Словарный ниндзя', 'Укротитель глаголов', 'Мастер «если бы»', 'Архитектор миров', 'Хранитель времени', 'Повелитель Rampage', 'Инженер предложений', 'Снайпер предлогов', 'Фразовый хакер', 'Грамматический детектив', 'Молния синонимов', 'Художник радуги', 'Смотритель зоопарка', 'Повелитель чисел', 'Мастер дробей'];
    const secretCount = Array.isArray(student.unlockedTitles) ? student.unlockedTitles.filter(t => SECRET_NAMES.includes(t)).length : 0;
    if (secretCount >= 5) {
      const unlockedLegend = this.unlockSecretTitle(studentId, 'Легенда Step Up');
      if (unlockedLegend) {
        newTitleUnlocked = newTitleUnlocked || 'Легенда Step Up';
      }
    }

    this.saveState();
    let currentStreak = 0;
    if (gameKey === 'words') currentStreak = student.gameStats.wordsStreak || 0;
    else if (gameKey === 'irregular') currentStreak = student.gameStats.irregularStreak || 0;
    else if (gameKey === 'conditionals') currentStreak = student.gameStats.conditionalStreak || 0;
    else if (gameKey === 'tenses') currentStreak = student.gameStats.tensesStreak || 0;
    else if (gameKey === 'builder') currentStreak = student.gameStats.builderStreak || 0;
    else if (gameKey === 'prepositions') currentStreak = student.gameStats.prepositionsStreak || 0;
    else if (gameKey === 'phrasal') currentStreak = student.gameStats.phrasalStreak || 0;
    else if (gameKey === 'mistakes') currentStreak = student.gameStats.mistakesStreak || 0;
    else if (gameKey === 'synonyms') currentStreak = student.gameStats.synonymsStreak || 0;
    else if (gameKey === 'colors' || gameKey === 'animals' || gameKey === 'numbers') currentStreak = student.gameStats[`${gameKey}Streak`] || 0;

    return {
      newTitleUnlocked,
      levelUnlocked,
      currentStreak
    };
  }

  /**
   * Word game cycle for one lesson (the latest lesson of the student's own group that has words):
   *   1. 'new'      — the new words of that lesson (several rounds when there are more than 10),
   *   2. 'mistakes' — the words answered wrong during step 1 (skipped when there were none),
   *   3. 'check'    — the new words once more,
   *   4. 'mix'      — about half new words, the rest older words, the most often missed first.
   * A new conducted lesson starts the cycle again. Rounds are filled up to `count` with older words.
   * State lives in student.wordGame: { lessonKey, phase, pos, wrong: [word], errs: { word: misses } }.
   */
  getWordGameRound(studentId, count = 10) {
    const student = this.getStudentById(studentId);
    const keyOf = (w) => String(w.word).toLowerCase().trim();
    const shuffle = (arr) => [...arr].sort(() => Math.random() - 0.5);
    const seen = new Set();
    const group = student?.groupId ? this.getGroupById(student.groupId) : null;
    const currentTb = this.getGameTextbook(studentId);
    const words = (this.getStudentVocabularyPool(studentId).allWords || [])
      .filter(w => w && w.word && w.word.trim() && w.translation && w.translation.trim())
      // no words of a higher textbook than the student's own (utils/textbookLevel.js)
      .filter(w => isTextbookAllowed(w.textbook, currentTb))
      .filter(w => { const k = keyOf(w); if (seen.has(k)) return false; seen.add(k); return true; });

    const order = (w) => (Number(w.monthNumber) || 0) * 100 + (Number(w.lessonNumber) || 0);
    const lessonWords = words.filter(w => order(w) > 0 && (!currentTb || w.textbook === currentTb));
    const latest = lessonWords.reduce((max, w) => Math.max(max, order(w)), 0);
    const fresh = latest ? lessonWords.filter(w => order(w) === latest) : [];
    const freshKeys = new Set(fresh.map(keyOf));
    const old = words.filter(w => !freshKeys.has(keyOf(w)));
    const lessonKey = latest ? `${currentTb}|${Math.floor(latest / 100)}-${latest % 100}` : '';

    const st = this.wordGameState(student, lessonKey);
    const phase = fresh.length ? st.phase : 'mix';
    const chunk = (list) => list.slice(st.pos * count, st.pos * count + count);
    let picked;
    if (phase === 'new' || phase === 'check') picked = chunk(fresh);
    else if (phase === 'mistakes') picked = chunk(words.filter(w => st.wrong.includes(keyOf(w))));
    else picked = shuffle(fresh).slice(0, Math.ceil(count / 2));

    const missed = (w) => st.errs[keyOf(w)] || 0;
    const fill = [...shuffle(old.filter(missed)).sort((a, b) => missed(b) - missed(a)), ...shuffle(old.filter(w => !missed(w))), ...shuffle(fresh)];
    for (const w of fill) {
      if (picked.length >= count) break;
      if (!picked.some(p => keyOf(p) === keyOf(w))) picked.push(w);
    }
    if (!picked.length) picked = DEFAULT_GAME_WORDS.slice(0, count);

    const m = Math.floor(latest / 100);
    const l = latest % 100;
    return {
      words: shuffle(picked),
      phase,
      lessonKey,
      newCount: fresh.length,
      lessonLabel: latest ? `${m}.${l}` : '',
      title: {
        new: 'Новые слова урока',
        mistakes: 'Работа над ошибками',
        check: 'Проверка новых слов',
        mix: 'Повторение: новые и старые слова'
      }[phase]
    };
  }

  /** The textbook a student's word games are limited by: the group's one, else the student's own */
  getGameTextbook(studentId) {
    const student = this.getStudentById(studentId);
    const group = student?.groupId ? this.getGroupById(student.groupId) : null;
    return group?.textbook || student?.textbook || '';
  }

  /** student.wordGame for the given lesson (a different lesson starts the cycle again; misses are kept) */
  wordGameState(student, lessonKey) {
    const raw = student?.wordGame && typeof student.wordGame === 'object' ? student.wordGame : {};
    const errs = raw.errs && typeof raw.errs === 'object' ? { ...raw.errs } : {};
    if (raw.lessonKey !== lessonKey) return { lessonKey, phase: 'new', pos: 0, wrong: [], errs };
    return {
      lessonKey,
      phase: ['new', 'mistakes', 'check', 'mix'].includes(raw.phase) ? raw.phase : 'new',
      pos: Math.max(0, Number(raw.pos) || 0),
      wrong: Array.isArray(raw.wrong) ? raw.wrong.slice(0, 60) : [],
      errs
    };
  }

  /** Save a finished word round: per-word misses and the next step of the cycle */
  recordWordGameRound(studentId, round, answers, count = 10) {
    const student = this.getStudentById(studentId);
    if (!student || !round) return;
    const st = this.wordGameState(student, round.lessonKey);
    const wrongNow = [];
    answers.forEach(a => {
      const k = String(a.wordKey || a.word || '').toLowerCase().trim();
      if (!k) return;
      if (a.isCorrect && a.hadMistakes) {
        // Written right, but not on the first try: not learnt yet, keep it among the words to repeat
        st.errs[k] = (st.errs[k] || 0) + 1;
      } else if (a.isCorrect) {
        if (st.errs[k] > 1) st.errs[k] -= 1; else delete st.errs[k];
      } else {
        st.errs[k] = (st.errs[k] || 0) + 1;
        wrongNow.push(k);
      }
    });
    // Keep the student row small: only the 60 most missed words
    st.errs = Object.fromEntries(Object.entries(st.errs).sort((a, b) => b[1] - a[1]).slice(0, 60));

    if (round.newCount && round.phase === st.phase) {
      st.pos += 1;
      if (st.phase === 'new') {
        st.wrong = [...new Set([...st.wrong, ...wrongNow])].slice(0, 60);
        if (st.pos * count >= round.newCount) { st.phase = st.wrong.length ? 'mistakes' : 'check'; st.pos = 0; }
      } else if (st.phase === 'mistakes') {
        if (st.pos * count >= st.wrong.length) { st.phase = 'check'; st.pos = 0; st.wrong = []; }
      } else if (st.phase === 'check') {
        if (st.pos * count >= round.newCount) { st.phase = 'mix'; st.pos = 0; }
      } else {
        st.pos = 0;
      }
    }
    student.wordGame = st;
    this.saveState();
  }

  // --- Shop & Staff Goods Management ---
  getShopItems() {
    return this.state.shopItems || [];
  }

  getShopItemById(id) {
    return (this.state.shopItems || []).find(it => it.id === id);
  }

  addShopItem(itemData) {
    const id = 'staff-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    const newItem = {
      id,
      name: itemData.name?.trim() || 'Новый товар',
      description: itemData.description?.trim() || '',
      price: Math.max(1, Number(itemData.price) || 100),
      photoUrl: itemData.photoUrl?.trim() || 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=400&auto=format&fit=crop&q=80',
      buyUrl: String(itemData.buyUrl || '').trim(), // where to buy it: the server hides it from students (src/lib/rules.js)
      discount: staffItemDiscount(itemData),
      outOfStock: !!itemData.outOfStock,
      category: 'staff',
      createdAt: new Date().toISOString()
    };
    if (!this.state.shopItems) this.state.shopItems = [];
    this.state.shopItems.unshift(newItem);
    this.saveState(true);
    return newItem;
  }

  updateShopItem(id, itemData) {
    if (!this.state.shopItems) return null;
    const idx = this.state.shopItems.findIndex(it => it.id === id);
    if (idx !== -1) {
      this.state.shopItems[idx] = {
        ...this.state.shopItems[idx],
        ...itemData,
        price: Math.max(1, Number(itemData.price !== undefined ? itemData.price : this.state.shopItems[idx].price))
      };
      const it = this.state.shopItems[idx];
      it.discount = staffItemDiscount(it);
      it.outOfStock = !!it.outOfStock;
      this.saveState(true);
      return this.state.shopItems[idx];
    }
    return null;
  }

  deleteShopItem(id) {
    if (!this.state.shopItems) return;
    this.state.shopItems = this.state.shopItems.filter(it => it.id !== id);
    this.saveState(true);
  }

  // --- Purchase System & Order Refunding ---
  getPurchases(filter = {}) {
    let list = this.state.purchases || [];
    if (filter.studentId) {
      list = list.filter(p => p.studentId === filter.studentId);
    }
    if (filter.teacherId) {
      list = list.filter(p => p.teacherId === filter.teacherId);
    }
    if (filter.status) {
      list = list.filter(p => p.status === filter.status);
    }
    return list;
  }

  // ---------------- Titles catalog (teachers can add / edit / delete) ----------------
  getTitlesCatalog() {
    return titlesForSale(this.state.titlesCatalog);
  }

  /** Removed New Year titles: kept in the list as hidden, otherwise the built-in ones would come back */
  _hiddenTitles() {
    return (Array.isArray(this.state.titlesCatalog) ? this.state.titlesCatalog : []).filter(t => t?.hidden);
  }

  /** New Year frames and titles are sold while the admin's New Year look is on */
  isNewYearSeason() {
    return Boolean(festiveStyleOf(this.state.festive));
  }

  /** Create or update a title. Renaming also renames it for students who already bought it. */
  saveTitle({ id, text, icon, price, festive }) {
    const clean = { text: String(text || '').trim().slice(0, 60), icon: String(icon || '🏷️').trim().slice(0, 16) || '🏷️', price: Math.max(0, Math.round(Number(price) || 0)) };
    if (!clean.text) return { success: false, message: 'Введите название титула' };
    const list = this.getTitlesCatalog().map(t => ({ ...t }));
    if (list.some(t => t.text.toLowerCase() === clean.text.toLowerCase() && t.id !== id)) return { success: false, message: 'Такой титул уже есть' };
    const idx = id ? list.findIndex(t => t.id === id) : -1;
    if (idx >= 0) {
      const old = list[idx];
      list[idx] = { ...old, ...clean, festive: Boolean(festive) };
      if (old.text !== clean.text || old.icon !== clean.icon) {
        (this.state.students || []).forEach(s => {
          if (Array.isArray(s.unlockedTitles) && s.unlockedTitles.includes(old.text)) {
            s.unlockedTitles = s.unlockedTitles.map(t => (t === old.text ? clean.text : t));
          }
          if (s.studentTitle === `${old.icon} ${old.text}`) s.studentTitle = `${clean.icon} ${clean.text}`;
        });
      }
    } else {
      list.push({ id: 't-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), ...clean, festive: Boolean(festive) });
    }
    this.state.titlesCatalog = [...list, ...this._hiddenTitles()];
    this.saveState(true);
    return { success: true };
  }

  /** Remove a title from the shop (students who bought it keep it) */
  deleteTitle(id) {
    const list = this.getTitlesCatalog();
    const builtIn = NEW_YEAR_TITLES.some(t => t.id === id) ? list.filter(t => t.id === id).map(t => ({ ...t, hidden: true })) : [];
    this.state.titlesCatalog = [...list.filter(t => t.id !== id), ...this._hiddenTitles(), ...builtIn];
    this.saveState(true);
  }

  // ---------------- Streak freezes ----------------
  getStreakFreezes(studentId) {
    const st = this.getStudentById(studentId);
    return st ? viewLedger(this.effectiveGameLedger(st)).freezes : 0;
  }

  /** Teacher / admin gives a free freeze (e.g. the student was ill). id makes repeated gifts idempotent. */
  grantStreakFreeze(studentId, reason = 'Подарок преподавателя', id = null) {
    const st = this.getStudentById(studentId);
    if (!st) return { success: false, message: 'Ученик не найден' };
    if (this.getStreakFreezes(studentId) >= GAME_RULES.MAX_FREEZES) return { success: false, message: `У ученика уже ${GAME_RULES.MAX_FREEZES} заморозки — больше хранить нельзя` };
    const recId = id || ('frz-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6));
    if ((this.state.purchases || []).some(p => p.id === recId)) return { success: false, message: 'Уже выдано' };
    const group = this.getGroupById(st.groupId);
    if (!this.state.purchases) this.state.purchases = [];
    this.state.purchases.unshift({
      id: recId, studentId, studentName: st.fullName, groupId: st.groupId || null, groupName: group ? group.name : '—',
      teacherId: (typeof localStorage !== 'undefined' && localStorage.getItem('crm_current_teacher_id')) || 'admin',
      type: 'streak_freeze', itemId: 'streak_freeze', itemName: '❄️ Заморозка серии', itemIcon: '❄️', price: 0, reason,
      date: new Date().toISOString(), status: 'completed'
    });
    this.saveState(true);
    return { success: true, message: `❄️ Заморозка серии выдана: ${st.fullName}` };
  }

  /**
   * Reward for 1st place in a group's monthly rating: one streak freeze. Runs on staff devices after the month
   * ends; the record id is fixed per month and group, so several devices never give it twice.
   */
  awardMonthlyLeaders() {
    if (this._leadersAwarded || !this._serverSynced) return;
    this._leadersAwarded = true;
    const now = new Date();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const monthKey = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
    if (monthKey < '2026-10') return; // ratings started in October 2026
    const monthName = prev.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
    (this.state.groups || []).filter(g => g.status !== 'archived').forEach(g => {
      const lb = this.getGroupMonthlyLeaderboard(g.id, prev.getFullYear(), prev.getMonth());
      const top = lb[0];
      if (!top || top.netMonthlyPoints <= 0) return;
      if (lb[1] && lb[1].netMonthlyPoints === top.netMonthlyPoints) return; // shared 1st place: no automatic prize
      const id = `frz-top-${monthKey}-${g.id}`;
      if ((this.state.purchases || []).some(p => p.id === id)) return;
      this.grantStreakFreeze(top.studentId, `🏆 1 место в группе «${g.name}» за ${monthName}`, id);
    });
  }

  makePurchase(studentId, item) {
    const student = this.getStudentById(studentId);
    if (!student) {
      return { success: false, message: 'Ученик не найден в системе' };
    }

    if (item.type === 'streak_freeze') {
      if (this.getStreakFreezes(studentId) >= GAME_RULES.MAX_FREEZES) {
        return { success: false, message: `Можно хранить не больше ${GAME_RULES.MAX_FREEZES} заморозок` };
      }
      item = { ...item, price: GAME_RULES.FREEZE_PRICE, id: 'streak_freeze', name: '❄️ Заморозка серии', icon: '❄️' };
    }
    if (item.type === 'staff') {
      // School goods: the catalog's price after the discount, not the one on the button (the server checks it too)
      const shopItem = this.getShopItemById(item.id);
      if (!shopItem) return { success: false, message: 'Товар не найден' };
      if (shopItem.outOfStock) return { success: false, message: 'Этого товара сейчас нет в наличии' };
      // 1 ⭐ = 1 ₸: fullPrice is what the school pays for the item (the admin's order calculator)
      item = { ...item, price: staffItemPrice(shopItem), fullPrice: Math.max(0, Math.round(Number(shopItem.price) || 0)), discount: staffItemDiscount(shopItem) || undefined };
    }
    const price = Math.max(0, Number(item.price) || 0);
    const currentBalance = student.totalPoints || 0;

    if (currentBalance < price) {
      return {
        success: false,
        message: `Недостаточно баллов! Стоимость: ${price} ⭐, а на вашем балансе: ${currentBalance} ⭐`
      };
    }

    // Deduct spendable points (lifetimePoints is NOT decreased)
    student.totalPoints = currentBalance - price;

    // Ensure inventory structures exist
    if (!Array.isArray(student.unlockedAvatars)) student.unlockedAvatars = student.avatarUrl ? [student.avatarUrl] : [];
    if (!Array.isArray(student.unlockedFrames)) student.unlockedFrames = ['frame-none'];
    if (!Array.isArray(student.unlockedTitles)) student.unlockedTitles = student.studentTitle ? [student.studentTitle] : [];

    // Apply unlock if customization
    if (item.type === 'avatar') {
      const avatarVal = item.value || item.id;
      if (!student.unlockedAvatars.includes(avatarVal)) {
        student.unlockedAvatars.push(avatarVal);
      }
    } else if (item.type === 'frame') {
      const frameId = item.id;
      if (!student.unlockedFrames.includes(frameId)) {
        student.unlockedFrames.push(frameId);
      }
    } else if (item.type === 'title') {
      const titleText = item.text || item.name;
      if (!student.unlockedTitles.includes(titleText)) {
        student.unlockedTitles.push(titleText);
      }
    }

    const group = this.getGroupById(student.groupId);

    const purchaseRecord = {
      id: 'pur-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      studentId,
      studentName: student.fullName,
      groupId: student.groupId || null,
      groupName: group ? group.name : '—',
      teacherId: group?.teacherId || null,
      type: item.type, // 'avatar' | 'frame' | 'title' | 'staff'
      itemId: item.id || item.value || item.text,
      itemName: item.name || item.text || item.value || 'Товар',
      itemIcon: item.icon || item.photoUrl || item.value || '🛍️',
      price,
      ...(item.discount ? { discount: item.discount } : {}),
      ...(item.type === 'staff' ? { fullPrice: item.fullPrice } : {}),
      date: new Date().toISOString(),
      status: 'completed'
    };

    if (!this.state.purchases) this.state.purchases = [];
    this.state.purchases.unshift(purchaseRecord);

    this.saveState(true);

    return {
      success: true,
      purchase: purchaseRecord,
      remainingBalance: student.totalPoints,
      message: `Покупка «${purchaseRecord.itemName}» успешно оформлена за ${price} ⭐!`
    };
  }

  /**
   * School goods are not kept in stock: after a student buys one, staff order it online.
   * Mark one purchase or several (ids) as ordered by the school, or take the mark back.
   */
  setPurchaseOrdered(ids, ordered, by = 'Преподаватель') {
    const list = (Array.isArray(ids) ? ids : [ids])
      .map(id => (this.state.purchases || []).find(p => p.id === id))
      .filter(p => p && p.status !== 'cancelled' && !p.issuedAt);
    if (!list.length) return { success: false, message: 'Нечего отмечать' };
    const now = new Date().toISOString();
    list.forEach(p => {
      if (ordered) { p.orderedAt = now; p.orderedBy = by; } else { delete p.orderedAt; delete p.orderedBy; }
    });
    this.saveState(true);
    if (list.length > 1) return { success: true, message: `🛒 Отмечено заказанными: ${list.length}` };
    const p = list[0];
    return { success: true, message: ordered ? `🛒 «${p.itemName}» для ${p.studentName}: заказано` : `«${p.itemName}» снова во вкладке «Купили»` };
  }

  /** School goods: staff mark an order as handed to the student (issued) or take the mark back */
  setPurchaseIssued(purchaseId, issued, by = 'Преподаватель') {
    const purchase = (this.state.purchases || []).find(p => p.id === purchaseId);
    if (!purchase) return { success: false, message: 'Запись о покупке не найдена' };
    if (issued && purchase.status === 'cancelled') return { success: false, message: 'Покупка отменена — выдавать нечего' };
    if (issued) {
      purchase.issuedAt = new Date().toISOString();
      purchase.issuedBy = by;
    } else {
      delete purchase.issuedAt;
      delete purchase.issuedBy;
    }
    this.saveState(true);
    return { success: true, message: issued ? `🎁 «${purchase.itemName}» выдано: ${purchase.studentName}` : `«${purchase.itemName}» снова в списке «Заказали»` };
  }

  cancelPurchase(purchaseId, cancelledBy = 'Преподаватель') {
    if (!this.state.purchases) return { success: false, message: 'Покупки не найдены' };
    const purchase = this.state.purchases.find(p => p.id === purchaseId);
    if (!purchase) {
      return { success: false, message: 'Запись о покупке не найдена' };
    }
    if (purchase.status === 'cancelled') {
      return { success: false, message: 'Эта покупка уже была отменена' };
    }

    const student = this.getStudentById(purchase.studentId);
    if (student) {
      // Refund points without penalty: points are returned to spendable balance, NOT added to lifetimePoints
      student.totalPoints = (student.totalPoints || 0) + purchase.price;

      // Re-lock if customization and revert equipped item if equipped
      if (purchase.type === 'avatar') {
        const val = purchase.itemId;
        student.unlockedAvatars = (student.unlockedAvatars || []).filter(a => a !== val);
        if (student.avatarUrl === val) {
          student.avatarUrl = student.unlockedAvatars[0] || '';
        }
      } else if (purchase.type === 'frame') {
        const val = purchase.itemId;
        student.unlockedFrames = (student.unlockedFrames || []).filter(f => f !== val);
        if (student.avatarFrame === val) {
          student.avatarFrame = 'frame-none';
        }
      } else if (purchase.type === 'title') {
        // The unlocked title is stored by its text (= itemId); old records named it 'Титул «…»'
        const names = new Set([purchase.itemId, purchase.itemName, String(purchase.itemName || '').replace(/^Титул «(.+)»$/, '$1')].filter(Boolean));
        student.unlockedTitles = (student.unlockedTitles || []).filter(t => !names.has(t));
        if (names.has(student.studentTitle)) {
          student.studentTitle = '';
        }
      }
    }

    purchase.status = 'cancelled';
    purchase.cancelledAt = new Date().toISOString();
    purchase.cancelledBy = cancelledBy;

    this.saveState(true);

    return {
      success: true,
      message: `Покупка отменена. ${purchase.price} ⭐ возвращены ученику ${student ? student.fullName : ''} без штрафа!`
    };
  }
}

export const store = new Store();
