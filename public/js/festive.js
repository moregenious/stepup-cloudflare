/**
 * New Year look: <html data-festive="night|classic|ginger"> turns on css/festive.css; this module adds what CSS
 * cannot do alone — the drawings in the colours of the style, falling snow, the garland and the strip over each section.
 * The admin switches it for everyone on the dashboard (store.setFestive); other devices get it with the next poll.
 * index.html sets data-festive from the last known value before the first paint.
 */
import { store } from './store.js';
import { auth } from './auth.js';
import { getServerConfig } from './api.js';
import { toast } from './components/toast.js';
import { FESTIVE_STYLES, festiveStyleOf } from './shared/festiveStyles.js';

const CACHE_KEY = 'stepup_festive';
const SNOW_KEY = 'stepup_snow'; // 'off' = no falling snow on this device

const root = document.documentElement;
let configStyle = null; // from /api/config: used while nobody is logged in
let preview = ''; // the admin looks at a style before switching it on for everyone (this tab only)

// ---------------- Drawings ----------------
const COLORS = {
  night: { wire: '#475569', bulbs: ['#60a5fa', '#fbbf24', '#e879f9', '#67e8f9'], tree: '#1e4d8c', tree2: '#163a6b', house: '#33548a', window: '#fde68a' },
  classic: { wire: '#3f3f2e', bulbs: ['#ef4444', '#facc15', '#22c55e', '#fb923c'], tree: '#1b7a45', tree2: '#125a32', house: '#8f2431', window: '#fde68a' },
  ginger: { wire: '#5b3a26', bulbs: ['#f472b6', '#fde047', '#86efac', '#fb7185'], tree: '#7a9a4c', tree2: '#5f7d38', house: '#a8592b', window: '#fff1c9' }
};
const url = (w, h, body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`)}")`;

/** Snow lying on an edge: a wavy top and soft drips below */
const snowCap = (fill, edge) => url(180, 18, `<path d="M0 6C14 1 26 1 40 4S64 7 82 3 112 1 130 4 164 8 180 6V10C174 10 173 15 167 15S160 11 153 11 145 13 139 13 131 9 124 9 116 17 109 17 102 11 94 11 86 13 80 13 72 9 65 9 57 16 50 16 43 11 36 11 28 14 22 14 14 9 8 9 3 10 0 10Z" fill="${fill}" stroke="${edge}" stroke-width=".8"/>`);

/** Half of the bulbs of a string of lights; two halves blink in turn */
function garland(c, odd) {
  const wire = odd ? '' : `<path d="M0 3Q44 17 88 3T176 3" fill="none" stroke="${c.wire}" stroke-width="1.6"/>`;
  const spots = [[14, 7], [44, 10], [74, 7], [102, 0], [132, -4], [162, 0]]; // on the wire: one wave down, one up
  const bulbs = spots.map(([x, y], i) => ({ x, y, color: c.bulbs[i % c.bulbs.length], i })).filter(b => (b.i % 2 === 1) === odd)
    .map(b => { const y = b.i < 3 ? b.y : b.y + 2; return `<rect x="${b.x - 2}" y="${y}" width="4" height="4" rx="1" fill="${c.wire}"/><circle cx="${b.x}" cy="${y + 9}" r="9" fill="${b.color}" opacity=".22"/><ellipse cx="${b.x}" cy="${y + 9}" rx="4" ry="5.6" fill="${b.color}"/><ellipse cx="${b.x - 1.3}" cy="${y + 7}" rx="1" ry="1.8" fill="#fff" opacity=".75"/>`; }).join('');
  return url(176, 30, wire + bulbs);
}

const fir = (x, base, h, fill) => {
  const w = h * 0.3;
  const tier = (top, bottom, half) => `<path d="M${x} ${base - h * top}L${x + half} ${base - h * bottom}H${x - half}Z" fill="${fill}"/><path d="M${x} ${base - h * top}L${x + half * 0.42} ${base - h * (top - (top - bottom) * 0.42)}Q${x} ${base - h * (top - (top - bottom) * 0.3)} ${x - half * 0.42} ${base - h * (top - (top - bottom) * 0.42)}Z" fill="#fff" opacity=".9"/>`;
  return `<rect x="${x - 2}" y="${base - h * 0.1}" width="4" height="${h * 0.12}" fill="#6b4226"/>${tier(0.5, 0.08, w)}${tier(0.76, 0.34, w * 0.8)}${tier(1, 0.6, w * 0.58)}`;
};
const house = (x, base, c) => `<rect x="${x}" y="${base - 24}" width="34" height="24" fill="${c.house}"/><path d="M${x - 5} ${base - 23}L${x + 17} ${base - 42}L${x + 39} ${base - 23}Z" fill="#fff"/><rect x="${x + 25}" y="${base - 42}" width="5" height="10" fill="${c.house}"/><rect x="${x + 24}" y="${base - 44}" width="7" height="3" rx="1.5" fill="#fff"/><rect x="${x + 5}" y="${base - 18}" width="9" height="9" rx="1" fill="${c.window}"/><rect x="${x + 20}" y="${base - 18}" width="9" height="9" rx="1" fill="${c.window}"/>`;

const HILL = '<path d="M0 64C60 56 120 72 190 66S320 58 390 66 480 70 520 64V80H0Z" fill="#fff"/>';
/** Firs and houses on a snowy hill, repeats sideways */
const village = (c) => url(520, 80, `${fir(40, 66, 46, c.tree2)}${fir(66, 70, 34, c.tree)}${house(112, 68, c)}${fir(176, 68, 56, c.tree)}${fir(204, 70, 38, c.tree2)}${fir(300, 66, 42, c.tree)}${house(330, 66, c)}${fir(398, 68, 52, c.tree2)}${fir(428, 70, 36, c.tree)}${fir(488, 68, 48, c.tree)}${HILL}`);

const flakeShape = (x, y, r, color, o) => {
  const arm = `<path d="M0 0V${-r}M0 ${-r * 0.6}L${r * 0.28} ${-r * 0.85}M0 ${-r * 0.6}L${-r * 0.28} ${-r * 0.85}"/>`;
  return `<g transform="translate(${x} ${y})" stroke="${color}" stroke-width="1.5" stroke-linecap="round" opacity="${o}">${[0, 60, 120, 180, 240, 300].map(a => `<g transform="rotate(${a})">${arm}</g>`).join('')}</g>`;
};
const flakes = (o) => url(240, 160, flakeShape(38, 36, 15, '#fff', o) + flakeShape(128, 112, 20, '#fff', o * 0.75) + flakeShape(204, 44, 11, '#fff', o * 0.9) + flakeShape(64, 128, 8, '#fff', o * 0.75));

const SANTA_HAT = url(40, 34, '<path d="M5 25C7 10 17 2 28 5 34 7 36 13 35 18 31 12 28 13 30 25Z" fill="#dc2626"/><path d="M28 5C34 7 36 13 35 18 31 12 28 13 27 11Z" fill="#b91c1c"/><rect x="2" y="23" width="31" height="8" rx="4" fill="#fff"/><circle cx="35" cy="20" r="4.5" fill="#fff"/>');

function setDrawings(style) {
  const c = COLORS[style];
  const set = (name, v) => root.style.setProperty(name, v);
  set('--fx-snow-cap', snowCap('#ffffff', '#b6d2ea'));
  set('--fx-garland-a', garland(c, false));
  set('--fx-garland-b', garland(c, true));
  set('--fx-village', village(c));
  set('--fx-hill', url(520, 80, HILL));
  set('--fx-flakes-light', flakes(0.55));
  set('--fx-flakes-soft', flakes(0.16)); // behind text
  set('--fx-hat', SANTA_HAT);
}

// ---------------- Strip over each section ----------------
const SECTIONS = {
  '#dashboard': ['🎄', 'Новогодний штаб школы'],
  '#teacher-cabinet': ['🎅', 'Мастерская Деда Мороза'],
  '#student-cabinet': ['⛄', 'Твой зимний кабинет'],
  '#groups': ['🦌', 'Оленьи упряжки в сборе'],
  '#lesson-plans': ['📜', 'Зимний план уроков'],
  '#students': ['🧝', 'Помощники Деда Мороза'],
  '#teachers': ['🎅', 'Главные волшебники'],
  '#schedule': ['🕰️', 'Расписание до боя курантов'],
  '#vocabulary': ['❄️', 'Слова, как снежинки'],
  '#irregular-verbs': ['🧊', 'Глаголы, крепкие как лёд'],
  '#survey': ['💌', 'Письма Деду Морозу'],
  '#scoring': ['🌟', 'Звёзды с ёлки'],
  '#rating': ['🏆', 'Гонка на санях'],
  '#payments': ['🔔', 'Зимняя оплата'],
  '#contracts': ['✍️', 'Договоры под ёлкой'],
  '#attendance': ['🧤', 'Кто пришёл с мороза'],
  '#school-year': ['🗓️', 'Год и зимние каникулы'],
  '#games': ['🛷', 'Зимние забавы'],
  '#shop': ['🎁', 'Новогодняя ярмарка'],
  '#homework': ['☕', 'Домашка с какао']
};

const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many);

