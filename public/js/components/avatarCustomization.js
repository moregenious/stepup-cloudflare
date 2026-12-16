/**
 * Student Avatar, Frames & Titles Customization Component
 */

import { store, DEFAULT_TITLES } from '../store.js';
import { modal } from './modal.js';
import { toast } from './toast.js';
import { NEW_YEAR_FRAMES, newYearFrameDeco } from './newYearFrames.js';

export const AVAILABLE_FRAMES = [
  { id: 'frame-none', name: 'Без рамки', icon: '⚪', desc: 'Классический стиль' },
  { id: 'frame-stars', name: 'Звёздная магия', icon: '✨', desc: 'Сияние и золотые звёздочки' },
  { id: 'frame-neon', name: 'Неоновый пульс', icon: '💫', desc: 'Кибер-неоновое свечение' },
  { id: 'frame-fire', name: 'Огненный вихрь', icon: '🔥', desc: 'Пылающий градиент пламени' },
  { id: 'frame-gold', name: 'Королевская корона', icon: '👑', desc: 'Золото и корона' },
  { id: 'frame-cosmic', name: 'Космос и туманность', icon: '🌌', desc: 'Галактический перелив' },
  { id: 'frame-cyber', name: 'Киберпанк 2077', icon: '⚡', desc: 'Матричный контур' },
  { id: 'frame-rainbow', name: 'Радужный вихрь', icon: '🌈', desc: 'Спектральный перелив' },
  { id: 'frame-aurora', name: 'Северное сияние', icon: '🌌', desc: 'Кольцо переливается бирюзой и фиолетом' },
  { id: 'frame-ocean', name: 'Океанская волна', icon: '🌊', desc: 'Волны расходятся кругами' },
  { id: 'frame-lightning', name: 'Грозовой разряд', icon: '🌩️', desc: 'Внезапные вспышки молний' },
  { id: 'frame-sakura', name: 'Сакура', icon: '🌸', desc: 'Падают лепестки вишни' },
  { id: 'frame-ice', name: 'Ледяной кристалл', icon: '❄️', desc: 'По льду пробегает блик' },
  { id: 'frame-lava', name: 'Лава', icon: '🌋', desc: 'Кипящее огненное кольцо' },
  { id: 'frame-orbit', name: 'Орбита', icon: '🪐', desc: 'Вокруг летает планета' },
  { id: 'frame-diamond', name: 'Бриллиант', icon: '💎', desc: 'Сверкающие грани' },
  { id: 'frame-hearts', name: 'Сердечки', icon: '💖', desc: 'Стучит сердце, летят сердечки' },
  { id: 'frame-pixel', name: 'Пиксель-арт', icon: '👾', desc: 'Ретро-игра в 8 бит' },
  ...NEW_YEAR_FRAMES
];

/**
 * Shop items in two categories. New Year ones are on sale in season only; out of season a student
 * still sees the ones they own. `owns(item)` says whether the student has it.
 */
export function splitFestive(items, owns = () => false) {
  const season = store.isNewYearSeason();
  return {
    festive: items.filter(i => i.festive && (season || owns(i))),
    regular: items.filter(i => !i.festive)
  };
}

/** Kept for compatibility; the live list is store.getTitlesCatalog() (teachers can edit it) */
export const AVAILABLE_TITLES = DEFAULT_TITLES;

export const DEFAULT_TITLE_PRICE = 150;

/** Titles a student bought that were later removed from the shop: still theirs to wear */
export function ownedRetiredTitles(student) {
  const owned = Array.isArray(student?.unlockedTitles) ? student.unlockedTitles : [];
  const known = new Set([...store.getTitlesCatalog().map(t => t.text), ...SECRET_TITLES.map(t => t.text)]);
  return owned.filter(t => !known.has(t)).map(t => ({ id: 'old-' + t, text: t, icon: '🏷️', price: 0 }));
}
export const titlePrice = (t) => (t && t.price) || DEFAULT_TITLE_PRICE;

/** Secret titles this student has earned in mini-games (bought titles are not included) */
export function getUnlockedSecretTitles(student) {
  const owned = Array.isArray(student?.unlockedTitles) ? student.unlockedTitles : [];
  return SECRET_TITLES.filter(s => owned.includes(s.text));
}

