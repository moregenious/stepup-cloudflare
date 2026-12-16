/** New Year looks of the site. The admin's choice is stored in the settings row `festive` = { on, style, by, at }. */
export const FESTIVE_STYLES = Object.freeze([
  { id: 'night', name: 'Зимняя ночь', desc: 'Синий, серебро и ледяные огни', swatch: ['#0b1f3f', '#2563eb', '#dbeafe', '#fbbf24'] },
  { id: 'classic', name: 'Ёлочная классика', desc: 'Бордовый, хвоя и золото', swatch: ['#6f1420', '#15703f', '#e3f3e8', '#eab308'] },
  { id: 'ginger', name: 'Пряничный домик', desc: 'Имбирь, карамель и глазурь', swatch: ['#43261a', '#b4501e', '#fbe9d9', '#f472b6'] }
]);

/** Style id of a stored setting, or '' when the decoration is off */
export function festiveStyleOf(setting) {
  if (!setting || typeof setting !== 'object' || setting.on !== true) return '';
  return FESTIVE_STYLES.some(s => s.id === setting.style) ? setting.style : FESTIVE_STYLES[0].id;
}
