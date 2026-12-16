/**
 * School Shop View (Магазин бонусов) - Step Up English
 * Supports:
 * 1. Profile Customization (Avatars for 50 pts, Frames for 100 pts, Titles for 150 pts)
 * 2. Staff School Merchandise with Admin Management & Photo Uploads
 * 3. Purchase History for Students & Order Cancellation / Refund without penalties for Teachers and Admins
 */

import { store } from '../store.js';
import { GAME_RULES } from '../shared/gameStreak.js';
import { staffItemDiscount, staffItemPrice } from '../shared/shopRules.js';
import { auth } from '../auth.js';
import { modal } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { PRESET_EMOJIS, AVAILABLE_FRAMES, SECRET_TITLES, renderStudentAvatarHtml, titlePrice, getUnlockedSecretTitles, openPurchasePreview, splitFestive } from '../components/avatarCustomization.js';

const NY_NOTE = '<small>Только на новогодние праздники. Купленное останется навсегда!</small>';

export const ShopView = {
  activeTab: 'customization', // 'customization' | 'staff' | 'purchases'
  subCustomTab: 'avatars',    // 'avatars' | 'frames' | 'titles'
  filterStudent: 'all',
  purchaseCategory: 'staff', // purchases tab (staff): 'staff' | 'all' | 'looks' | 'freeze'
  purchaseGroup: undefined,  // 'live' (groups having a lesson now) | 'all' | group id; chosen on first open
  purchaseSearch: '',
  purchaseIssue: 'new', // merch orders (staff): 'new' — bought, the school has not ordered it yet | 'ordered' — ordered online, waiting | 'issued' — handed out
  calcPeriod: 'toorder', // admin's order calculator: 'toorder' (not ordered yet) | 'week' | 'lastweek' | 'month' | 'all'

  getActiveStudent() {
    if (auth.isStudent()) {
      const sId = auth.currentStudentId || auth.getCurrentUser()?.id;
      return store.getStudentById(sId) || store.getStudents()[0];
    }
    // For admin or teacher testing, pick first student
    const students = store.getStudents();
    return students[0] || null;
  },

  render(container) {
    const isStudent = auth.isStudent();
    const isTeacher = auth.isTeacher();
    const isAdmin = auth.isAdmin();
    const currentUser = auth.getCurrentUser();
    const student = this.getActiveStudent();

    const spendableBalance = student?.totalPoints || 0;
    const lifetimeBalance = student?.lifetimePoints || spendableBalance;

    container.innerHTML = `
      <div class="shop-view-container" style="max-width: 1200px; margin: 0 auto;">
        <!-- Header Banner -->
        <div class="card" style="background: linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #4338ca 100%); color: #ffffff; border: none; box-shadow: var(--shadow-lg); padding: var(--space-5); margin-bottom: var(--space-5); border-radius: var(--radius-xl);">
          <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: var(--space-4);">
            <div>
              <div style="display: flex; align-items: center; gap: 10px;">
                <span style="font-size: 2.2rem;">🛍️</span>
                <div>
                  <h1 style="margin: 0; font-size: 1.5rem; color: #ffffff; font-weight: 800; letter-spacing: -0.5px;">
                    Школьный магазин бонусов (Shop)
                  </h1>
                  <p style="margin: 4px 0 0 0; font-size: 0.85rem; color: #c7d2fe;">
                    Обменивай заработанные баллы на уникальные эмодзи-аватары, рамки профиля, титулы и школьный мерч!
                  </p>
                </div>
              </div>
            </div>

            ${isStudent ? `
              <!-- Student Balance Info Box -->
              <div style="display: flex; gap: 12px; flex-wrap: wrap;">
                <div style="background: rgba(255, 255, 255, 0.12); padding: 10px 18px; border-radius: var(--radius-lg); border: 1px solid rgba(255, 255, 255, 0.2); text-align: right;">
                  <div style="font-size: 0.72rem; color: #c7d2fe; font-weight: 600;">Баланс для покупок:</div>
                  <div style="font-size: 1.4rem; font-weight: 800; color: #fef08a;">
                    ⭐ ${spendableBalance} <span style="font-size: 0.85rem; font-weight: 600;">баллов</span>
                  </div>
                </div>

                <div style="background: rgba(255, 255, 255, 0.08); padding: 10px 18px; border-radius: var(--radius-lg); border: 1px solid rgba(255, 255, 255, 0.15); text-align: right;">
                  <div style="font-size: 0.72rem; color: #e0e7ff; font-weight: 600;">Заработанно за всё время:</div>
                  <div style="font-size: 1.4rem; font-weight: 800; color: #67e8f9;">
                    🏆 ${lifetimeBalance} <span style="font-size: 0.85rem; font-weight: 600;">баллов</span>
                  </div>
                </div>
              </div>
            ` : `
              <!-- Teacher/Admin Mode Badge -->
              <div style="background: rgba(255, 255, 255, 0.15); padding: 8px 16px; border-radius: var(--radius-lg); border: 1px solid rgba(255, 255, 255, 0.25); display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 1.2rem;">👨‍🏫</span>
                <div style="font-size: 0.82rem; font-weight: 700; color: #fef08a;">
                  Панель преподавателя / Администратора: просмотр каталога, настройка Stuff и отмена покупок
                </div>
              </div>
            `}
          </div>
        </div>

        <!-- Main Navigation Tabs -->
        <div style="display: flex; gap: 8px; margin-bottom: var(--space-4); border-bottom: 2px solid var(--color-border); padding-bottom: 8px; flex-wrap: wrap;">
          <button type="button" class="btn ${this.activeTab === 'customization' ? 'btn-primary' : 'btn-ghost'} shop-main-tab" data-tab="customization" style="font-weight: 700; font-size: 0.95rem;">
            <span>🎨 Кастомизация профиля</span>
          </button>
          <button type="button" class="btn ${this.activeTab === 'streak' ? 'btn-primary' : 'btn-ghost'} shop-main-tab" data-tab="streak" style="font-weight: 700; font-size: 0.95rem;">
            <span>🔥 Серия</span>
          </button>
          <button type="button" class="btn ${this.activeTab === 'staff' ? 'btn-primary' : 'btn-ghost'} shop-main-tab" data-tab="staff" style="font-weight: 700; font-size: 0.95rem;">
            <span>🎒 Stuff (Мерч и товары)</span>
          </button>
          <button type="button" class="btn ${this.activeTab === 'purchases' ? 'btn-primary' : 'btn-ghost'} shop-main-tab" data-tab="purchases" style="font-weight: 700; font-size: 0.95rem;">
            <span>📜 ${isStudent ? 'Мои покупки' : 'Покупки учеников и возвраты'}</span>
          </button>
        </div>

        <!-- Tab Content Area -->
        <div id="shop-tab-content">
          ${this.renderActiveTabContent(student, isStudent, isTeacher, isAdmin)}
        </div>
      </div>
    `;

    this.bindEvents(container, student, isStudent, isTeacher, isAdmin);
  },

  renderActiveTabContent(student, isStudent, isTeacher, isAdmin) {
    if (this.activeTab === 'customization') {
      return this.renderCustomizationTab(student, isStudent);
    } else if (this.activeTab === 'staff') {
      return this.renderStaffTab(student, isStudent, isAdmin, isTeacher);
    } else if (this.activeTab === 'streak') {
      return this.renderStreakTab(student, isStudent);
    } else if (this.activeTab === 'purchases') {
      return this.renderPurchasesTab(student, isStudent, isTeacher, isAdmin);
    }
    return '';
  },

  // -------------------------------------------------------------
  // TAB 1: CUSTOMIZATION (Avatars, Frames, Titles)
  // -------------------------------------------------------------
  renderCustomizationTab(student, isStudent) {
    const currentPoints = student?.totalPoints || 0;
    const unlockedAvatars = Array.isArray(student?.unlockedAvatars) ? student.unlockedAvatars : (student?.avatarUrl ? [student.avatarUrl] : []);
    const unlockedFrames = Array.isArray(student?.unlockedFrames) ? student.unlockedFrames : ['frame-none', ...(student?.avatarFrame && student.avatarFrame !== 'frame-none' ? [student.avatarFrame] : [])];
    const unlockedTitles = Array.isArray(student?.unlockedTitles) ? student.unlockedTitles : (student?.studentTitle ? [student.studentTitle] : []);

    return `
      <div>
        <!-- Sub-tabs for customization items -->
        <div style="display: flex; gap: 8px; margin-bottom: var(--space-4); flex-wrap: wrap; align-items: center;">
          <button type="button" class="btn btn-sm ${this.subCustomTab === 'avatars' ? 'btn-primary' : 'btn-secondary'} sub-custom-tab" data-sub="avatars" style="font-weight: 700;">
            <span>🐱 Эмодзи-аватары (50 ⭐)</span>
          </button>
          <button type="button" class="btn btn-sm ${this.subCustomTab === 'frames' ? 'btn-primary' : 'btn-secondary'} sub-custom-tab" data-sub="frames" style="font-weight: 700;">
            <span>🖼️ Рамки профиля (100 ⭐)</span>
          </button>
          <button type="button" class="btn btn-sm ${this.subCustomTab === 'titles' ? 'btn-primary' : 'btn-secondary'} sub-custom-tab" data-sub="titles" style="font-weight: 700;">
            <span>👑 Титулы (от 150 ⭐)</span>
          </button>

          <div style="margin-left: auto; font-size: var(--font-size-xs); color: var(--color-text-muted);">
            Приобретенные предметы навсегда сохраняются в вашем профиле!
          </div>
        </div>

        ${this.subCustomTab === 'avatars' ? `
          <!-- Avatars Grid -->
          <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 130px), 1fr)); gap: var(--space-3);">
            ${PRESET_EMOJIS.map(em => {
              const isUnlocked = unlockedAvatars.includes(em);
              const isEquipped = student?.avatarUrl === em;
              return `
                <div class="card" style="padding: var(--space-3); text-align: center; border: 1.5px solid ${isEquipped ? '#4f46e5' : isUnlocked ? '#22c55e' : 'var(--color-border)'}; border-radius: var(--radius-lg); background: ${isEquipped ? 'rgba(79, 70, 229, 0.05)' : 'var(--color-bg-card)'}; display: flex; flex-direction: column; justify-content: space-between;">
                  <div style="font-size: 2.6rem; margin-bottom: 6px; line-height: 1;">${em}</div>
                  <div style="font-size: 0.75rem; font-weight: 700; margin-bottom: 6px;">
                    ${isEquipped ? '<span style="color:#4f46e5;">✓ Надето</span>' : isUnlocked ? '<span style="color:#16a34a;">✓ В коллекции</span>' : '<span style="color:#b45309;">50 ⭐</span>'}
                  </div>
                  ${isEquipped ? `
                    <button type="button" class="btn btn-xs btn-ghost" disabled style="opacity: 0.8; font-weight: 700;">Активен</button>
                  ` : isUnlocked ? `
                    <button type="button" class="btn btn-xs btn-outline btn-equip-custom" data-type="avatar" data-id="${em}" style="font-weight: 700;">Надеть</button>
                  ` : `
                    <button type="button" class="btn btn-xs btn-primary btn-buy-custom" data-type="avatar" data-id="${em}" data-name="Эмодзи ${em}" data-price="50" data-icon="${em}" style="font-weight: 700;">
                      Купить (50 ⭐)
                    </button>
                  `}
                </div>
              `;
            }).join('')}
          </div>
        ` : this.subCustomTab === 'frames' ? `
          <!-- Frames Grid -->
          ${(() => {
            const frameCard = f => {
              const isFree = f.id === 'frame-none';
              const isUnlocked = isFree || unlockedFrames.includes(f.id);
              const isEquipped = student?.avatarFrame === f.id;
              return `
                <div class="card" style="padding: var(--space-4); border: 2px solid ${isEquipped ? '#4f46e5' : isUnlocked ? '#22c55e' : 'var(--color-border)'}; border-radius: var(--radius-xl); background: var(--color-bg-card); display: flex; flex-direction: column; justify-content: space-between;">
                  <div style="display: flex; align-items: center; gap: 14px; margin-bottom: 12px;">
                    <div class="shop-frame-preview" title="Так рамка будет выглядеть на твоей аватарке">${student ? renderStudentAvatarHtml({ ...student, avatarFrame: f.id }, { size: 'lg', zoom: false }) : `<span style="font-size: 2.2rem; line-height: 1;">${f.icon}</span>`}</div>
                    <div style="min-width: 0;">
                      <div style="font-weight: 800; font-size: 1rem; color: var(--color-text-main);">${f.icon} ${f.name}</div>
                      <div style="font-size: 0.75rem; color: var(--color-text-muted);">${f.desc}</div>
                    </div>
                  </div>
                  <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 10px; border-top: 1px solid var(--color-border-subtle);">
                    <div style="font-size: 0.8rem; font-weight: 800;">
                      ${isFree ? '<span style="color:#10b981;">Бесплатно</span>' : isEquipped ? '<span style="color:#4f46e5;">✓ Надето</span>' : isUnlocked ? '<span style="color:#16a34a;">✓ Открыто</span>' : '<span style="color:#b45309;">100 ⭐</span>'}
                    </div>
                    ${isEquipped ? `
                      <button type="button" class="btn btn-xs btn-ghost" disabled style="font-weight: 700;">Активна</button>
                    ` : isUnlocked ? `
                      <button type="button" class="btn btn-xs btn-outline btn-equip-custom" data-type="frame" data-id="${f.id}" style="font-weight: 700;">Надеть</button>
                    ` : `
                      <button type="button" class="btn btn-xs btn-primary btn-buy-custom" data-type="frame" data-id="${f.id}" data-name="${f.name}" data-price="100" data-icon="${f.icon}" style="font-weight: 700;">
                        Купить (100 ⭐)
                      </button>
                    `}
                  </div>
                </div>
              `;
            };
            const { festive, regular } = splitFestive(AVAILABLE_FRAMES, f => !isStudent || unlockedFrames.includes(f.id));
            const grid = (list) => `<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); gap: var(--space-4);">${list.map(frameCard).join('')}</div>`;
            return `${festive.length ? `<div class="ny-shop-head">🎄 Новогодние рамки ${NY_NOTE}</div>${grid(festive)}<div class="ny-shop-head is-regular">🖼️ Обычные рамки</div>` : ''}${grid(regular)}`;
          })()}
        ` : `
          ${(() => {
            const earned = getUnlockedSecretTitles(student);
            if (!earned.length) return '';
            return `
              <div style="margin-bottom: var(--space-4);">
                <div style="font-weight: 800; font-size: 0.9rem; color: #b45309; margin-bottom: var(--space-2);">🏆 Ваши секретные титулы (заработаны в мини-играх)</div>
                <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: var(--space-3);">
                  ${earned.map(t => {
                    const fullTitle = `${t.icon} ${t.text}`;
                    const isEquipped = student?.studentTitle === fullTitle;
                    return `
                      <div class="card" style="padding: var(--space-4); border: 1.5px solid ${isEquipped ? '#4f46e5' : '#f59e0b'}; border-radius: var(--radius-lg); background: #fffbeb; display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                        <div>
                          <div style="font-weight: 700; font-size: 0.95rem; color: #92400e; display: flex; align-items: center; gap: 6px;">
                            <span>${t.icon}</span> <span>${t.text}</span>
                          </div>
                          <div style="font-size: 0.72rem; margin-top: 2px; color: #b45309;">${isEquipped ? '<span style="color:#4f46e5; font-weight:700;">✓ Выбран</span>' : t.desc}</div>
                        </div>
                        ${isEquipped ? `
                          <button type="button" class="btn btn-xs btn-ghost" disabled style="font-weight: 700;">Активен</button>
                        ` : `
                          <button type="button" class="btn btn-xs btn-outline btn-equip-custom" data-type="title" data-id="${fullTitle}" style="font-weight: 700;">Выбрать</button>
                        `}
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>
            `;
          })()}

          ${!isStudent ? `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom: var(--space-3); padding: 10px 14px; background: #eef2ff; border: 1px solid #c7d2fe; border-radius: var(--radius-lg);">
              <span style="font-size:0.85rem; color:#3730a3; font-weight:600;">⚙️ Управление титулами: добавляйте новые, меняйте название, значок и цену или убирайте из магазина. Купленные учениками титулы у них остаются.</span>
              <button type="button" class="btn btn-sm btn-primary btn-title-new">➕ Новый титул</button>
            </div>
          ` : ''}
          <!-- Titles Grid -->
          ${(() => {
            const titleCard = t => {
              if (!isStudent) {
                return `
                  <div class="card" style="padding: var(--space-4); border: 1.5px solid var(--color-border); border-radius: var(--radius-lg); background: var(--color-bg-card); display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                    <div>
                      <div style="font-weight: 700; font-size: 0.95rem; color: var(--color-text-main); display: flex; align-items: center; gap: 6px;"><span>${t.icon}</span> <span>${t.text}</span></div>
                      <div style="font-size: 0.72rem; margin-top: 2px; color:#b45309; font-weight:700;">${titlePrice(t)} ⭐</div>
                    </div>
                    <div style="display:flex; gap:4px;">
                      <button type="button" class="btn btn-xs btn-ghost btn-title-edit" data-id="${t.id}" title="Изменить">✏️</button>
                      <button type="button" class="btn btn-xs btn-ghost btn-title-delete" data-id="${t.id}" title="Убрать из магазина" style="color:var(--color-danger);">🗑</button>
                    </div>
                  </div>`;
              }
              const fullTitle = `${t.icon} ${t.text}`;
              const isUnlocked = unlockedTitles.some(ut => ut.includes(t.text));
              const isEquipped = student?.studentTitle?.includes(t.text);
              return `
                <div class="card" style="padding: var(--space-4); border: 1.5px solid ${isEquipped ? '#4f46e5' : isUnlocked ? '#22c55e' : 'var(--color-border)'}; border-radius: var(--radius-lg); background: var(--color-bg-card); display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                  <div>
                    <div style="font-weight: 700; font-size: 0.95rem; color: var(--color-text-main); display: flex; align-items: center; gap: 6px;">
                      <span>${t.icon}</span> <span>${t.text}</span>
                    </div>
                    <div style="font-size: 0.72rem; margin-top: 2px;">
                      ${isEquipped ? '<span style="color:#4f46e5; font-weight:700;">✓ Выбран</span>' : isUnlocked ? '<span style="color:#16a34a; font-weight:700;">✓ В коллекции</span>' : `<span style="color:#b45309; font-weight:700;">${titlePrice(t)} ⭐</span>`}
                    </div>
                  </div>
                  ${isEquipped ? `
                    <button type="button" class="btn btn-xs btn-ghost" disabled style="font-weight: 700;">Активен</button>
                  ` : isUnlocked ? `
                    <button type="button" class="btn btn-xs btn-outline btn-equip-custom" data-type="title" data-id="${fullTitle}" style="font-weight: 700;">Выбрать</button>
                  ` : `
                    <button type="button" class="btn btn-xs btn-primary btn-buy-custom" data-type="title" data-id="${t.text}" data-name="${t.text}" data-price="${titlePrice(t)}" data-icon="${t.icon}" style="font-weight: 700; white-space: nowrap;">
                      Купить (${titlePrice(t)} ⭐)
                    </button>
                  `}
                </div>
              `;
            };
            const { festive, regular } = splitFestive(store.getTitlesCatalog(), t => !isStudent || unlockedTitles.some(ut => ut.includes(t.text)));
            const grid = (list) => `<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: var(--space-3);">${list.map(titleCard).join('')}</div>`;
            return `${festive.length ? `<div class="ny-shop-head">🎄 Новогодние титулы ${NY_NOTE}</div>${grid(festive)}<div class="ny-shop-head is-regular">👑 Обычные титулы</div>` : ''}${grid(regular)}`;
          })()}

          <!-- Secret Titles Information Box -->
          <div style="margin-top: var(--space-5); background: linear-gradient(135deg, rgba(245, 158, 11, 0.1) 0%, rgba(217, 119, 6, 0.15) 100%); border: 1.5px solid #f59e0b; padding: var(--space-4); border-radius: var(--radius-xl);">
            <div style="display: flex; align-items: center; gap: 10px;">
              <span style="font-size: 1.8rem;">🔒</span>
              <div>
                <div style="font-weight: 800; font-size: 0.95rem; color: #b45309;">
                  Секретные титулы не продаются за баллы!
                </div>
                <div style="font-size: 0.8rem; color: #92400e; margin-top: 2px;">
                  ${SECRET_TITLES.length} секретных титулов можно открыть только за победные серии (3 победы 10/10 подряд) и особые достижения в 9 интерактивных мини-играх. Проверяйте свои силы в разделе «🎮 Мини-игры»!
                </div>
              </div>
            </div>
          </div>
        `}
      </div>
    `;
  },

  // -------------------------------------------------------------
  // TAB 2: STAFF (School Merchandise & Physical Goods)
  // -------------------------------------------------------------
  // -------------------------------------------------------------
  // TAB: STREAK (daily mini-game streak items). Items are listed in STREAK_SHOP_ITEMS so new ones
  // (e.g. things for a streak pet) can be added later in one place.
  // -------------------------------------------------------------
  renderStreakTab(student, isStudent) {
    const items = [
      { id: 'streak_freeze', icon: '❄️', name: 'Заморозка серии', price: GAME_RULES.FREEZE_PRICE,
        desc: `Если пропустить день, заморозка сработает сама: серия и недельный лимит игр не упадут. Можно хранить до ${GAME_RULES.MAX_FREEZES} штук.` }
    ];
    if (isStudent && student) {
      const g = store.getStudentGameProgress(student.id);
      const prog = { freezes: store.getStreakFreezes(student.id) };
      const frozen = (store.getStudentById(student.id)?.gameLedger?.frozen) || [];
      return `
        <div class="card" style="padding: var(--space-5); margin-bottom: var(--space-4); background: linear-gradient(135deg, #0c4a6e, #1e3a8a); color:#fff; border:none;">
          <div style="display:flex; gap:24px; flex-wrap:wrap; align-items:center;">
            <div><div style="font-size:0.8rem; color:#bae6fd;">Твоя серия</div><div style="font-size:2rem; font-weight:800;">🔥 ${g.dailyStreak || 0} дн.</div></div>
            <div><div style="font-size:0.8rem; color:#bae6fd;">Заморозки</div><div style="font-size:2rem; font-weight:800;">${'❄️'.repeat(prog.freezes) || '—'} <span style="font-size:1rem; color:#bae6fd;">${prog.freezes} из ${GAME_RULES.MAX_FREEZES}</span></div></div>
            <div><div style="font-size:0.8rem; color:#bae6fd;">Недельный лимит игр</div><div style="font-size:2rem; font-weight:800;">${g.weeklyLimit} ⭐</div></div>
          </div>
          ${frozen.length ? `<div style="margin-top:10px; font-size:0.8rem; color:#e0f2fe;">❄️ Заморозка спасла серию: ${frozen.slice(-5).map(d => d.slice(8, 10) + '.' + d.slice(5, 7)).join(', ')}</div>` : ''}
        </div>
        <div style="display:grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); gap: var(--space-3);">
          ${items.map(it => {
            const full = it.id === 'streak_freeze' && prog.freezes >= GAME_RULES.MAX_FREEZES;
            return `
              <div class="card" style="padding: var(--space-4); border:1.5px solid #7dd3fc; border-radius: var(--radius-lg);">
                <div style="font-size:2rem;">${it.icon}</div>
                <div style="font-weight:800; font-size:1rem; margin-top:4px;">${it.name}</div>
                <div class="text-xs text-muted" style="margin:6px 0 12px;">${it.desc}</div>
                <button type="button" class="btn btn-sm btn-primary btn-buy-streak" data-id="${it.id}" ${full ? 'disabled' : ''}>${full ? `У тебя уже ${GAME_RULES.MAX_FREEZES} из ${GAME_RULES.MAX_FREEZES}` : `Купить за ${it.price} ⭐`}</button>
              </div>`;
          }).join('')}
        </div>
        <div class="text-xs text-muted" style="margin-top: var(--space-4);">🔜 Скоро в этом разделе появятся новые товары для серии.</div>`;
    }
    // Teachers / admin: give a freeze (e.g. the student was ill) and see recent freezes
    const students = store.getStudents({ status: 'active' });
    const recent = (store.state.purchases || []).filter(p => p.type === 'streak_freeze').slice(0, 15);
    return `
      <div class="card" style="padding: var(--space-5); margin-bottom: var(--space-4);">
        <h3 class="card-title">❄️ Подарить заморозку серии</h3>
        <p class="text-xs text-muted" style="margin:4px 0 12px;">Например, если ученик заболел: пропущенные дни не сломают его серию и лимит игр. Ученик может хранить до ${GAME_RULES.MAX_FREEZES} заморозок; ученики могут и сами купить её в магазине за ${GAME_RULES.FREEZE_PRICE} ⭐. Победитель рейтинга группы за месяц получает заморозку автоматически.</p>
        <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
          <select id="streak-gift-student" class="form-control" style="min-width:220px; flex:1;">
            ${students.map(s => `<option value="${s.id}">${s.fullName} (❄️ ${store.getStreakFreezes(s.id)})</option>`).join('')}
          </select>
          <input id="streak-gift-reason" class="form-control" placeholder="Причина (например: болел)" style="flex:1; min-width:180px;">
          <button type="button" class="btn btn-primary btn-streak-gift">❄️ Подарить</button>
        </div>
      </div>
      <div class="card" style="padding: var(--space-4);">
        <h3 class="card-title" style="margin-bottom:8px;">Последние заморозки</h3>
        ${recent.length ? `<ul class="att-absences">${recent.map(p => `<li><strong>${p.studentName || ''}</strong> — ${p.price ? `купил(а) за ${p.price} ⭐` : (p.reason || 'подарок')} · ${new Date(p.date).toLocaleDateString('ru-RU')}</li>`).join('')}</ul>` : '<div class="text-muted text-sm">Пока нет.</div>'}
      </div>`;
  },

  renderStaffTab(student, isStudent, isAdmin, isTeacher) {
    const items = store.getShopItems();

    return `
      <div>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--space-4); flex-wrap: wrap; gap: 10px;">
          <div>
            <h3 style="margin: 0; font-size: 1.2rem; color: var(--color-text-main);">
              🎒 Школьные товары, мерч и сертификаты (Stuff)
            </h3>
            <p style="margin: 2px 0 0 0; font-size: var(--font-size-xs); color: var(--color-text-muted);">
              Реальные сувениры и полезные подарки от школы за учебные достижения
            </p>
          </div>

          ${isAdmin ? `
            <button type="button" class="btn btn-primary" id="btn-add-staff-item" style="font-weight: 700;">
              ➕ Добавить товар Stuff
            </button>
          ` : ''}
        </div>

        ${items.length === 0 ? `
          <div class="empty-state">
            <div class="empty-state-icon">🎒</div>
            <div class="empty-state-title">Товары пока не добавлены</div>
            <div class="empty-state-desc">Администратор скоро пополнит ассортимент школьных сувениров и мерча.</div>
          </div>
        ` : `
          <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: var(--space-5);">
            ${items.map(item => {
              const d = staffItemDiscount(item);
              const finalPrice = staffItemPrice(item);
              const oos = !!item.outOfStock;
              return `
              <div class="card staff-item-card ${oos ? 'is-oos' : ''}" style="padding: 0; overflow: hidden; border: 1.5px solid var(--color-border); border-radius: var(--radius-xl); display: flex; flex-direction: column; justify-content: space-between; background: var(--color-bg-card); box-shadow: var(--shadow-sm);">
                <div style="width: 100%; height: 180px; background: #f1f5f9; overflow: hidden; position: relative;">
                  <img class="staff-item-photo" src="${item.photoUrl}" alt="${item.name}" style="width: 100%; height: 100%; object-fit: cover; display: block;" onerror="this.src='https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=400&auto=format&fit=crop&q=80'" />
                  ${d ? `<div class="staff-sale-badge">−${d}%</div>` : ''}
                  ${oos ? '<div class="staff-oos-badge">Нет в наличии</div>' : ''}
                  <div class="staff-price-badge" style="position: absolute; top: 10px; right: 10px; background: rgba(0,0,0,0.75); color: #fef08a; padding: 4px 10px; border-radius: var(--radius-full); font-weight: 800; font-size: 0.85rem; backdrop-filter: blur(4px);">
                    ${d ? `<s class="staff-old-price">${item.price}</s> ` : ''}⭐ ${finalPrice} баллов
                  </div>
                </div>

                <div style="padding: var(--space-4); display: flex; flex-direction: column; flex-grow: 1; justify-content: space-between;">
                  <div>
                    <h4 style="margin: 0 0 6px 0; font-size: 1.05rem; font-weight: 800; color: var(--color-text-main);">${item.name}</h4>
                    <p style="margin: 0; font-size: 0.8rem; color: var(--color-text-muted); line-height: 1.4;">${item.description || 'Школьный сувенир Step Up English'}</p>
                    ${!isStudent && /^https?:\/\//i.test(item.buyUrl || '') ? `
                      <a class="staff-buy-link" href="${item.buyUrl.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer" title="Видят только учителя и админ">🔗 Где купить</a>
                    ` : ''}
                  </div>

                  <div style="margin-top: var(--space-4); padding-top: var(--space-3); border-top: 1px solid var(--color-border-subtle); display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                    ${isStudent ? (oos ? `
                      <button type="button" class="btn btn-secondary" disabled style="width: 100%; font-weight: 700;">
                        🚫 Нет в наличии
                      </button>
                    ` : `
                      <button type="button" class="btn btn-primary btn-order-staff" data-id="${item.id}" data-name="${item.name}" data-price="${finalPrice}" data-photo="${item.photoUrl}" style="width: 100%; font-weight: 700;">
                        Заказать за ${d ? `<s class="staff-old-price-btn">${item.price}</s> ` : ''}${finalPrice} ⭐
                      </button>
                    `) : `
                      <div style="display: flex; gap: 6px; width: 100%; flex-wrap: wrap;">
                        ${isAdmin ? `
                          <button type="button" class="btn btn-secondary btn-sm btn-edit-staff" data-id="${item.id}" style="flex: 1; font-weight: 700;">
                            ✏️ Изменить
                          </button>
                          <button type="button" class="btn btn-ghost btn-sm btn-toggle-oos" data-id="${item.id}" title="${oos ? 'Снова продавать' : 'Пометить «Отсутствует»: дети не смогут купить'}">
                            ${oos ? '✅ В наличии' : '🚫 Отсутствует'}
                          </button>
                          <button type="button" class="btn btn-ghost btn-sm btn-delete-staff" data-id="${item.id}" style="color: var(--color-danger);" title="Удалить товар">
                            🗑️
                          </button>
                        ` : `
                          <span style="font-size: 0.8rem; color: var(--color-text-muted); font-weight: 600;">${oos ? '🚫 Сейчас нет в наличии' : 'Доступно для заказа учениками'}</span>
                        `}
                      </div>
                    `}
                  </div>
                </div>
              </div>
            `;
            }).join('')}
          </div>
        `}
      </div>
    `;
  },

  // -------------------------------------------------------------
  // ADMIN: ORDER CALCULATOR (weekly bulk purchase of school goods)
  // -------------------------------------------------------------
  /** Start / end of the calculator's period: this week from Monday, last week, this month or all time */
  calcRange(period, now = new Date()) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const monday = new Date(day); monday.setDate(day.getDate() - ((day.getDay() + 6) % 7));
    if (period === 'week') return { from: monday, to: null };
    if (period === 'lastweek') { const from = new Date(monday); from.setDate(monday.getDate() - 7); return { from, to: monday }; }
    if (period === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: null };
    return { from: null, to: null };
  },

  /**
   * Not cancelled orders of school goods for the period, by item: [{ id, name, item, qty, full, paid, units, students }].
   * 1 ⭐ = 1 ₸: the school spends the full price of an item (full), the student pays it minus the discount (paid).
   */
  orderSummary(period) {
    const { from, to } = this.calcRange(period);
    const rows = new Map();
    (store.state.purchases || []).forEach(p => {
      if (p.type !== 'staff' || p.status === 'cancelled') return;
      if (period === 'toorder' && (p.orderedAt || p.issuedAt)) return;
      const t = new Date(p.date);
      if (from && t < from) return;
      if (to && t >= to) return;
      const item = store.getShopItemById(p.itemId);
      const key = p.itemId || p.itemName;
      if (!rows.has(key)) rows.set(key, { id: p.itemId, name: item?.name || p.itemName || 'Товар', item, qty: 0, full: 0, paid: 0, units: new Set(), students: [], ids: [] });
      const r = rows.get(key);
      const paid = Number(p.price) || 0;
      const full = Number(p.fullPrice) || paid; // orders before discounts were paid in full
      r.qty += 1;
      r.full += full;
      r.paid += paid;
      r.units.add(full);
      r.ids.push(p.id);
      r.students.push(p.studentName || '');
    });
    return [...rows.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, 'ru'));
  },

  renderOrderCalculator(esc) {
    const period = this.calcPeriod || 'toorder';
    const rows = this.orderSummary(period);
    const money = (n) => `${Math.round(n).toLocaleString('ru-RU')} ₸`;
    const totalQty = rows.reduce((s, r) => s + r.qty, 0);
    const totalFull = rows.reduce((s, r) => s + r.full, 0);
    const totalPaid = rows.reduce((s, r) => s + r.paid, 0);
    const periods = [['toorder', '🛍 Ещё не заказано'], ['week', 'Эта неделя'], ['lastweek', 'Прошлая неделя'], ['month', 'Этот месяц'], ['all', 'Всё время']];
    const { from, to } = this.calcRange(period);
    const fmt = (d) => d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
    const rangeText = from ? `${fmt(from)} – ${fmt(to ? new Date(to.getTime() - 86400000) : new Date())}` : 'за всё время';

    return `
      <div class="order-calc">
        <div class="order-calc-head">
          <div>
            <div class="order-calc-title">🧮 Калькулятор закупки</div>
            <div class="order-calc-sub">${period === 'toorder' ? 'Покупки мерча всех групп, которые ещё не заказаны' : `Покупки мерча всех групп ${rangeText}, без отменённых`} · 1 ⭐ = 1 ₸</div>
          </div>
          <select id="calc-period" class="form-control">
            ${periods.map(([k, label]) => `<option value="${k}" ${k === period ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>
        ${rows.length ? `
          <div class="order-calc-list">
            ${rows.map(r => `
              <div class="order-calc-row">
                <div class="order-calc-name">
                  <b>${esc(r.name)}</b>${r.item?.buyUrl ? ` <a class="staff-buy-link" href="${esc(r.item.buyUrl)}" target="_blank" rel="noopener noreferrer">🔗</a>` : ''}
                  <div class="order-calc-who">${esc(r.students.join(', '))}</div>
                </div>
                <div class="order-calc-qty">${r.qty} шт</div>
                <div class="order-calc-cost">${r.units.size === 1 ? `по ${money([...r.units][0])}` : 'цена менялась'}${r.paid < r.full ? ` · дети заплатили ⭐ ${r.paid}` : ''}</div>
                <div class="order-calc-sum">${money(r.full)}</div>
              </div>
            `).join('')}
          </div>
          <div class="order-calc-total">
            <div>Всего: <b>${totalQty} шт</b></div>
            <div class="order-calc-money">Расход: <b>${money(totalFull)}</b></div>
          </div>
          ${totalPaid < totalFull ? `<div class="order-calc-note">Дети заплатили баллами ⭐ ${totalPaid}, скидки — ${money(totalFull - totalPaid)}</div>` : ''}
          <div class="order-calc-actions">
            <button type="button" class="btn btn-sm btn-secondary" id="calc-copy">📋 Скопировать список закупки</button>
            ${period === 'toorder' ? `<button type="button" class="btn btn-sm btn-order-purchase is-order" id="calc-mark-ordered">🛒 Заказали всё из списка</button>` : ''}
          </div>
        ` : `<div class="order-calc-empty">${period === 'toorder' ? 'Всё уже заказано 👍' : 'За этот период заказов мерча нет.'}</div>`}
      </div>`;
  },

  // -------------------------------------------------------------
  // TAB 3: PURCHASES & REFUNDING
  // -------------------------------------------------------------
  renderPurchasesTab(student, isStudent, isTeacher, isAdmin) {
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const CATEGORY_TYPES = { staff: ['staff'], looks: ['avatar', 'frame', 'title'], freeze: ['streak_freeze'] };
    let purchases = store.getPurchases(isStudent ? { studentId: student?.id } : {});

    // Staff: what kind of purchases and which group — by default the merch of the group that has a lesson right now
    let filtersHtml = '';
    if (!isStudent) {
      const all = purchases;
      const lessonNow = store.getLessonNow();
      const groups = store.getGroups();
      if (this.purchaseGroup === 'live' && !lessonNow) this.purchaseGroup = 'all';
      if (this.purchaseGroup === undefined) this.purchaseGroup = lessonNow ? 'live' : 'all';
      const groupIds = this.purchaseGroup === 'live' ? lessonNow.groupIds
        : this.purchaseGroup === 'all' ? null : [this.purchaseGroup];
      const words = String(this.purchaseSearch || '').toLowerCase().replace(/ё/g, 'е').split(/\s+/).filter(Boolean);
      const byGroupAndName = all.filter(p => {
        if (groupIds) {
          const gid = store.getStudentById(p.studentId)?.groupId || p.groupId;
          if (!groupIds.includes(gid)) return false;
        }
        if (!words.length) return true;
        const text = `${p.studentName || ''} ${p.itemName || ''}`.toLowerCase().replace(/ё/g, 'е');
        return words.every(w => text.includes(w));
      });
      const countOf = (cat) => byGroupAndName.filter(p => cat === 'all' || CATEGORY_TYPES[cat].includes(p.type)).length;
      purchases = byGroupAndName.filter(p => this.purchaseCategory === 'all' || CATEGORY_TYPES[this.purchaseCategory].includes(p.type));
      // Merch has no stock: "Купили" — the school still has to order it, "Заказали" — ordered online, waiting to be handed out,
      // "Выдали" — handed out (cancelled orders are only under "Все")
      const STAGE = {
        new: (p) => p.status !== 'cancelled' && !p.issuedAt && !p.orderedAt,
        ordered: (p) => p.status !== 'cancelled' && !p.issuedAt && !!p.orderedAt,
        issued: (p) => !!p.issuedAt
      };
      if (!STAGE[this.purchaseIssue]) this.purchaseIssue = 'new';
      const merch = purchases;
      if (this.purchaseCategory === 'staff') {
        purchases = merch.filter(STAGE[this.purchaseIssue]);
        if (this.purchaseIssue === 'issued') purchases.sort((a, b) => String(b.issuedAt).localeCompare(String(a.issuedAt)));
        if (this.purchaseIssue === 'ordered') purchases.sort((a, b) => String(a.orderedAt).localeCompare(String(b.orderedAt)));
      }
      const issueTab = (key, label, n) => `<button type="button" class="purchase-issue-tab ${this.purchaseIssue === key ? 'is-on' : ''}" data-issue="${key}">${label} <span class="purchase-cat-count">${n}</span></button>`;
      const issueHtml = this.purchaseCategory === 'staff' ? `
        <div class="purchase-issue-tabs" role="tablist">
          ${issueTab('new', '🛍 Купили', merch.filter(STAGE.new).length)}
          ${issueTab('ordered', '🛒 Заказали', merch.filter(STAGE.ordered).length)}
          ${issueTab('issued', '🎁 Выдали', merch.filter(STAGE.issued).length)}
        </div>` : '';
      const liveNames = lessonNow ? lessonNow.groupIds.map(id => store.getGroupById(id)?.name).filter(Boolean).join(' + ') : '';
      const chip = (cat, label) => `<button type="button" class="btn btn-sm ${this.purchaseCategory === cat ? 'btn-primary' : 'btn-ghost'} purchase-cat" data-cat="${cat}">${label} <span class="purchase-cat-count">${countOf(cat)}</span></button>`;
      filtersHtml = `
        <div class="purchase-filters">
          <div class="purchase-cats">
            ${chip('staff', '🎒 Мерч и товары (Stuff)')}
            ${chip('all', 'Все')}
            ${chip('looks', '🎨 Внешний вид')}
            ${chip('freeze', '❄️ Заморозки')}
          </div>
          <div class="purchase-filter-row">
            <select id="purchase-group" class="form-control">
              ${lessonNow ? `<option value="live" ${this.purchaseGroup === 'live' ? 'selected' : ''}>🔴 Сейчас на уроке: ${esc(liveNames)}</option>` : ''}
              <option value="all" ${this.purchaseGroup === 'all' ? 'selected' : ''}>Все группы</option>
              ${groups.map(g => `<option value="${g.id}" ${this.purchaseGroup === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
            </select>
            <input type="search" id="purchase-search" class="form-control" placeholder="🔍 Ученик или товар" value="${esc(this.purchaseSearch || '')}" autocomplete="off">
          </div>
          ${issueHtml}
          ${this.purchaseGroup === 'live' ? `<div class="purchase-live-note">🔴 Идёт урок ${esc(lessonNow.time || '')}: показаны покупки учеников ${lessonNow.groupIds.length > 1 ? 'этих групп' : 'этой группы'}. Другую группу можно выбрать в списке.</div>` : ''}
        </div>`;
    }

    const calcHtml = !isStudent && isAdmin && this.purchaseCategory === 'staff' ? this.renderOrderCalculator(esc) : '';

    const typeLabel = (t) => ({ avatar: 'Эмодзи-аватар', frame: 'Рамка профиля', title: 'Титул', staff: 'Школьный товар', streak_freeze: 'Заморозка серии' }[t] || t);
    const emptyText = isStudent || !(store.state.purchases || []).length
      ? { title: 'Покупок пока нет', desc: 'Здесь будут отображаться все совершенные покупки и заказы мерча.' }
      : !isStudent && this.purchaseCategory === 'staff'
        ? ({
          new: { title: 'Всё заказано', desc: 'Новые покупки мерча появятся здесь. Заказанные в интернете — во вкладке «Заказали».' },
          ordered: { title: 'Нет заказов в пути', desc: 'Нажмите «🛒 Заказали» у покупки во вкладке «Купили», когда закажете товар.' },
          issued: { title: 'Пока ничего не выдано', desc: 'Нажмите «🎁 Выдать» у заказа во вкладке «Заказали», и он появится здесь.' }
        }[this.purchaseIssue])
        : { title: 'Ничего не найдено', desc: 'Попробуйте другую группу или категорию.' };

    return `
      <div>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--space-4); flex-wrap: wrap; gap: 10px;">
          <div>
            <h3 style="margin: 0; font-size: 1.2rem; color: var(--color-text-main);">
              📜 ${isStudent ? 'История моих покупок' : 'Все покупки учеников и управление заказами'}
            </h3>
            <p style="margin: 2px 0 0 0; font-size: var(--font-size-xs); color: var(--color-text-muted);">
              ${isStudent ? 'Отслеживайте, на что были потрачены баллы' : 'Учителя и администраторы могут отменять покупки без штрафов с мгновенным возвратом баллов ученику'}
            </p>
          </div>
        </div>
        ${filtersHtml}
        ${calcHtml}

        ${purchases.length === 0 ? `
          <div class="empty-state">
            <div class="empty-state-icon">🛍️</div>
            <div class="empty-state-title">${emptyText.title}</div>
            <div class="empty-state-desc">${emptyText.desc}</div>
          </div>
        ` : `
          <div class="card" style="padding: 0; overflow: hidden; border: 1px solid var(--color-border); border-radius: var(--radius-xl);">
            <div class="purchases-scroll">
              <table class="table purchases-table" style="margin: 0; width: 100%;">
                <thead>
                  <tr style="background: var(--color-bg-app); border-bottom: 1.5px solid var(--color-border);">
                    ${!isStudent ? '<th style="padding: 12px 16px;">Ученик</th>' : ''}
                    <th style="padding: 12px 16px;">Товар / Предмет</th>
                    <th style="padding: 12px 16px;">Категория</th>
                    <th style="padding: 12px 16px;">Стоимость</th>
                    <th style="padding: 12px 16px;">Дата покупки</th>
                    <th style="padding: 12px 16px;">Статус</th>
                    ${(!isStudent) ? '<th style="padding: 12px 16px; text-align: right;">Действия</th>' : ''}
                  </tr>
                </thead>
                <tbody>
                  ${purchases.map(p => {
                    const isCancelled = p.status === 'cancelled';
                    const groupName = store.getGroupById(store.getStudentById(p.studentId)?.groupId || p.groupId)?.name || p.groupName || 'Группа';
                    return `
                      <tr class="${isCancelled ? 'is-cancelled' : ''}" style="${isCancelled ? 'opacity: 0.6; background: rgba(0,0,0,0.02);' : ''}">
                        ${!isStudent ? `
                          <td class="purchase-student" style="padding: 12px 16px; font-weight: 700; color: var(--color-text-main);">
                            <div>${esc(p.studentName)}</div>
                            <div style="font-size: 0.72rem; color: var(--color-text-muted);">${esc(groupName)}</div>
                          </td>
                        ` : ''}
                        <td class="purchase-item" style="padding: 12px 16px;">
                          <div style="display: flex; align-items: center; gap: 8px; font-weight: 700;">
                            <span style="font-size: 1.3rem;">${p.itemIcon || '🛍️'}</span>
                            <span>${esc(p.itemName)}</span>
                          </div>
                        </td>
                        <td data-label="Категория" style="padding: 12px 16px; font-size: var(--font-size-xs); color: var(--color-text-muted);">
                          ${typeLabel(p.type)}
                        </td>
                        <td data-label="Стоимость" style="padding: 12px 16px; font-weight: 800; color: ${isCancelled ? 'var(--color-text-muted)' : '#d97706'};">
                          <span>⭐ ${p.price}${p.discount ? ` <span class="purchase-discount">−${p.discount}%</span>` : ""}</span>
                        </td>
                        <td data-label="Дата" style="padding: 12px 16px; font-size: var(--font-size-xs); color: var(--color-text-secondary);">
                          ${new Date(p.date).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td data-label="Статус" style="padding: 12px 16px;">
                          ${isCancelled ? `
                            <span class="badge badge-cancelled" style="font-size: 0.75rem;">
                              ✕ Отменено (${esc(p.cancelledBy || 'Учитель')})
                            </span>
                          ` : p.issuedAt ? `
                            <span class="badge badge-completed purchase-issued-badge" style="font-size: 0.75rem;">
                              🎁 Выдано ${new Date(p.issuedAt).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })}${!isStudent && p.issuedBy ? ` (${esc(p.issuedBy)})` : ''}
                            </span>
                          ` : p.type === 'staff' && !isStudent && !p.orderedAt ? `
                            <span class="badge purchase-new-badge" style="font-size: 0.75rem;">
                              🛍 Нужно заказать
                            </span>
                          ` : p.type === 'staff' ? `
                            <span class="badge purchase-wait-badge" style="font-size: 0.75rem;">
                              ⏳ Ждёт выдачи${!isStudent && p.orderedAt ? ` · заказано ${new Date(p.orderedAt).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })}` : ''}
                            </span>
                          ` : `
                            <span class="badge badge-completed" style="font-size: 0.75rem;">
                              ✓ Куплено
                            </span>
                          `}
                        </td>
                        ${(!isStudent) ? `
                          <td class="purchase-actions" style="padding: 12px 16px; text-align: right;">
                            ${p.type === 'staff' && !isCancelled ? (p.issuedAt ? `
                              <button type="button" class="btn btn-xs btn-ghost btn-issue-purchase" data-id="${p.id}" data-issued="0" style="font-weight: 700;">↩ Не выдано</button>
                            ` : p.orderedAt ? `
                              <button type="button" class="btn btn-xs btn-issue-purchase is-give" data-id="${p.id}" data-issued="1" style="font-weight: 700;">🎁 Выдать</button>
                              <button type="button" class="btn btn-xs btn-ghost btn-order-purchase" data-id="${p.id}" data-ordered="0" style="font-weight: 700;">↩ Не заказано</button>
                            ` : `
                              <button type="button" class="btn btn-xs btn-order-purchase is-order" data-id="${p.id}" data-ordered="1" style="font-weight: 700;">🛒 Заказали</button>
                            `) : ''}
                            ${!isCancelled && !p.issuedAt ? `
                              <button type="button" class="btn btn-xs btn-outline btn-cancel-purchase" data-id="${p.id}" data-name="${esc(p.itemName)}" data-student="${esc(p.studentName)}" data-price="${p.price}" style="color: var(--color-danger); border-color: var(--color-danger); font-weight: 700;">
                                ❌ Отменить покупку
                              </button>
                            ` : isCancelled ? `
                              <span style="font-size: 0.75rem; color: var(--color-text-muted);">Баллы возвращены</span>
                            ` : ''}
                          </td>
                        ` : ''}
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `}
      </div>
    `;
  },

  // -------------------------------------------------------------
  // EVENT BINDINGS & MODALS
  // -------------------------------------------------------------
  bindEvents(container, student, isStudent, isTeacher, isAdmin) {
    // 1. Main Tab Switching
    container.querySelectorAll('.shop-main-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab;
        this.render(container);
      });
    });

    // Purchases tab filters (staff)
    container.querySelectorAll('.purchase-cat').forEach(btn => btn.addEventListener('click', () => {
      this.purchaseCategory = btn.dataset.cat;
      this.render(container);
    }));
    // Merch orders: "Заказали" / "Выдали" and the "Выдать" button
    container.querySelectorAll('.purchase-issue-tab').forEach(btn => btn.addEventListener('click', () => {
      this.purchaseIssue = btn.dataset.issue;
      this.render(container);
    }));
    container.querySelectorAll('.btn-order-purchase').forEach(btn => btn.addEventListener('click', () => {
      const by = isTeacher ? (auth.getCurrentUser()?.name || 'Преподаватель') : 'Администратор';
      const res = store.setPurchaseOrdered(btn.dataset.id, btn.dataset.ordered === '1', by);
      if (res.success) toast.success(res.message); else toast.error(res.message);
      this.render(container);
    }));
    container.querySelectorAll('.btn-issue-purchase').forEach(btn => btn.addEventListener('click', () => {
      const by = isTeacher ? (auth.getCurrentUser()?.name || 'Преподаватель') : 'Администратор';
      const res = store.setPurchaseIssued(btn.dataset.id, btn.dataset.issued === '1', by);
      if (res.success) toast.success(res.message); else toast.error(res.message);
      this.render(container);
    }));

    // Order calculator (admin)
    container.querySelector('#calc-period')?.addEventListener('change', (e) => {
      this.calcPeriod = e.target.value;
      this.render(container);
    });
    container.querySelector('#calc-mark-ordered')?.addEventListener('click', () => {
      const rows = this.orderSummary('toorder');
      const ids = rows.flatMap(r => r.ids);
      if (!ids.length || !confirm(`Отметить заказанными ${ids.length} ${ids.length === 1 ? 'покупку' : 'покупок'}? Они перейдут во вкладку «Заказали».`)) return;
      const by = isTeacher ? (auth.getCurrentUser()?.name || 'Преподаватель') : 'Администратор';
      const res = store.setPurchaseOrdered(ids, true, by);
      if (res.success) toast.success(res.message); else toast.error(res.message);
      this.render(container);
    });
    container.querySelector('#calc-copy')?.addEventListener('click', async () => {
      const rows = this.orderSummary(this.calcPeriod || 'toorder');
      const money = (n) => `${Math.round(n).toLocaleString('ru-RU')} ₸`;
      let total = 0;
      const lines = rows.map(r => {
        total += r.full;
        const unit = r.units.size === 1 ? ` × ${money([...r.units][0])}` : '';
        return `${r.name} — ${r.qty} шт${unit} = ${money(r.full)}${r.item?.buyUrl ? ` (${r.item.buyUrl})` : ''}`;
      });
      const text = `Закупка мерча\n${lines.join('\n')}\nИтого: ${money(total)}`;
      try {
        await navigator.clipboard.writeText(text);
        toast.success('Список закупки скопирован');
      } catch {
        prompt('Скопируйте список:', text);
      }
    });

    container.querySelector('#purchase-group')?.addEventListener('change', (e) => {
      this.purchaseGroup = e.target.value;
      this.render(container);
    });
    container.querySelector('#purchase-search')?.addEventListener('change', (e) => {
      this.purchaseSearch = e.target.value;
      this.render(container);
    });

    // Streak shop
    container.querySelectorAll('.btn-buy-streak').forEach(btn => btn.addEventListener('click', () => {
      if (!student) return;
      if (!confirm(`Купить ❄️ заморозку серии за ${GAME_RULES.FREEZE_PRICE} ⭐?\nОна сработает сама, если ты пропустишь день.`)) return;
      const res = store.makePurchase(student.id, { type: 'streak_freeze' });
      if (res.success) toast.success('❄️ Заморозка куплена!'); else toast.error(res.message);
      setTimeout(() => this.render(container), 1200);
      this.render(container);
    }));
    container.querySelector('.btn-streak-gift')?.addEventListener('click', () => {
      const sid = container.querySelector('#streak-gift-student')?.value;
      const reason = container.querySelector('#streak-gift-reason')?.value.trim() || 'Подарок преподавателя';
      const res = store.grantStreakFreeze(sid, reason);
      if (res.success) toast.success(res.message); else toast.error(res.message);
      setTimeout(() => this.render(container), 1200);
    });

    // Titles management (teachers / admin)
    const openTitleForm = (t = null) => {
      modal.open({
        title: t ? 'Изменить титул' : 'Новый титул',
        bodyHtml: `
          <form id="form-title-edit" style="display:flex; flex-direction:column; gap:10px;">
            <div class="form-group" style="margin:0;"><label class="form-label">Значок (эмодзи)</label><input name="icon" class="form-control" value="${t ? t.icon : '🏷️'}" maxlength="16" required></div>
            <div class="form-group" style="margin:0;"><label class="form-label">Название</label><input name="text" class="form-control" value="${t ? t.text.replace(/"/g, '&quot;') : ''}" maxlength="60" required></div>
            <div class="form-group" style="margin:0;"><label class="form-label">Цена, ⭐</label><input name="price" type="number" min="0" step="10" class="form-control" value="${t ? (t.price ?? 150) : 150}" required></div>
            <label style="display:flex; align-items:center; gap:8px; margin:0; cursor:pointer;"><input type="checkbox" name="festive" ${t?.festive ? 'checked' : ''} style="width:16px; height:16px;"> 🎄 Новогодний: продаётся, пока включено новогоднее оформление</label>
            ${t ? '<div class="form-hint">Если поменять название или значок, он поменяется и у учеников, которые уже купили этот титул.</div>' : ''}
          </form>`,
        footerHtml: `<button type="button" class="btn btn-secondary" onclick="document.getElementById('main-modal').close()">Отмена</button><button type="submit" form="form-title-edit" class="btn btn-primary">Сохранить</button>`,
        onOpen: () => {
          document.getElementById('form-title-edit')?.addEventListener('submit', (e) => {
            e.preventDefault();
            const fd = new FormData(e.target);
            const res = store.saveTitle({ id: t ? t.id : null, text: fd.get('text'), icon: fd.get('icon'), price: fd.get('price'), festive: fd.has('festive') });
            if (!res.success) { toast.error(res.message); return; }
            modal.close();
            toast.success('Титул сохранён');
            this.render(container);
          });
        }
      });
    };
    container.querySelector('.btn-title-new')?.addEventListener('click', () => openTitleForm());
    container.querySelectorAll('.btn-title-edit').forEach(btn => btn.addEventListener('click', () => {
      openTitleForm(store.getTitlesCatalog().find(x => x.id === btn.dataset.id));
    }));
    container.querySelectorAll('.btn-title-delete').forEach(btn => btn.addEventListener('click', () => {
      const t = store.getTitlesCatalog().find(x => x.id === btn.dataset.id);
      if (!t || !confirm(`Убрать титул «${t.text}» из магазина?\nУ учеников, которые его уже купили, он останется.`)) return;
      store.deleteTitle(t.id);
      toast.info('Титул убран из магазина');
      this.render(container);
    }));

    // 2. Sub-tab Switching for Customization
    container.querySelectorAll('.sub-custom-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        this.subCustomTab = btn.dataset.sub;
        this.render(container);
      });
    });

    // 3. Buying Customization Item
    container.querySelectorAll('.btn-buy-custom').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!student) return;
        const type = btn.dataset.type;
        const itemId = btn.dataset.id;
        const name = btn.dataset.name;
        const price = Number(btn.dataset.price);
        const icon = btn.dataset.icon;

        // Preview on the student's own avatar first: price, balance and "equip now"
        openPurchasePreview(student, { type, id: itemId, name, price, icon }, (equipNow) => {
          const res = store.makePurchase(student.id, {
            type,
            id: itemId,
            name,
            price,
            icon,
            value: itemId,
            text: name
          });

          if (res.success) {
            toast.success(res.message);
            if (equipNow) {
              if (type === 'avatar') store.updateStudentCustomization(student.id, { avatarUrl: itemId });
              else if (type === 'frame') store.updateStudentCustomization(student.id, { avatarFrame: itemId });
              else if (type === 'title') store.updateStudentCustomization(student.id, { studentTitle: `${icon} ${name}` });
              toast.success('Предмет установлен в профиле! ✨');
            }
            this.render(container);
          } else {
            toast.error(res.message);
          }
        });
      });
    });

    // 4. Equip Customization Item
    container.querySelectorAll('.btn-equip-custom').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!student) return;
        const type = btn.dataset.type;
        const itemId = btn.dataset.id;

        if (type === 'avatar') {
          store.updateStudentCustomization(student.id, { avatarUrl: itemId });
          toast.success(`Аватар ${itemId} надет!`);
        } else if (type === 'frame') {
          store.updateStudentCustomization(student.id, { avatarFrame: itemId });
          toast.success('Рамка профиля обновлена!');
        } else if (type === 'title') {
          store.updateStudentCustomization(student.id, { studentTitle: itemId });
          toast.success('Титул установлен!');
        }
        this.render(container);
      });
    });

    // 5. Order Staff Merchandise Item
    container.querySelectorAll('.btn-order-staff').forEach(btn => {
      btn.addEventListener('click', () => {
        if (!student) return;
        const itemId = btn.dataset.id;
        const name = btn.dataset.name;
        const price = Number(btn.dataset.price);
        const photo = btn.dataset.photo;

        const currentBal = student.totalPoints || 0;
        if (currentBal < price) {
          toast.error(`Недостаточно баллов! Стоимость: ${price} ⭐. На балансе: ${currentBal} ⭐.`);
          return;
        }

        if (confirm(`Оформить заказ на «${name}» за ${price} ⭐?
Баллы спишутся с баланса, а учитель и администрация увидят ваш заказ.`)) {
          const res = store.makePurchase(student.id, {
            type: 'staff',
            id: itemId,
            name,
            price,
            photoUrl: photo,
            icon: '🎒'
          });

          if (res.success) {
            toast.success(`Заказ на «${name}» успешно оформлен! 🎉`);
            this.render(container);
          } else {
            toast.error(res.message);
          }
        }
      });
    });

    // 6. Admin Add Staff Item
    container.querySelector('#btn-add-staff-item')?.addEventListener('click', () => {
      this.openStaffModal(container);
    });

    // 7. Admin Edit Staff Item
    container.querySelectorAll('.btn-edit-staff').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const item = store.getShopItemById(id);
        if (item) {
          this.openStaffModal(container, item);
        }
      });
    });

    // 7b. Admin: "Отсутствует" on / off right on the card
    container.querySelectorAll('.btn-toggle-oos').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = store.getShopItemById(btn.dataset.id);
        if (!item) return;
        const oos = !item.outOfStock;
        store.updateShopItem(item.id, { outOfStock: oos });
        toast.success(oos ? `«${item.name}» помечен «Отсутствует»` : `«${item.name}» снова в продаже`);
        this.render(container);
      });
    });

    // 8. Admin Delete Staff Item
    container.querySelectorAll('.btn-delete-staff').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        if (confirm('Вы уверены, что хотите удалить этот товар из магазина Stuff?')) {
          store.deleteShopItem(id);
          toast.success('Товар удален из каталога');
          this.render(container);
        }
      });
    });

    // 9. Cancel Purchase (Teachers & Admin)
    container.querySelectorAll('.btn-cancel-purchase').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        const name = btn.dataset.name;
        const studentName = btn.dataset.student;
        const price = btn.dataset.price;

        const cancelledByName = isTeacher ? (auth.getCurrentUser()?.name || 'Преподаватель') : 'Администратор';

        if (confirm(`Отменить покупку «${name}» ученика ${studentName}?
Баллы (${price} ⭐) будут БЕЗ ШТРАФА возвращены на баланс ученика, а предмет снят/заблокирован.`)) {
          const res = store.cancelPurchase(id, cancelledByName);
          if (res.success) {
            toast.success(res.message);
            this.render(container);
          } else {
            toast.error(res.message);
          }
        }
      });
    });
  },

  // -------------------------------------------------------------
  // MODAL: ADD / EDIT STAFF ITEM
  // -------------------------------------------------------------
  // MODAL: ADD / EDIT STAFF ITEM (DIRECT COMPUTER PHOTO UPLOAD)
  // -------------------------------------------------------------
  openStaffModal(container, existingItem = null) {
    const isEdit = !!existingItem;

    let photoUrl = existingItem?.photoUrl || 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=400&auto=format&fit=crop&q=80';

    const bodyHtml = `
      <form id="form-staff-item">
        <div class="form-group">
          <label class="form-label">Название товара / подарка <span class="required">*</span></label>
          <input type="text" name="name" class="form-control" value="${existingItem?.name || ''}" placeholder="например, Фирменная кружка Step Up English" required />
        </div>

        <div class="form-group">
          <label class="form-label">Стоимость в баллах (⭐) <span class="required">*</span></label>
          <input type="number" name="price" class="form-control" value="${existingItem?.price || 200}" min="1" required />
        </div>

        <div class="form-group">
          <label class="form-label">Скидка</label>
          <div class="discount-chips">
            ${[0, 10, 20, 30, 40, 50, 90].map(d => `<button type="button" class="btn btn-xs discount-chip ${staffItemDiscount(existingItem) === d ? 'is-on' : ''}" data-d="${d}">${d ? '−' + d + '%' : 'Без скидки'}</button>`).join('')}
            <label class="discount-own">своя: <input type="number" name="discount" class="form-control" value="${staffItemDiscount(existingItem)}" min="0" max="99" step="1" inputmode="numeric" /> %</label>
          </div>
          <div class="discount-result" id="staff-discount-result"></div>
        </div>

        <label class="staff-oos-toggle">
          <input type="checkbox" name="outOfStock" ${existingItem?.outOfStock ? 'checked' : ''} />
          <span>🚫 <b>Отсутствует</b> — дети видят товар, но купить не могут</span>
        </label>

        <div class="form-group">
          <label class="form-label">Описание товара</label>
          <textarea name="description" class="form-control" rows="3" placeholder="Укажите размер, цвет, детали или свойства товара">${existingItem?.description || ''}</textarea>
        </div>

        <div class="form-group staff-buy-url-group">
          <label class="form-label">🔒 Ссылка, где купить <span class="staff-only-hint">видят только учителя и админ</span></label>
          <input type="url" name="buyUrl" class="form-control" value="${existingItem?.buyUrl || ''}" placeholder="https://… (магазин, где этот товар дешевле)" inputmode="url" autocomplete="off" />
        </div>

        <div class="form-group">
          <label class="form-label">Фотография товара (загрузка с компьютера)</label>
          <div style="display: flex; gap: 14px; align-items: flex-start; margin-bottom: 8px; flex-wrap: wrap;">
            <!-- Live Preview -->
            <div style="width: 95px; height: 95px; border-radius: var(--radius-lg); overflow: hidden; background: #f8fafc; border: 2px solid var(--color-border); flex-shrink: 0; box-shadow: var(--shadow-sm); display: flex; align-items: center; justify-content: center;">
              <img id="staff-modal-preview" src="${photoUrl}" alt="Предпросмотр" style="width: 100%; height: 100%; object-fit: cover; display: block;" onerror="this.src='https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=400&auto=format&fit=crop&q=80'" />
            </div>

            <!-- Upload Dropzone & Controls -->
            <div style="flex: 1; min-width: 230px;">
              <!-- Native Label Dropzone (clicking anywhere natively opens file dialog) -->
              <label for="staff-photo-file" id="staff-photo-dropzone" style="display: flex; flex-direction: column; align-items: center; justify-content: center; border: 2px dashed var(--color-primary-400); border-radius: var(--radius-lg); padding: 14px 12px; text-align: center; cursor: pointer; background: var(--color-bg-app); transition: all 0.2s ease; user-select: none;">
                <div id="staff-dropzone-content">
                  <div style="font-size: 1.6rem; margin-bottom: 4px;">📷</div>
                  <div style="font-size: var(--font-size-sm); font-weight: 700; color: var(--color-primary-700);">
                    Нажмите для выбора фото с компьютера
                  </div>
                  <div style="font-size: 0.75rem; color: var(--color-text-muted); margin-top: 2px;">
                    или перетащите картинку сюда (PNG, JPG, WEBP, GIF)
                  </div>
                  <div style="margin-top: 8px;">
                    <span class="btn btn-sm btn-primary" style="font-size: 0.78rem; pointer-events: none; padding: 4px 14px; font-weight: 700;">
                      📁 Выбрать фото с компьютера
                    </span>
                  </div>
                </div>
                <input type="file" id="staff-photo-file" accept="image/png,image/jpeg,image/jpg,image/webp,image/gif,image/svg+xml,image/*" style="position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); border: 0; opacity: 0;" />
              </label>

              <div id="staff-photo-status" style="font-size: var(--font-size-xs); color: var(--color-success); font-weight: 700; margin-top: 8px; display: none; padding: 4px 8px; background: rgba(34, 197, 94, 0.1); border-radius: var(--radius-sm); border: 1px solid rgba(34, 197, 94, 0.25);">
                ✓ Фото успешно выбрано и загружено
              </div>

              <!-- Collapsible option for internet links -->
              <div style="margin-top: 8px;">
                <a href="javascript:void(0)" id="btn-toggle-photo-url" style="font-size: 0.75rem; color: var(--color-text-muted); text-decoration: underline;">
                  🔗 Или вставить ссылку из интернета
                </a>
                <div id="staff-photo-url-wrap" style="display: none; margin-top: 6px;">
                  <input type="text" id="staff-photo-url" class="form-control form-control-sm" placeholder="например, https://example.com/photo.jpg" value="${photoUrl.startsWith('http') ? photoUrl : ''}" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>
    `;

    const footerHtml = `
      <button type="button" class="btn btn-secondary" onclick="document.getElementById('main-modal').close()">Отмена</button>
      <button type="submit" form="form-staff-item" id="btn-save-staff-item" class="btn btn-primary" style="font-weight: 700;">
        ${isEdit ? 'Сохранить изменения' : 'Добавить в магазин'}
      </button>
    `;

    modal.open({
      title: isEdit ? '✏️ Редактировать товар Stuff' : '➕ Добавить товар Stuff в магазин',
      bodyHtml,
      footerHtml,
      onOpen: () => {
        const fileInput = document.getElementById('staff-photo-file');
        const dropzone = document.getElementById('staff-photo-dropzone');
        const dropContent = document.getElementById('staff-dropzone-content');
        const urlInput = document.getElementById('staff-photo-url');
        const previewImg = document.getElementById('staff-modal-preview');
        const statusEl = document.getElementById('staff-photo-status');
        const toggleLink = document.getElementById('btn-toggle-photo-url');
        const urlWrap = document.getElementById('staff-photo-url-wrap');
        const submitBtn = document.getElementById('btn-save-staff-item');

        // Toggle internet link input
        toggleLink?.addEventListener('click', (e) => {
          e.preventDefault();
          if (urlWrap) {
            const isHidden = urlWrap.style.display === 'none';
            urlWrap.style.display = isHidden ? 'block' : 'none';
            if (isHidden && urlInput) urlInput.focus();
          }
        });

        // External link manual input
        urlInput?.addEventListener('input', () => {
          const val = urlInput.value.trim();
          if (val) {
            photoUrl = val;
            if (previewImg) previewImg.src = photoUrl;
            if (statusEl) {
              statusEl.style.display = 'block';
              statusEl.textContent = '✓ Ссылка на фото указана вручную';
            }
          }
        });

        // Always reset fileInput on click so picking same file re-triggers change event
        fileInput?.addEventListener('click', () => {
          fileInput.value = '';
        });

        // Core upload handler from device
        const handleFile = async (file) => {
          if (!file) return;

          // 1. Instant local preview via FileReader
          const reader = new FileReader();
          reader.onload = (re) => {
            photoUrl = re.target.result;
            if (previewImg) previewImg.src = photoUrl;
          };
          reader.readAsDataURL(file);

          // Update Dropzone visual feedback immediately
          const sizeKb = Math.round((file.size || 0) / 1024);
          if (dropContent) {
            dropContent.innerHTML = `
              <div style="font-size: 1.5rem; margin-bottom: 2px;">✅</div>
              <div style="font-size: var(--font-size-sm); font-weight: 700; color: var(--color-success);">
                Выбрано: «${file.name}»
              </div>
              <div style="font-size: 0.75rem; color: var(--color-text-muted); margin-top: 2px;">
                Размер: ${sizeKb} КБ • Нажмите, чтобы выбрать другое фото
              </div>
            `;
          }
          if (dropzone) {
            dropzone.style.borderColor = 'var(--color-success)';
            dropzone.style.background = 'rgba(34, 197, 94, 0.08)';
          }

          if (statusEl) {
            statusEl.style.display = 'block';
            statusEl.textContent = `⏳ Сохранение фото «${file.name}»...`;
          }

          // 2. Upload file directly to backend server
          try {
            if (submitBtn) {
              submitBtn.disabled = true;
              submitBtn.textContent = '⏳ Загрузка фото...';
            }

            const uploaded = await store.uploadFileToServer(file, 'staff');
            if (uploaded && uploaded.url) {
              photoUrl = uploaded.url;
              if (previewImg) previewImg.src = photoUrl;
              if (urlInput) urlInput.value = photoUrl;
            }

            if (statusEl) {
              statusEl.style.display = 'block';
              statusEl.textContent = `✓ Фото «${file.name}» (${sizeKb} КБ) успешно загружено на сайт!`;
            }
            toast.success(`Фото «${file.name}» готово к сохранению! 📸`);
          } catch (err) {
            console.warn('Staff photo upload warning:', err);
            if (statusEl) {
              statusEl.style.display = 'block';
              statusEl.textContent = `✓ Фото «${file.name}» сохранено локально`;
            }
            toast.info(`Фото «${file.name}» готово!`);
          } finally {
            if (submitBtn) {
              submitBtn.disabled = false;
              submitBtn.textContent = isEdit ? 'Сохранить изменения' : 'Добавить в магазин';
            }
          }
        };

        // Drag and Drop support on dropzone
        dropzone?.addEventListener('dragover', (e) => {
          e.preventDefault();
          e.stopPropagation();
          dropzone.style.background = 'rgba(99, 102, 241, 0.12)';
          dropzone.style.borderColor = 'var(--color-primary-600)';
        });

        dropzone?.addEventListener('dragleave', (e) => {
          e.preventDefault();
          e.stopPropagation();
          dropzone.style.background = photoUrl.startsWith('data:') || photoUrl.startsWith('/uploads/') ? 'rgba(34, 197, 94, 0.08)' : 'var(--color-bg-app)';
          dropzone.style.borderColor = photoUrl.startsWith('data:') || photoUrl.startsWith('/uploads/') ? 'var(--color-success)' : 'var(--color-primary-400)';
        });

        dropzone?.addEventListener('drop', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const files = e.dataTransfer?.files;
          if (files && files[0]) {
            handleFile(files[0]);
          }
        });

        // File input change handler
        fileInput?.addEventListener('change', (e) => {
          const file = e.target.files?.[0];
          if (file) {
            handleFile(file);
          }
        });

        // Form Submit
        const formEl = document.getElementById('form-staff-item');

        // Discount: chips or own percent, the final price is shown right away
        const priceInput = formEl?.querySelector('[name="price"]');
        const discountInput = formEl?.querySelector('[name="discount"]');
        const resultEl = document.getElementById('staff-discount-result');
        const showDiscount = () => {
          const it = { price: priceInput?.value, discount: discountInput?.value };
          const d = staffItemDiscount(it);
          const base = Math.max(0, Math.round(Number(it.price) || 0));
          formEl.querySelectorAll('.discount-chip').forEach(c => c.classList.toggle('is-on', Number(c.dataset.d) === d));
          if (resultEl) resultEl.innerHTML = d
            ? `Цена для учеников: <s>${base} ⭐</s> → <b>${staffItemPrice(it)} ⭐</b> <span class="discount-badge">−${d}%</span>`
            : `Цена для учеников: <b>${base} ⭐</b>`;
        };
        formEl?.querySelectorAll('.discount-chip').forEach(c => c.addEventListener('click', () => { discountInput.value = c.dataset.d; showDiscount(); }));
        priceInput?.addEventListener('input', showDiscount);
        discountInput?.addEventListener('input', showDiscount);
        showDiscount();

        let saved = false;
        formEl?.addEventListener('submit', (e) => {
          e.preventDefault();
          if (saved) return;
          const formData = new FormData(formEl);

          const finalPhoto = photoUrl || 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=400&auto=format&fit=crop&q=80';

          const itemData = {
            name: (formData.get('name') || '').trim(),
            price: Math.max(1, Number(formData.get('price')) || 100),
            description: (formData.get('description') || '').trim(),
            photoUrl: finalPhoto,
            // only an http(s) address: the link is opened by staff, never "javascript:" or similar
            buyUrl: /^https?:\/\/\S+$/i.test((formData.get('buyUrl') || '').trim()) ? (formData.get('buyUrl') || '').trim() : '',
            discount: staffItemDiscount({ discount: formData.get('discount') }),
            outOfStock: formData.get('outOfStock') === 'on'
          };
          saved = true;

          if (isEdit) {
            store.updateShopItem(existingItem.id, itemData);
            toast.success('Товар Stuff успешно обновлен! ✨');
          } else {
            store.addShopItem(itemData);
            toast.success('Новый товар добавлен в магазин Stuff! 🎒');
          }

          modal.close();
          this.render(container);
        });

      }
    });
  }
};