export const SECRET_TITLES = [
  { text: 'Словарный ниндзя', icon: '🥷', desc: 'Награда за 3 победы 10/10 подряд в тесте по словам' },
  { text: 'Укротитель глаголов', icon: '🐉', desc: 'Награда за 3 победы 10/10 подряд в неправильных глаголах' },
  { text: 'Мастер «если бы»', icon: '🔮', desc: 'Награда за 3 победы 10/10 подряд в условных предложениях' },
  { text: 'Архитектор миров', icon: '🏛️', desc: 'Награда за победы 10/10 во всех 4 режимах Conditionals (Type 1, 2, 3, Mixed)' },
  { text: 'Хранитель времени', icon: '⏳', desc: 'Награда за 3 победы 10/10 подряд в тесте по временам' },
  { text: 'Повелитель Rampage', icon: '🌀', desc: 'Награда за покорение уровня Rampage во всех 12 временах' },
  { text: 'Инженер предложений', icon: '🏗️', desc: 'Награда за 3 победы 10/10 подряд в конструкторе предложений' },
  { text: 'Снайпер предлогов', icon: '🎯', desc: 'Награда за 3 победы 10/10 подряд в ловце предлогов' },
  { text: 'Фразовый хакер', icon: '🚀', desc: 'Награда за 3 победы 10/10 подряд в фразовых глаголах' },
  { text: 'Грамматический детектив', icon: '🕵️', desc: 'Награда за 3 победы 10/10 подряд в поиске ошибок' },
  { text: 'Молния синонимов', icon: '⚡', desc: 'Награда за 3 победы 10/10 подряд в синонимах и антонимах' },
  { text: 'Художник радуги', icon: '🌈', desc: 'Награда за 3 победы 10/10 подряд в игре «Цвета»' },
  { text: 'Смотритель зоопарка', icon: '🦒', desc: 'Награда за 3 победы 10/10 подряд в игре «Животные»' },
  { text: 'Повелитель чисел', icon: '🔢', desc: 'Награда за 3 победы 10/10 подряд в игре «Числа»' },
  { text: 'Мастер дробей', icon: '➗', desc: 'Награда за покорение сложного уровня «Чисел» (дроби): 8 из 10 и больше' },
  { text: 'Легенда Step Up', icon: '👑', desc: 'Награда за открытие 5 любых секретных титулов' }
];

export const PRESET_EMOJIS = [
  '🦁', '🦊', '🐼', '🚀', '🦄', '🐱', '🐈‍⬛', '🦉', '🎮', '🎓', '⚡', '🌟', '👑', '🎯', '👾', '🎨', '🎸'
];

/**
 * Render Avatar HTML with Frame and Badges
 */
export function renderStudentAvatarHtml(student, options = {}) {
  const size = options.size || 'md';
  const frame = student?.avatarFrame || 'frame-none';
  const fullName = student?.fullName || 'Ученик';
  const initials = fullName.split(' ').filter(Boolean).map(n => n[0]).slice(0, 2).join('').toUpperCase() || 'УЧ';
  const avatarUrl = student?.avatarUrl || null;
  const extraClass = options.className || '';

  let innerContent = '';
  if (avatarUrl) {
    if (avatarUrl.startsWith('http://') || avatarUrl.startsWith('https://') || avatarUrl.startsWith('/') || avatarUrl.startsWith('data:image')) {
      innerContent = `<img src="${avatarUrl}" alt="${fullName}" loading="lazy" />`;
    } else {
      innerContent = `<span class="avatar-emoji">${avatarUrl}</span>`;
    }
  } else {
    innerContent = `<span class="avatar-initials">${initials}</span>`;
  }

  let decoHtml = '';
  if (frame === 'frame-stars') {
    decoHtml = `
      <span class="frame-deco-star deco-star-1">✨</span>
      <span class="frame-deco-star deco-star-2">⭐</span>
      <span class="frame-deco-star deco-star-3">✦</span>
    `;
  } else if (frame === 'frame-fire') {
    decoHtml = `<span class="frame-deco-fire">🔥</span>`;
  } else if (frame === 'frame-gold') {
    decoHtml = `<span class="frame-deco-crown">👑</span>`;
  } else if (frame === 'frame-cyber') {
    decoHtml = `<span class="frame-deco-bolt">⚡</span>`;
  } else if (frame === 'frame-lightning') {
    decoHtml = `<span class="frame-deco-zap zap-1">⚡</span><span class="frame-deco-zap zap-2">⚡</span>`;
  } else if (frame === 'frame-sakura') {
    decoHtml = `<span class="frame-deco-petal petal-1">🌸</span><span class="frame-deco-petal petal-2">🌸</span><span class="frame-deco-petal petal-3">🌸</span>`;
  } else if (frame === 'frame-ice') {
    decoHtml = `<span class="frame-deco-snow">❄️</span>`;
  } else if (frame === 'frame-orbit') {
    decoHtml = `<span class="frame-deco-orbit"><span class="orbit-planet">🪐</span><span class="orbit-star">✦</span></span>`;
  } else if (frame === 'frame-diamond') {
    decoHtml = `<span class="frame-deco-glint glint-1">✦</span><span class="frame-deco-glint glint-2">✦</span><span class="frame-deco-glint glint-3">✦</span>`;
  } else if (frame === 'frame-hearts') {
    decoHtml = `<span class="frame-deco-heart heart-1">💗</span><span class="frame-deco-heart heart-2">💖</span><span class="frame-deco-heart heart-3">💕</span>`;
  } else if (frame === 'frame-pixel') {
    decoHtml = `<span class="frame-deco-invader">👾</span>`;
  } else {
    decoHtml = newYearFrameDeco(frame);
  }

  const titleAttr = `${fullName}${student?.studentTitle ? ` • ${student.studentTitle}` : ''}`;

  return `
    <div class="custom-avatar-wrapper size-${size} ${frame} ${extraClass}" title="${titleAttr}"${student?.id && options.zoom !== false ? ` data-avatar-sid="${student.id}"` : ''}>
      ${decoHtml}
      <div class="custom-avatar-inner">
        ${innerContent}
      </div>
    </div>
  `;
}

