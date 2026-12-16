/**
 * «🏆 Рейтинг» for teachers and the admin.
 *  - Рейтинг: monthly rating of the school, of one teacher's students or of one group.
 *    Mini-games count at most 100 ⭐ a week per student (store.monthlyRatingTotals); the rest stays on the balance.
 *  - Игры: which mini-games are played most — in the whole school, by groups, by one student.
 *    Built from the point records, so only rounds that gave points are counted.
 */
import { store } from '../store.js';
import { GAMES } from './gamesView.js';
import { GAME_RULES } from '../shared/gameStreak.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GAME_META = new Map([...GAMES.map(g => [g.key, { icon: g.icon, name: g.name }]), ['other', { icon: '🎲', name: 'Другие' }]]);
const gameMeta = (key) => GAME_META.get(key) || { icon: '🎲', name: key };
const fmt = (n) => Number(n || 0).toLocaleString('ru-RU');

export const RatingView = {
  tab: 'rating', // 'rating' | 'games'
  monthKey: null,
  scope: null, // 'school' | 't:<teacherId>' | 'g:<groupId>'
  gamePeriod: 'month', // 'week' | 'month' | 'all'
  gameStudent: 'all',

  defaultScope() {
    // A teacher starts with their own students, the admin with the teacher picked in the header (or the school)
    const t = store.scopeTeacherId();
    return t ? 't:' + t : 'school';
  },

  teachers() {
    return (store.state.teachers || []).filter(t => t.status !== 'archived')
      .sort((a, b) => String(a.fullName).localeCompare(String(b.fullName), 'ru'));
  },

  groups() {
    return (store.getGroups({ allTeachers: true }) || []).filter(g => g.status !== 'archived')
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru'));
  },

  /** Active students of the chosen scope (all teachers: the rating compares across the school) */
  scopeStudents(scope = this.scope) {
    const all = store.getStudents({ allTeachers: true }).filter(s => s.status === 'active');
    if (scope.startsWith('t:')) { const id = scope.slice(2); return all.filter(s => store.studentOwnerId(s) === id); }
    if (scope.startsWith('g:')) { const id = scope.slice(2); return all.filter(s => s.groupId === id); }
    return all;
  },

  scopeSelectHtml(id) {
    const opt = (v, label) => `<option value="${v}" ${this.scope === v ? 'selected' : ''}>${esc(label)}</option>`;
    return `
      <select id="${id}" class="form-control">
        ${opt('school', '🏫 Вся школа')}
        <optgroup label="Преподаватели">${this.teachers().map(t => opt('t:' + t.id, '👩‍🏫 ' + t.fullName)).join('')}</optgroup>
        <optgroup label="Группы">${this.groups().map(g => opt('g:' + g.id, '👥 ' + g.name)).join('')}</optgroup>
      </select>`;
  },

  render(container) {
    const months = store.getAcademicMonthsList();
    if (!this.monthKey || !months.some(m => m.key === this.monthKey)) this.monthKey = store.getCurrentAcademicMonth().key;
    const validScopes = new Set(['school', ...this.teachers().map(t => 't:' + t.id), ...this.groups().map(g => 'g:' + g.id)]);
    if (!this.scope || !validScopes.has(this.scope)) this.scope = this.defaultScope();
    if (!validScopes.has(this.scope)) this.scope = 'school';

    container.innerHTML = `
      <div class="section-header">
        <div class="section-title-wrap">
          <h1>🏆 Рейтинг</h1>
          <p>Рейтинг учеников за месяц и статистика мини-игр</p>
        </div>
      </div>
      <div class="rt-tabs">
        <button type="button" class="rt-tab ${this.tab === 'rating' ? 'is-on' : ''}" data-tab="rating">🏆 Рейтинг</button>
        <button type="button" class="rt-tab ${this.tab === 'games' ? 'is-on' : ''}" data-tab="games">🎮 Статистика игр</button>
      </div>
      <div id="rt-body">${this.tab === 'games' ? this.gamesHtml() : this.ratingHtml(months)}</div>
    `;
    this.bind(container);
  },

  // ---------------- Rating ----------------
  ratingHtml(months) {
    const month = months.find(m => m.key === this.monthKey);
    const rows = store.buildMonthlyLeaderboard(this.scopeStudents(), month.year, month.monthIndex);
    const cut = rows.reduce((s, r) => s + (r.gamePointsNotCounted || 0), 0);
    const medal = (r) => r.isFirstPlace ? '🥇' : r.isSecondPlace ? '🥈' : r.isThirdPlace ? '🥉' : `#${r.rank}`;
    return `
      <div class="rt-filters">
        <div class="filter-item">
          <label class="form-label">Месяц:</label>
          <select id="rt-month" class="form-control">
            ${months.map(m => `<option value="${m.key}" ${m.key === this.monthKey ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
          </select>
        </div>
        <div class="filter-item">
          <label class="form-label">Кто:</label>
          ${this.scopeSelectHtml('rt-scope')}
        </div>
      </div>
      <div class="rt-note">
        🎮 Мини-игры идут в рейтинг не больше чем на <b>${GAME_RULES.BASE} ⭐ в неделю</b> — так у всех равные шансы.
        Баллы сверх этого остаются у ученика на балансе.${cut ? ` В этом списке не учтено ${fmt(cut)} ⭐ из игр.` : ''}
      </div>
      <div class="card rt-card">
        ${rows.length ? `
          <div class="rt-list">
            <div class="rt-row rt-head"><span>Место</span><span>Ученик</span><span>Начислено</span><span>Списано</span><span>Итого</span></div>
            ${rows.map(r => `
              <div class="rt-row ${r.rank <= 3 && r.netMonthlyPoints > 0 ? 'rt-top rt-top-' + r.rank : ''}">
                <span class="rt-rank">${medal(r)}</span>
                <span class="rt-name">
                  <b>${esc(r.fullName)}</b>
                  <small>${esc(r.groupName)}${r.gamePointsNotCounted ? ` · <span class="rt-cut" title="Баллы за мини-игры сверх ${GAME_RULES.BASE} в неделю: остаются на балансе, но не в рейтинге">🎮 ${fmt(r.gamePointsNotCounted)} ⭐ сверх лимита</span>` : ''}</small>
                </span>
                <span class="rt-add">+${fmt(r.addedPoints)}</span>
                <span class="rt-ded ${r.deductedPoints ? '' : 'is-zero'}">${r.deductedPoints ? '−' + fmt(r.deductedPoints) : '0'}</span>
                <span class="rt-total">${fmt(r.netMonthlyPoints)} ⭐</span>
              </div>`).join('')}
          </div>` : `<div class="empty-state"><div class="empty-state-icon">🔍</div><div class="empty-state-title">Нет учеников</div></div>`}
      </div>`;
  },

  // ---------------- Games ----------------
  periodRange() {
    const now = new Date();
    if (this.gamePeriod === 'week') {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
      return { from: d, to: null, label: 'на этой неделе' };
    }
    if (this.gamePeriod === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: null, label: 'в этом месяце' };
    return { from: null, to: null, label: 'за всё время' };
  },

  gameBarsHtml(byGame) {
    if (!byGame.length) return `<div class="text-muted rt-empty">Пока ни одного раунда с баллами ${this.periodRange().label}.</div>`;
    const max = byGame[0].rounds || 1;
    return `<div class="gs-bars">${byGame.map((g, i) => {
      const m = gameMeta(g.key);
      return `
        <div class="gs-bar-row">
          <span class="gs-bar-place">${i + 1}</span>
          <span class="gs-bar-name">${m.icon} ${esc(m.name)}</span>
          <span class="gs-bar-track"><span class="gs-bar-fill" style="width:${Math.max(3, Math.round(g.rounds * 100 / max))}%"></span></span>
          <span class="gs-bar-val"><b>${fmt(g.rounds)}</b> раунд. · ${fmt(g.players)} уч.</span>
        </div>`;
    }).join('')}</div>`;
  },

  favGame(gamesMap) {
    let best = null;
    gamesMap.forEach((n, key) => { if (!best || n > best.n) best = { key, n }; });
    return best ? gameMeta(best.key) : null;
  },

  gamesHtml() {
    const students = this.scopeStudents();
    if (this.gameStudent !== 'all' && !students.some(s => s.id === this.gameStudent)) this.gameStudent = 'all';
    const { from, to, label } = this.periodRange();
    const ids = new Set(this.gameStudent === 'all' ? students.map(s => s.id) : [this.gameStudent]);
    const stats = store.getGameStats({ studentIds: ids, from, to });
    const top = stats.byGame[0] ? gameMeta(stats.byGame[0].key) : null;
    const chip = (v, text) => `<button type="button" class="rt-chip ${this.gamePeriod === v ? 'is-on' : ''}" data-period="${v}">${text}</button>`;
    const one = this.gameStudent !== 'all' ? store.getStudentById(this.gameStudent) : null;

    // Groups (school / teacher) or students (one group) under the bars
    let breakdown = '';
    if (!one && this.scope.startsWith('g:')) {
      const rowsSt = students.map(s => ({ s, st: stats.byStudent.get(s.id) })).sort((a, b) => (b.st?.rounds || 0) - (a.st?.rounds || 0));
      breakdown = `
        <div class="card rt-card">
          <h3 class="card-title">👤 По ученикам</h3>
          <div class="gs-table">
            <div class="gs-trow gs-thead"><span>Ученик</span><span>Раундов</span><span>Любимая игра</span></div>
            ${rowsSt.map(({ s, st }) => {
              const fav = st ? this.favGame(st.games) : null;
              return `<button type="button" class="gs-trow gs-pick" data-student="${s.id}">
                <span>${esc(s.fullName)}</span><span>${fmt(st?.rounds || 0)}</span><span>${fav ? fav.icon + ' ' + esc(fav.name) : '—'}</span>
              </button>`;
            }).join('')}
          </div>
        </div>`;
    } else if (!one) {
      const byGroup = new Map();
      students.forEach(s => {
        const key = s.groupId || '';
        if (!byGroup.has(key)) byGroup.set(key, { students: 0, players: 0, rounds: 0, games: new Map() });
        const g = byGroup.get(key);
        g.students++;
        const st = stats.byStudent.get(s.id);
        if (st) { g.players++; g.rounds += st.rounds; st.games.forEach((n, k) => g.games.set(k, (g.games.get(k) || 0) + n)); }
      });
      const rowsG = [...byGroup.entries()].map(([gid, g]) => ({ gid, name: gid ? (store.getGroupById(gid)?.name || '—') : 'Индивидуально', ...g }))
        .sort((a, b) => b.rounds - a.rounds);
      breakdown = `
        <div class="card rt-card">
          <h3 class="card-title">👥 По группам</h3>
          <div class="gs-table">
            <div class="gs-trow gs-thead"><span>Группа</span><span>Играли</span><span>Раундов</span><span>Любимая игра</span></div>
            ${rowsG.map(g => {
              const fav = this.favGame(g.games);
              return `<button type="button" class="gs-trow gs-pick" ${g.gid ? `data-group="${g.gid}"` : 'disabled'}>
                <span>${esc(g.name)}</span><span>${g.players} из ${g.students}</span><span>${fmt(g.rounds)}</span><span>${fav ? fav.icon + ' ' + esc(fav.name) : '—'}</span>
              </button>`;
            }).join('')}
          </div>
        </div>`;
    }

    return `
      <div class="rt-filters">
        <div class="filter-item">
          <label class="form-label">Кто:</label>
          ${this.scopeSelectHtml('gs-scope')}
        </div>
        <div class="filter-item">
          <label class="form-label">Ученик:</label>
          <select id="gs-student" class="form-control">
            <option value="all">Все ученики (${students.length})</option>
            ${students.slice().sort((a, b) => String(a.fullName).localeCompare(String(b.fullName), 'ru'))
              .map(s => `<option value="${s.id}" ${this.gameStudent === s.id ? 'selected' : ''}>${esc(s.fullName)}</option>`).join('')}
          </select>
        </div>
        <div class="rt-chips">${chip('week', 'Неделя')}${chip('month', 'Месяц')}${chip('all', 'Всё время')}</div>
      </div>
      <div class="gs-tiles">
        <div class="gs-tile"><span class="gs-tile-val">${fmt(stats.rounds)}</span><span class="gs-tile-label">раундов ${label}</span></div>
        <div class="gs-tile"><span class="gs-tile-val">${one ? esc(one.fullName.split(' ')[0]) : `${stats.players} из ${students.length}`}</span><span class="gs-tile-label">${one ? 'ученик' : 'учеников играли'}</span></div>
        <div class="gs-tile"><span class="gs-tile-val">${fmt(stats.points)} ⭐</span><span class="gs-tile-label">начислено за игры</span></div>
        <div class="gs-tile gs-tile-fav"><span class="gs-tile-val">${top ? top.icon + ' ' + esc(top.name) : '—'}</span><span class="gs-tile-label">${one ? 'любимая игра' : 'самая популярная'}</span></div>
      </div>
      <div class="card rt-card">
        <h3 class="card-title">${one ? `🎮 Игры ученика: ${esc(one.fullName)}` : '🎮 Популярность игр'}</h3>
        ${this.gameBarsHtml(stats.byGame)}
        <div class="rt-foot">Считаются раунды, за которые начислены баллы. Раунды после недельного лимита в базу не попадают.</div>
      </div>
      ${breakdown}`;
  },

  bind(container) {
    const rerender = () => this.render(container);
    container.querySelectorAll('.rt-tab').forEach(b => b.addEventListener('click', () => { this.tab = b.dataset.tab; rerender(); }));
    container.querySelector('#rt-month')?.addEventListener('change', (e) => { this.monthKey = e.target.value; rerender(); });
    container.querySelectorAll('#rt-scope, #gs-scope').forEach(sel => sel.addEventListener('change', (e) => { this.scope = e.target.value; this.gameStudent = 'all'; rerender(); }));
    container.querySelector('#gs-student')?.addEventListener('change', (e) => { this.gameStudent = e.target.value; rerender(); });
    container.querySelectorAll('.rt-chip').forEach(b => b.addEventListener('click', () => { this.gamePeriod = b.dataset.period; rerender(); }));
    container.querySelectorAll('.gs-pick[data-student]').forEach(b => b.addEventListener('click', () => { this.gameStudent = b.dataset.student; rerender(); }));
    container.querySelectorAll('.gs-pick[data-group]').forEach(b => b.addEventListener('click', () => { this.scope = 'g:' + b.dataset.group; this.gameStudent = 'all'; rerender(); }));
  }
};
