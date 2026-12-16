/**
 * New Year avatar frames. Sold while the New Year look is on (store.isNewYearSeason()); bought ones stay for good.
 * Decorations are drawn (SVG / CSS), not emoji, so they look the same on every phone. Styles: views.css, "New Year frames".
 * Sizes are in em: an avatar is always 2.5em wide.
 */

export const NEW_YEAR_FRAMES = [
  { id: 'frame-ny-santa', name: 'Шапка Деда Мороза', icon: '🎅', desc: 'Красная шапка с пушистым помпоном', festive: true },
  { id: 'frame-ny-garland', name: 'Гирлянда', icon: '💡', desc: 'Цветные лампочки мигают по кругу', festive: true },
  { id: 'frame-ny-wreath', name: 'Еловый венок', icon: '🎄', desc: 'Хвоя, красные ягоды и бант', festive: true },
  { id: 'frame-ny-globe', name: 'Снежный шар', icon: '🔮', desc: 'Внутри шара идёт снег', festive: true },
  { id: 'frame-ny-deer', name: 'Олень Рудольф', icon: '🦌', desc: 'Рога и светящийся красный нос', festive: true },
  { id: 'frame-ny-candy', name: 'Карамельная трость', icon: '🍭', desc: 'Крутятся красно-белые полоски', festive: true },
  { id: 'frame-ny-ball', name: 'Ёлочный шар', icon: '🎊', desc: 'Качается, как игрушка на ветке', festive: true },
  { id: 'frame-ny-salute', name: 'Новогодний салют', icon: '🎆', desc: 'Вокруг взрываются огни', festive: true }
];

/** `n` small parts placed evenly round the avatar */
const round = (n, cls) => Array.from({ length: n }, (_, i) => `<span class="${cls}" style="--a:${Math.round(i * 360 / n)}deg"></span>`).join('');

const burst = (n) => `<svg class="ny-burst ny-burst-${n}" viewBox="-12 -12 24 24" aria-hidden="true">${Array.from({ length: 8 }, (_, i) =>
  `<g transform="rotate(${i * 45})"><path d="M0-4V-9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cy="-11" r="1" fill="#fff"/></g>`).join('')}</svg>`;

const ANTLER = '<path d="M30 30C26 22 14 22 11 8M20 20C14 20 8 19 5 14M16 15C18 11 19 8 18 4" />';

const DECORATIONS = {
  'frame-ny-santa': `
    <svg class="ny-hat" viewBox="0 0 64 44" aria-hidden="true">
      <path d="M9 33C10 14 25 3 40 6c10 2 15 9 17 19-6-5-9-6-12-5 3 4 5 8 6 13z" fill="#dc2626"/>
      <path d="M24 12c6-5 14-6 20-3-8 0-13 3-17 8z" fill="#f87171" opacity=".7"/>
      <path d="M45 20c3 4 5 8 6 13h-7c1-5 1-9 1-13z" fill="#991b1b" opacity=".55"/>
      <rect x="4" y="30" width="52" height="12" rx="6" fill="#fff"/>
      <path d="M8 38q4 3 8 0t8 0 8 0 8 0 8 0 6 0" fill="none" stroke="#cbd5e1" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="57" cy="27" r="6.5" fill="#fff"/><path d="M53 30c2 3 6 3 8 0" fill="none" stroke="#cbd5e1" stroke-width="1.4" stroke-linecap="round"/>
    </svg>`,
  'frame-ny-garland': round(10, 'ny-bulb'),
  'frame-ny-wreath': `${round(7, 'ny-berry')}
    <svg class="ny-bow" viewBox="0 0 40 28" aria-hidden="true">
      <path d="M18 13 10 27l5-1 3 2 4-13zM22 13l8 14-5-1-3 2-4-13z" fill="#b91c1c"/>
      <path d="M20 11C13 1 3 0 3 10s10 10 17 1zM20 11C27 1 37 0 37 10s-10 10-17 1z" fill="#ef4444"/>
      <path d="M17 10C12 5 7 5 7 9M23 10c5-5 10-5 10-1" fill="none" stroke="#991b1b" stroke-width="1.5" stroke-linecap="round"/>
      <circle cx="20" cy="11" r="4" fill="#fbbf24"/>
    </svg>`,
  'frame-ny-globe': `<span class="ny-globe-snow">${'<i></i>'.repeat(7)}</span><span class="ny-globe-stand"></span>`,
  'frame-ny-deer': `
    <svg class="ny-antlers" viewBox="0 0 80 32" aria-hidden="true" fill="none" stroke="#92400e" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">
      ${ANTLER}<g transform="matrix(-1 0 0 1 80 0)">${ANTLER}</g>
    </svg><span class="ny-nose"></span>`,
  'frame-ny-candy': `
    <svg class="ny-cane" viewBox="0 0 28 40" aria-hidden="true" fill="none" stroke-linecap="round">
      <path d="M19 37V13a7 7 0 0 0-14 0v3" stroke="#fff" stroke-width="7"/>
      <path d="M19 37V13a7 7 0 0 0-14 0v3" stroke="#dc2626" stroke-width="7" stroke-dasharray="5 5" stroke-linecap="butt"/>
    </svg>`,
  'frame-ny-ball': '<svg class="ny-cap" viewBox="0 0 24 22" aria-hidden="true"><circle cx="12" cy="5.5" r="4" fill="none" stroke="#fbbf24" stroke-width="2"/><rect x="5" y="10" width="14" height="10" rx="2" fill="#f59e0b"/><path d="M8.5 11v8M12 11v8M15.5 11v8" stroke="#fde68a" stroke-width="1.3"/></svg>',
  'frame-ny-salute': burst(1) + burst(2) + burst(3)
};

/** Decoration markup of a New Year frame, '' for other frames */
export const newYearFrameDeco = (frameId) => DECORATIONS[frameId] || '';