/** «До Нового года 16 дней» in November and December, a greeting in January, nothing the rest of the year */
export function countdownText(now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  if (m === 0) return `С Новым ${y} годом!`;
  if (m < 10) return '';
  const days = Math.round((new Date(y + 1, 0, 1) - new Date(y, m, now.getDate())) / 86400000);
  return days === 1 ? 'Новый год уже завтра!' : `До Нового года ${days} ${plural(days, 'день', 'дня', 'дней')}`;
}

/** A running mini-game: no snow, lights or strip, nothing should distract from the round */
const gameRunning = () => window.location.hash === '#games' && Boolean(document.querySelector('#main-view-container .game-play-card'));

const snowOff = () => { try { return localStorage.getItem(SNOW_KEY) === 'off'; } catch (e) { return false; } };
const calmDevice = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

function drawStrip() {
  const header = document.querySelector('.top-header');
  let light = document.getElementById('festive-garland');
  let strip = document.getElementById('festive-strip');
  if (!currentStyle()) { light?.remove(); strip?.remove(); return; }
  if (!light) {
    light = document.createElement('div');
    light.id = 'festive-garland';
    light.setAttribute('aria-hidden', 'true');
    header.after(light);
  }
  light.classList.toggle('is-top', !auth.isAuthenticated()); // the login page has no header
  if (!strip) {
    strip = document.createElement('div');
    strip.id = 'festive-strip';
    strip.innerHTML = `
      <span class="festive-strip-icon" aria-hidden="true"></span>
      <span class="festive-strip-text"><b></b><small></small></span>
      <button type="button" class="festive-snow-btn"></button>`;
    light.after(strip);
    strip.querySelector('button').addEventListener('click', () => {
      try { localStorage.setItem(SNOW_KEY, snowOff() ? 'on' : 'off'); } catch (e) { /* ignore */ }
      drawStrip();
      snow.update();
    });
  }
  const [icon, title] = SECTIONS[window.location.hash] || ['🎄', 'Зима в Step Up English'];
  const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };
  put(strip.querySelector('.festive-strip-icon'), icon);
  put(strip.querySelector('b'), title);
  put(strip.querySelector('small'), countdownText());
  const btn = strip.querySelector('button');
  put(btn, snowOff() ? '❄️ Включить снег' : '❄️ Убрать снег');
  btn.title = 'Только на этом устройстве';
  btn.hidden = calmDevice();
  light.hidden = gameRunning();
  strip.hidden = !auth.isAuthenticated() || gameRunning();
}