/**
 * Preview before buying: the item on the student's own avatar (frames are animated), price and balance.
 * item: { type: 'frame' | 'avatar' | 'title', id, name, price, icon, desc }.
 * onBuy(equipNow) runs when the student confirms. A <dialog> in the top layer, so it also opens over the profile window.
 */
export function openPurchasePreview(student, item, onBuy) {
  if (!student || !item) return;
  const frameInfo = item.type === 'frame' ? AVAILABLE_FRAMES.find(f => f.id === item.id) : null;
  const preview = { ...student };
  if (item.type === 'frame') preview.avatarFrame = item.id;
  if (item.type === 'avatar') preview.avatarUrl = item.id;
  if (item.type === 'title') preview.studentTitle = `${item.icon || ''} ${item.name}`.trim();
  const price = Number(item.price) || 0;
  const balance = Number(student.totalPoints) || 0;
  const enough = balance >= price;
  const typeWord = { frame: 'Рамка', avatar: 'Аватар', title: 'Титул' }[item.type] || 'Предмет';

  document.querySelector('.purchase-preview')?.remove();
  const el = document.createElement('dialog');
  el.className = 'purchase-preview';
  el.innerHTML = `
    <div class="purchase-preview-stage">
      ${renderStudentAvatarHtml(preview, { size: 'preview', zoom: false })}
      <div class="purchase-preview-name">${typeWord}: ${item.name}</div>
      ${preview.studentTitle ? `<div class="purchase-preview-title">${preview.studentTitle}</div>` : ''}
      ${(item.desc || frameInfo?.desc) ? `<div class="purchase-preview-desc">${item.desc || frameInfo.desc}</div>` : ''}
    </div>
    <div class="purchase-preview-body">
      <div class="purchase-preview-price"><span>Цена</span><strong>${price} ⭐</strong></div>
      <div class="purchase-preview-price"><span>Твой баланс</span><strong style="color:${enough ? 'var(--color-success, #16a34a)' : 'var(--color-danger, #dc2626)'};">${balance} ⭐</strong></div>
      ${enough ? `
        <label style="display:flex; align-items:center; gap:8px; font-size:0.85rem; margin:0; cursor:pointer;">
          <input type="checkbox" class="purchase-preview-equip" checked style="width:16px; height:16px;"> Сразу надеть после покупки
        </label>
      ` : `<div style="font-size:0.85rem; color:var(--color-danger, #dc2626); font-weight:700;">Не хватает ${price - balance} ⭐ — заработай баллы на уроках и в мини-играх!</div>`}
      <div class="purchase-preview-actions">
        <button type="button" class="btn btn-secondary purchase-preview-cancel">Отмена</button>
        <button type="button" class="btn btn-primary purchase-preview-buy" ${enough ? '' : 'disabled'}>Купить за ${price} ⭐</button>
      </div>
    </div>`;
  el.addEventListener('close', () => el.remove());
  el.addEventListener('click', (e) => { if (e.target === el) el.close(); });
  el.querySelector('.purchase-preview-cancel').addEventListener('click', () => el.close());
  el.querySelector('.purchase-preview-buy').addEventListener('click', () => {
    const equipNow = Boolean(el.querySelector('.purchase-preview-equip')?.checked);
    el.close();
    onBuy(equipNow);
  });
  document.body.appendChild(el);
  el.showModal();
}

