/**
 * "Баллы по дням" in the student card (staff): a bar per day — green up for points earned, red down for points taken.
 * Left axis — points, bottom — days. Periods: a week and a month by day, 3 months by week (13 bars stay readable).
 */
const PERIODS = {
  week: { label: 'Неделя', days: 7, step: 1 },
  month: { label: 'Месяц', days: 30, step: 1 },
  quarter: { label: '3 месяца', days: 91, step: 7 }
};

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const short = (d) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`;

/** Buckets for the period ending today: [{ start: Date, label, plus, minus }] */
export function buildPointBuckets(records, period = 'month', today = new Date()) {
  const cfg = PERIODS[period] || PERIODS.month;
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const first = new Date(end); first.setDate(end.getDate() - cfg.days + 1);
  const buckets = [];
  for (let d = new Date(first); d <= end; d.setDate(d.getDate() + cfg.step)) {
    buckets.push({ start: new Date(d), label: short(d), plus: 0, minus: 0 });
  }
  const index = new Map();
  buckets.forEach((b, i) => {
    for (let k = 0; k < cfg.step; k++) { const d = new Date(b.start); d.setDate(d.getDate() + k); index.set(dayKey(d), i); }
  });
  (records || []).forEach(r => {
    const t = new Date(r.date);
    if (isNaN(t)) return;
    const i = index.get(dayKey(t));
    if (i === undefined) return;
    const p = Number(r.points) || 0;
    if (p >= 0) buckets[i].plus += p; else buckets[i].minus += -p;
  });
  return buckets;
}

/** A round step for the left axis: 10, 20, 50, 100, 200, 500… */
function niceStep(max) {
  const raw = max / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  return [1, 2, 5, 10].map(m => m * pow).find(s => s >= raw) || pow * 10;
}

export function renderPointsChart(records, period = 'month', today = new Date()) {
  const cfg = PERIODS[period] || PERIODS.month;
  const buckets = buildPointBuckets(records, period, today);
  const totalPlus = buckets.reduce((s, b) => s + b.plus, 0);
  const totalMinus = buckets.reduce((s, b) => s + b.minus, 0);
  const best = buckets.reduce((b, x) => (x.plus > (b?.plus || 0) ? x : b), null);

  const W = 340, H = 200, L = 36, R = 6, T = 10, B = 24;
  const maxUp = Math.max(10, ...buckets.map(b => b.plus));
  const maxDown = Math.max(0, ...buckets.map(b => b.minus));
  const step = niceStep(Math.max(maxUp, maxDown));
  const top = Math.ceil(maxUp / step) * step;
  const bottom = maxDown ? -Math.ceil(maxDown / step) * step : 0;
  const y = (v) => T + (H - T - B) * (top - v) / (top - bottom);
  const slot = (W - L - R) / buckets.length;
  const bw = Math.max(2, Math.min(22, slot * 0.7));
  const x = (i) => L + slot * (i + 0.5);

  let svg = '';
  for (let v = bottom; v <= top; v += step) {
    svg += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="pc-grid"/>`
      + `<text x="${L - 4}" y="${y(v) + 3}" text-anchor="end" class="pc-axis">${v}</text>`;
  }
  // day labels: every bar for a week, about 6 for longer periods
  const every = buckets.length <= 8 ? 1 : Math.ceil(buckets.length / 6);
  buckets.forEach((b, i) => {
    const title = `${period === 'quarter' ? 'Неделя с ' : ''}${b.label}: +${b.plus}${b.minus ? ` / −${b.minus}` : ''}`;
    if (b.plus) svg += `<rect x="${x(i) - bw / 2}" y="${y(b.plus)}" width="${bw}" height="${y(0) - y(b.plus)}" rx="2" class="pc-plus"><title>${title}</title></rect>`;
    if (b.minus) svg += `<rect x="${x(i) - bw / 2}" y="${y(0)}" width="${bw}" height="${y(-b.minus) - y(0)}" rx="2" class="pc-minus"><title>${title}</title></rect>`;
    if (i % every === 0 || i === buckets.length - 1 && buckets.length <= 8) {
      svg += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" class="pc-axis">${b.label}</text>`;
    }
  });
  svg += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" class="pc-zero"/>`;

  const tabs = Object.entries(PERIODS).map(([key, p]) =>
    `<button type="button" class="pc-tab ${key === period ? 'is-on' : ''}" data-period="${key}">${p.label}</button>`).join('');

  return `
    <div class="points-chart">
      <div class="pc-tabs">${tabs}</div>
      <div class="pc-stats">
        <div>Начислено<b class="pc-plus-text">+${totalPlus}</b></div>
        <div>Списано<b class="pc-minus-text">${totalMinus ? `−${totalMinus}` : "0"}</b></div>
        <div>${period === 'quarter' ? 'Лучшая неделя' : 'Лучший день'}<b>${best ? `${best.label} · +${best.plus}` : '—'}</b></div>
      </div>
      ${totalPlus || totalMinus ? `
        <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Баллы по ${period === 'quarter' ? 'неделям' : 'дням'}">${svg}</svg>
        <div class="pc-hint">${period === 'quarter' ? 'Столбик — баллы за неделю' : 'Столбик — баллы за день'}: зелёный — начислено, красный — списано</div>
      ` : `<div class="pc-empty">За ${cfg.label.toLowerCase() === '3 месяца' ? '3 месяца' : cfg.label.toLowerCase() === 'неделя' ? 'неделю' : 'месяц'} баллов не было</div>`}
    </div>`;
}

/** Period buttons inside `root` redraw the chart in place */
export function bindPointsChart(root, records) {
  const mount = root?.querySelector('.points-chart-mount');
  if (!mount) return;
  mount.addEventListener('click', (e) => {
    const btn = e.target.closest('.pc-tab');
    if (!btn) return;
    mount.innerHTML = renderPointsChart(records, btn.dataset.period);
  });
}