// ---------------- Falling snow ----------------
const snow = {
  canvas: null, ctx: null, flakes: [], raf: 0, last: 0, w: 0, h: 0,

  wanted() { return Boolean(currentStyle()) && !snowOff() && !calmDevice() && !document.hidden && !gameRunning(); },

  update() {
    if (!this.wanted()) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      if (this.canvas) this.canvas.hidden = true;
      return;
    }
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.id = 'festive-snow';
      this.canvas.setAttribute('aria-hidden', 'true');
      document.body.appendChild(this.canvas);
      this.ctx = this.canvas.getContext('2d');
    }
    this.canvas.hidden = false;
    this.resize();
    if (!this.raf) { this.last = 0; this.raf = requestAnimationFrame((t) => this.frame(t)); }
  },

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w === this.w && h === this.h && this.flakes.length) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.w = w; this.h = h;
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(h * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = Math.round(Math.min(90, Math.max(28, w * h / 13000)));
    while (this.flakes.length < count) this.flakes.push(this.make(Math.random() * h));
    this.flakes.length = count;
  },

  make(y = -12) {
    const depth = Math.random(); // near flakes are bigger and faster
    return { x: Math.random() * this.w, y, r: 1.2 + depth * 2.6, v: 16 + depth * 34, sway: 8 + Math.random() * 18, p: Math.random() * 6.28, star: depth > 0.78, a: 0.4 + depth * 0.45 };
  },

  frame(t) {
    this.raf = requestAnimationFrame((n) => this.frame(n));
    if (t - this.last < 30) return; // ~30 frames a second is enough and saves the battery
    const dt = Math.min(0.1, this.last ? (t - this.last) / 1000 : 0.03);
    this.last = t;
    const { ctx } = this;
    const dark = root.getAttribute('data-theme') === 'dark';
    const color = dark ? '#ffffff' : '#8fb8dc'; // white is lost on light pages
    ctx.clearRect(0, 0, this.w, this.h);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.1;
    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i];
      f.y += f.v * dt;
      f.p += dt;
      if (f.y > this.h + 12) { this.flakes[i] = this.make(); continue; }
      const x = f.x + Math.sin(f.p) * f.sway;
      ctx.globalAlpha = dark ? f.a * 0.75 : f.a;
      ctx.beginPath();
      if (f.star) {
        for (let k = 0; k < 3; k++) {
          const a = f.p * 0.4 + k * 1.047;
          const dx = Math.cos(a) * f.r * 1.8;
          const dy = Math.sin(a) * f.r * 1.8;
          ctx.moveTo(x - dx, f.y - dy);
          ctx.lineTo(x + dx, f.y + dy);
        }
        ctx.stroke();
      } else {
        ctx.arc(x, f.y, f.r, 0, 6.283);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
};