/**
 * Open Interactive Customization Modal
 */
export function openCustomizationModal(student, onSave = null) {
  if (!student) return;

  // Refresh student from store to have latest balance and inventory
  student = store.getStudentById(student.id) || student;

  let draft = {
    avatarUrl: student.avatarUrl || null,
    avatarFrame: student.avatarFrame || 'frame-none',
    studentTitle: student.studentTitle || ''
  };

  const currentPoints = student.totalPoints || 0;
  const unlockedAvatars = Array.isArray(student.unlockedAvatars) ? student.unlockedAvatars : (student.avatarUrl ? [student.avatarUrl] : []);
  const unlockedFrames = Array.isArray(student.unlockedFrames) ? student.unlockedFrames : ['frame-none', ...(student.avatarFrame && student.avatarFrame !== 'frame-none' ? [student.avatarFrame] : [])];
  const unlockedTitles = Array.isArray(student.unlockedTitles) ? student.unlockedTitles : (student.studentTitle ? [student.studentTitle] : []);

  function getPreviewHtml() {
    const previewStudent = {
      fullName: student.fullName,
      ...draft
    };

    return `
      <div class="customization-live-preview-box">
        <div id="preview-avatar-mount">
          ${renderStudentAvatarHtml(previewStudent, { size: 'preview' })}
        </div>
        <div class="preview-name">${student.fullName}</div>
        <div id="preview-title-mount" style="margin-top: 6px;">
          ${draft.studentTitle ? `
            <span class="student-title-badge">
              <span>${draft.studentTitle}</span>
            </span>
          ` : `
            <span style="font-size: 0.8rem; color: rgba(255,255,255,0.6); font-style: italic;">
              Титул пока не выбран
            </span>
          `}
        </div>
      </div>
    `;
  }

  const bodyHtml = `
    <div class="customization-modal-container">
      <!-- Balance Banner & Link to Shop -->
      <div style="display: flex; justify-content: space-between; align-items: center; background: linear-gradient(135deg, #1e1b4b 0%, #312e81 100%); color: #ffffff; padding: 10px 16px; border-radius: var(--radius-lg); margin-bottom: var(--space-4); box-shadow: var(--shadow-sm); flex-wrap: wrap; gap: 8px;">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span style="font-size: 1.2rem;">⭐</span>
          <div>
            <div style="font-size: 0.75rem; color: #c7d2fe;">Доступный баланс для покупок:</div>
            <div style="font-size: 1.15rem; font-weight: 800; color: #fef08a;">${currentPoints} баллов</div>
          </div>
        </div>
        <a href="#shop" onclick="document.getElementById('main-modal').close()" class="btn btn-sm btn-secondary" style="font-weight: 700;">
          🛍️ Перейти в Магазин
        </a>
      </div>

      <!-- Live Preview -->
      <div id="custom-preview-container">
        ${getPreviewHtml()}
      </div>

      <!-- Section 1: Avatar Image / Emoji -->
      <div style="background: var(--color-bg-card); padding: var(--space-4); border-radius: var(--radius-lg); border: 1px solid var(--color-border);">
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: var(--space-3); flex-wrap: wrap; gap: 8px;">
          <h4 style="margin: 0; font-size: 1rem; color: var(--color-text-main); display: flex; align-items: center; gap: 6px;">
            <span>📸</span> <span>Аватар профиля</span>
          </h4>
          <div style="display: flex; gap: 8px;">
            <label for="custom-avatar-file" class="btn btn-secondary btn-sm" style="cursor: pointer; margin: 0; display: inline-flex; align-items: center; gap: 6px;">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
              <span>Загрузить фото</span>
            </label>
            <input type="file" id="custom-avatar-file" accept="image/*" style="display: none;" />
            <button type="button" class="btn btn-ghost btn-sm" id="btn-reset-avatar-initials" title="Вернуть цветные буквы с инициалами">
              Инициалы
            </button>
          </div>
        </div>

        <div style="display: flex; justify-content: space-between; align-items: center; font-size: var(--font-size-xs); color: var(--color-text-muted); margin-bottom: var(--space-2);">
          <span>Эмодзи-аватары (разблокированные или за 50 ⭐):</span>
          <span style="color: #7c3aed; font-weight: 700;">Цена: 50 ⭐</span>
        </div>
        <div class="emoji-presets-row">
          ${PRESET_EMOJIS.map(em => {
            const isUnlocked = unlockedAvatars.includes(em);
            const isSelected = draft.avatarUrl === em;
            return `
              <button type="button" class="emoji-preset-btn ${isSelected ? 'selected' : ''} ${!isUnlocked ? 'locked-avatar-btn' : ''}" data-emoji="${em}" data-unlocked="${isUnlocked ? '1' : '0'}" title="${isUnlocked ? `Выбрать ${em}` : `${em} (Заблокировано: 50 ⭐)`}" style="position: relative;">
                <span>${em}</span>
                ${!isUnlocked ? `<span style="position: absolute; bottom: -2px; right: -2px; font-size: 0.6rem; background: rgba(0,0,0,0.75); color: #fef08a; border-radius: 6px; padding: 1px 3px; line-height: 1;">🔒</span>` : ''}
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <!-- Section 2: Avatar Frames -->
      <div style="background: var(--color-bg-card); padding: var(--space-4); border-radius: var(--radius-lg); border: 1px solid var(--color-border);">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--space-3);">
          <h4 style="margin: 0; font-size: 1rem; color: var(--color-text-main); display: flex; align-items: center; gap: 6px;">
            <span>✨</span> <span>Рамка со спецэффектом</span>
          </h4>
          <span style="font-size: var(--font-size-xs); color: #d97706; font-weight: 700;">Цена: 100 ⭐</span>
        </div>
        ${(() => {
          const frameCard = f => {
            const isUnlocked = f.id === 'frame-none' || unlockedFrames.includes(f.id);
            const isSelected = draft.avatarFrame === f.id;
            return `
              <div class="frame-choice-card ${isSelected ? 'selected' : ''} ${!isUnlocked ? 'locked-frame-card' : ''}" data-frame-id="${f.id}" data-frame-name="${f.name}" data-frame-icon="${f.icon}" data-unlocked="${isUnlocked ? '1' : '0'}" style="position: relative;">
                <div style="font-size: 1.8rem; line-height: 1;">${f.icon}</div>
                <div class="frame-choice-label">${f.name}</div>
                <div style="font-size: 0.68rem; color: var(--color-text-muted);">${f.desc}</div>
                ${!isUnlocked ? `
                  <div style="margin-top: 4px; font-size: 0.68rem; font-weight: 800; color: #b45309; background: #fef3c7; border-radius: 6px; padding: 2px 6px; display: inline-block;">
                    🔒 100 ⭐
                  </div>
                ` : ''}
              </div>
            `;
          };
          const { festive, regular } = splitFestive(AVAILABLE_FRAMES, f => unlockedFrames.includes(f.id));
          return `
            ${festive.length ? `
              <div class="ny-shop-head">🎄 Новогодние рамки</div>
              <div class="frames-selection-grid">${festive.map(frameCard).join('')}</div>
              <div class="ny-shop-head is-regular">Обычные рамки</div>` : ''}
            <div class="frames-selection-grid">${regular.map(frameCard).join('')}</div>`;
        })()}
      </div>

      <!-- Section 3: Funny & Secret Titles -->
      <div style="background: var(--color-bg-card); padding: var(--space-4); border-radius: var(--radius-lg); border: 1px solid var(--color-border);">
        <h4 style="margin: 0 0 var(--space-3) 0; font-size: 1rem; color: var(--color-text-main); display: flex; align-items: center; gap: 6px;">
          <span>🏷️</span> <span>Выбор титула для курсов</span>
        </h4>

        ${(() => {
          const unlockedSecretTitles = getUnlockedSecretTitles(student).map(s => s.text);
          if (unlockedSecretTitles.length > 0) {
            return `
              <div style="margin-bottom: var(--space-3); background: linear-gradient(135deg, rgba(245, 158, 11, 0.12) 0%, rgba(217, 119, 6, 0.2) 100%); border: 1.5px solid #f59e0b; padding: var(--space-3); border-radius: var(--radius-md);">
                <div style="font-size: 0.82rem; font-weight: 800; color: #b45309; display: flex; align-items: center; gap: 6px; margin-bottom: 8px;">
                  <span>🏆</span> <span>Заработанные секретные титулы (Мини-игры):</span>
                </div>
                <div class="titles-selection-wrap">
                  ${unlockedSecretTitles.map(utName => {
                    const sec = SECRET_TITLES.find(s => s.text === utName) || { text: utName, icon: '🏆', desc: 'Секретный титул' };
                    const isSelected = draft.studentTitle.includes(sec.text);
                    return `
                      <button type="button" class="title-choice-chip ${isSelected ? 'selected' : ''}" data-title="${sec.icon} ${sec.text}" data-unlocked="1" style="border: 1.5px solid #f59e0b; background: ${isSelected ? '#f59e0b' : '#fffbeb'}; color: ${isSelected ? '#ffffff' : '#92400e'}; font-weight: 700;" title="${sec.desc}">
                        <span>${sec.icon}</span>
                        <span>${sec.text}</span>
                        <span style="font-size: 0.65rem; background: rgba(0,0,0,0.1); padding: 2px 6px; border-radius: 10px; margin-left: 4px;">Секретный</span>
                      </button>
                    `;
                  }).join('')}
                </div>
                ${unlockedSecretTitles.length < SECRET_TITLES.length ? `
                  <div style="font-size: 0.72rem; color: #b45309; margin-top: 6px; display: flex; align-items: center; gap: 4px;">
                    <span>🔒</span> <span>Остальные секретные титулы станут доступны после выполнения условий в мини-играх (${unlockedSecretTitles.length} из ${SECRET_TITLES.length} открыто).</span>
                  </div>
                ` : ''}
              </div>
            `;
          } else {
            return `
              <div style="margin-bottom: var(--space-3); font-size: var(--font-size-xs); color: var(--color-text-muted); background: rgba(0,0,0,0.02); padding: 8px 12px; border-radius: var(--radius-md); border: 1px dashed var(--color-border); display: flex; align-items: center; gap: 6px;">
                <span>🔒</span> <span>Секретные титулы скрыты и открываются за победные серии и особые достижения в мини-играх!</span>
              </div>
            `;
          }
        })()}

        ${(() => {
          const titleChip = t => {
            const isUnlocked = unlockedTitles.some(ut => ut.includes(t.text));
            const isSelected = draft.studentTitle.includes(t.text);
            return `
              <button type="button" class="title-choice-chip ${isSelected ? 'selected' : ''} ${!isUnlocked ? 'locked-title-chip' : ''}" data-title="${t.icon} ${t.text}" data-title-name="${t.text}" data-title-icon="${t.icon}" data-title-price="${titlePrice(t)}" data-unlocked="${isUnlocked ? '1' : '0'}">
                <span>${t.icon}</span>
                <span>${t.text}</span>
                ${!isUnlocked ? `<span style="font-size: 0.65rem; color: #b45309; background: #fef3c7; padding: 1px 5px; border-radius: 6px; font-weight: 800; margin-left: 4px;">🔒 ${titlePrice(t)} ⭐</span>` : ''}
              </button>
            `;
          };
          const { festive, regular } = splitFestive([...store.getTitlesCatalog(), ...ownedRetiredTitles(student)], t => unlockedTitles.some(ut => ut.includes(t.text)));
          return `
        ${festive.length ? `
        <div class="ny-shop-head">🎄 Новогодние титулы</div>
        <div class="titles-selection-wrap" style="margin-bottom: var(--space-4);">${festive.map(titleChip).join('')}</div>` : ''}
        <div style="display: flex; justify-content: space-between; align-items: center; font-size: var(--font-size-xs); color: var(--color-text-muted); margin-bottom: var(--space-2);">
          <span>Стандартные титулы:</span>
          <span style="color: #2563eb; font-weight: 700;">Цена: от 150 ⭐</span>
        </div>

        <div class="titles-selection-wrap">
          <button type="button" class="title-choice-chip ${!draft.studentTitle ? 'selected' : ''}" data-title="" data-unlocked="1">
            <span>⚪ Без титула</span>
          </button>
          ${regular.map(titleChip).join('')}
        </div>`;
        })()}
      </div>
    </div>
  `;

  const footerHtml = `
    <button type="button" class="btn btn-secondary" id="btn-cancel-customization">Отмена</button>
    <button type="button" class="btn btn-primary" id="btn-save-customization">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>
      <span>Сохранить изменения</span>
    </button>
  `;

  modal.open({
    title: '🎨 Кастомизация профиля ученика',
    bodyHtml,
    footerHtml,
    onOpen: () => {
      const fileInput = document.getElementById('custom-avatar-file');
      const resetInitialsBtn = document.getElementById('btn-reset-avatar-initials');
      const cancelBtn = document.getElementById('btn-cancel-customization');
      const saveBtn = document.getElementById('btn-save-customization');

      function updatePreview() {
        const previewContainer = document.getElementById('custom-preview-container');
        if (previewContainer) {
          previewContainer.innerHTML = getPreviewHtml();
        }
      }

      const promptBuyItem = (type, itemId, itemName, price, icon) => {
        // The student sees the item on their own avatar before buying
        openPurchasePreview({ ...student, ...draft }, { type, id: itemId, name: itemName, price, icon }, (equipNow) => {
          const res = store.makePurchase(student.id, {
            type,
            id: itemId,
            name: itemName,
            price,
            icon,
            value: itemId,
            text: type === 'title' ? itemId : itemName
          });

          if (res.success) {
            toast.success(res.message);
            if (equipNow) {
              const equip = type === 'frame' ? { avatarFrame: itemId } : type === 'avatar' ? { avatarUrl: itemId } : { studentTitle: `${icon} ${itemName}` };
              store.updateStudentCustomization(student.id, equip);
            }
            // Re-open with freshly updated student data
            const freshStudent = store.getStudentById(student.id);
            modal.close();
            openCustomizationModal(freshStudent, onSave);
            if (onSave) onSave(freshStudent);
          } else {
            toast.error(res.message);
          }
        });
      };

      // Helper to compress avatar images locally to max 256x256 WebP/JPEG (<30 KB)
      const compressAvatarFile = (file, maxDim = 256, quality = 0.8) => {
        return new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
              const canvas = document.createElement('canvas');
              let width = img.width;
              let height = img.height;
              if (width > height) {
                if (width > maxDim) {
                  height = Math.round((height * maxDim) / width);
                  width = maxDim;
                }
              } else {
                if (height > maxDim) {
                  width = Math.round((width * maxDim) / height);
                  height = maxDim;
                }
              }
              canvas.width = width;
              canvas.height = height;
              const ctx = canvas.getContext('2d');
              ctx.drawImage(img, 0, 0, width, height);
              canvas.toBlob((blob) => {
                if (blob) {
                  const cleanBase = (file.name || 'avatar').replace(/\.[^.]+$/, '');
                  const compressed = new File([blob], `${cleanBase}.jpg`, { type: 'image/jpeg' });
                  resolve({ file: compressed, previewDataUrl: canvas.toDataURL('image/jpeg', quality) });
                } else {
                  resolve({ file, previewDataUrl: e.target.result });
                }
              }, 'image/jpeg', quality);
            };
            img.onerror = () => resolve({ file, previewDataUrl: e.target.result });
            img.src = e.target.result;
          };
          reader.onerror = () => resolve({ file, previewDataUrl: null });
          reader.readAsDataURL(file);
        });
      };

      // 1. File Upload handler with instant compression & Firebase Storage
      fileInput?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        toast.info('⏳ Оптимизация и загрузка фотографии...');
        const { file: compressedFile, previewDataUrl } = await compressAvatarFile(file);
        if (previewDataUrl) {
          draft.avatarUrl = previewDataUrl;
          updatePreview();
        }

        // Upload the compressed photo to the school file storage (Cloudflare R2)
        try {
          const uploaded = await store.uploadFileToServer(compressedFile, 'student', { folder: 'avatars' });
          if (uploaded && (uploaded.url || uploaded.download_url)) {
            draft.avatarUrl = uploaded.url || uploaded.download_url;
            updatePreview();
            toast.success('✓ Фотография загружена!');
          }
        } catch (err) {
          console.warn('Avatar upload failed:', err);
          toast.error('Не удалось загрузить фото: ' + (err.message || err));
        }
      });

      // 2. Reset to initials
      resetInitialsBtn?.addEventListener('click', () => {
        draft.avatarUrl = null;
        document.querySelectorAll('.emoji-preset-btn').forEach(b => b.classList.remove('selected'));
        updatePreview();
      });

      // 3. Emoji Presets click
      document.querySelectorAll('.emoji-preset-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const isUnlocked = btn.dataset.unlocked === '1';
          const emoji = btn.dataset.emoji;

          if (!isUnlocked) {
            promptBuyItem('avatar', emoji, `Эмодзи ${emoji}`, 50, emoji);
            return;
          }

          document.querySelectorAll('.emoji-preset-btn').forEach(b => b.classList.remove('selected'));
          btn.classList.add('selected');
          draft.avatarUrl = emoji;
          updatePreview();
        });
      });

      // 4. Frames Click
      document.querySelectorAll('.frame-choice-card').forEach(card => {
        card.addEventListener('click', () => {
          const isUnlocked = card.dataset.unlocked === '1';
          const frameId = card.dataset.frameId;
          const frameName = card.dataset.frameName || 'Рамка';
          const frameIcon = card.dataset.frameIcon || '✨';

          if (!isUnlocked) {
            promptBuyItem('frame', frameId, frameName, 100, frameIcon);
            return;
          }

          document.querySelectorAll('.frame-choice-card').forEach(c => c.classList.remove('selected'));
          card.classList.add('selected');
          draft.avatarFrame = frameId;
          updatePreview();
        });
      });

      // 5. Titles Click
      document.querySelectorAll('.title-choice-chip').forEach(chip => {
        chip.addEventListener('click', () => {
          const isUnlocked = chip.dataset.unlocked === '1';
          const titleText = chip.dataset.title;
          const titleName = chip.dataset.titleName || titleText;
          const titleIcon = chip.dataset.titleIcon || '🏷️';

          if (!isUnlocked) {
            promptBuyItem('title', titleName, titleName, Number(chip.dataset.titlePrice) || DEFAULT_TITLE_PRICE, titleIcon);
            return;
          }

          document.querySelectorAll('.title-choice-chip').forEach(c => c.classList.remove('selected'));
          chip.classList.add('selected');
          draft.studentTitle = titleText;
          updatePreview();
        });
      });

      // Cancel
      cancelBtn?.addEventListener('click', () => modal.close());

      // Save
      saveBtn?.addEventListener('click', () => {
        const updated = store.updateStudentCustomization(student.id, {
          avatarUrl: draft.avatarUrl,
          avatarFrame: draft.avatarFrame,
          studentTitle: draft.studentTitle
        });

        toast.success('Профиль успешно обновлен! 🎨');
        modal.close();

        if (onSave && typeof onSave === 'function') {
          onSave(updated || student);
        }
      });
    }
  });
}


/**
 * Full-screen avatar viewer: click any student avatar (ratings, podium, lists) to see it big,
 * together with the animated frame effects.
 */
export function openAvatarViewer(studentId) {
  const st = store.getStudentById(studentId);
  if (!st) return;
  document.querySelector('.avatar-viewer')?.remove();
  // A <dialog> opened with showModal() goes to the browser's top layer, so it covers an open
  // modal (e.g. the group window) — a plain div can't get above it with any z-index.
  const el = document.createElement('dialog');
  el.className = 'avatar-viewer';
  el.innerHTML = `
    <div class="avatar-viewer-stage" style="width:${Math.round(Math.min(window.innerWidth * 0.7, window.innerHeight * 0.55, 340))}px; height:${Math.round(Math.min(window.innerWidth * 0.7, window.innerHeight * 0.55, 340))}px;">
      <div class="avatar-viewer-scale" style="transform: scale(${(Math.min(window.innerWidth * 0.7, window.innerHeight * 0.55, 340) / 88).toFixed(2)});">${renderStudentAvatarHtml(st, { size: 'hero', zoom: false })}</div>
    </div>
    <div class="avatar-viewer-name">${st.fullName || ''}</div>
    ${st.studentTitle ? `<div class="avatar-viewer-title"><span class="student-title-badge">${st.studentTitle}</span></div>` : ''}
    <div class="avatar-viewer-hint">Нажмите, чтобы закрыть</div>`;
  // Escape fires 'cancel' only on the topmost dialog, so the window underneath stays open.
  el.addEventListener('close', () => el.remove());
  el.addEventListener('click', () => el.close());
  document.body.appendChild(el);
  el.showModal();
}

if (typeof document !== 'undefined' && !window.__avatarViewerBound) {
  window.__avatarViewerBound = true;
  document.addEventListener('click', (e) => {
    const av = e.target.closest && e.target.closest('[data-avatar-sid]');
    if (!av || av.closest('.avatar-viewer') || av.classList.contains('size-preview')) return;
    e.preventDefault();
    e.stopPropagation();
    openAvatarViewer(av.getAttribute('data-avatar-sid'));
  }, true);
}