// ---------------- Switching ----------------
export function currentStyle() { return root.getAttribute('data-festive') || ''; }

/** Read the setting again and apply it (called on every store change; cheap when nothing changed) */
export function syncFestive() {
  let style = currentStyle();
  if (auth.isAuthenticated() && store.isReady()) style = festiveStyleOf(store.state.festive);
  else if (configStyle !== null) style = configStyle;
  try {
    if ((localStorage.getItem(CACHE_KEY) || '') !== style) {
      if (style) localStorage.setItem(CACHE_KEY, style); else localStorage.removeItem(CACHE_KEY);
    }
  } catch (e) { /* ignore */ }
  if (preview && auth.isAdmin()) style = preview;
  apply(style);
}

let drawn = null;
function apply(style) {
  if (!FESTIVE_STYLES.some(s => s.id === style)) style = '';
  if (style !== currentStyle()) {
    if (style) root.setAttribute('data-festive', style); else root.removeAttribute('data-festive');
  }
  if (drawn === style) return;
  drawn = style;
  if (style) setDrawings(style);
  refresh();
}

function refresh() { drawStrip(); snow.update(); }

export function initFestive() {
  apply(currentStyle());
  getServerConfig().then(cfg => { configStyle = typeof cfg?.festive === 'string' ? cfg.festive : ''; syncFestive(); }).catch(() => {});
  window.addEventListener('hashchange', () => { if (currentStyle()) setTimeout(refresh, 0); });
  window.addEventListener('resize', () => { if (currentStyle()) snow.update(); });
  document.addEventListener('visibilitychange', () => snow.update());
  auth.subscribe(() => { if (!auth.isAdmin()) preview = ''; syncFestive(); refresh(); });
  // A mini-game starts and ends without a change of address
  const main = document.getElementById('main-view-container');
  let playing = false;
  if (main) new MutationObserver(() => {
    const now = gameRunning();
    if (now !== playing) { playing = now; if (currentStyle()) refresh(); }
  }).observe(main, { childList: true, subtree: true });
}

// ---------------- The admin's switch (dashboard) ----------------
export function festiveCardHtml() {
  const saved = store.state.festive || {};
  const on = Boolean(festiveStyleOf(saved));
  const chosen = preview || festiveStyleOf({ ...saved, on: true });
  return `
    <div class="card festive-admin" id="festive-admin">
      <div class="festive-admin-head">
        <div>
          <h3 class="card-title">🎄 Новогоднее оформление</h3>
          <p class="card-subtitle">${on ? 'Включено: его видят все ученики и преподаватели' : preview ? 'Предпросмотр: сейчас оформление видите только вы' : 'Выключено. Нажмите на стиль, чтобы посмотреть его только у себя'}</p>
        </div>
        <label class="festive-switch">
          <input type="checkbox" role="switch" id="festive-toggle" ${on ? 'checked' : ''}>
          <span class="festive-switch-track" aria-hidden="true"></span>
          <span>${on ? 'Включено для всех' : 'Включить для всех'}</span>
        </label>
      </div>
      <div class="festive-styles" role="group" aria-label="Стиль оформления">
        ${FESTIVE_STYLES.map(s => `
          <button type="button" class="festive-style ${(on || preview) && chosen === s.id ? 'is-on' : ''}" data-style="${s.id}" aria-pressed="${(on || preview) && chosen === s.id}">
            <span class="festive-swatch" aria-hidden="true">${s.swatch.map(c => `<i style="background-color:${c}"></i>`).join('')}</span>
            <span><b>${s.name}</b><small>${s.desc}</small></span>
          </button>`).join('')}
      </div>
      ${preview && !on ? '<button type="button" class="btn btn-ghost btn-sm" id="festive-preview-off">Закончить предпросмотр</button>' : ''}
    </div>`;
}

export function bindFestiveCard(container, rerender) {
  const card = container.querySelector('#festive-admin');
  if (!card) return;
  const isOn = () => Boolean(festiveStyleOf(store.state.festive));
  const save = (on, style) => {
    const res = store.setFestive({ on, style });
    if (!res.success) { toast.error(res.message); return; }
    preview = '';
    syncFestive();
    toast.success(res.message);
    rerender();
  };
  card.querySelector('#festive-toggle').addEventListener('change', (e) => {
    save(e.target.checked, preview || store.state.festive?.style);
  });
  card.querySelectorAll('.festive-style').forEach(btn => btn.addEventListener('click', () => {
    if (isOn()) { save(true, btn.dataset.style); return; }
    preview = btn.dataset.style;
    syncFestive();
    rerender();
  }));
  card.querySelector('#festive-preview-off')?.addEventListener('click', () => { preview = ''; syncFestive(); rerender(); });
}
