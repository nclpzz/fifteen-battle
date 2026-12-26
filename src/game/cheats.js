/*
 * Чит-меню для отладки (для разработчика). Отдельный модуль, никакой игровой логики не меняет:
 * всё срабатывает только по клику в выпадающем списке «🧪 Читы» (левый верхний угол).
 * Стили — минимальные инлайн, чтобы не трогать styles.css и не спорить со скином.
 */
import {
  gameState as state, runStats as run, meta, campaign,
  init, victory, startBattle, openShop, openMap, saveMeta, startNewCampaign,
} from './state.js';
import { render, updateUI, addLog, floater, renderShop } from '../ui/render.js';
import { generateMap } from './map.js';
import { depthMarkup } from '../data/balance.js';

const BOSS_NODE = { type: 'boss' };

const inBattle = () => !!state && state.phase === 'battle' && !state.gameOver;
const say = msg => addLog(`🧪 Чит: ${msg}`);

// 1) Удар по врагу на 999 урона (не убивает сам — победу добьёшь «Завершить ход» или кнопкой «Победа»)
function killEnemy(dmg = 999) {
  if (!inBattle()) { say('урон врагу доступен только в бою'); return 0; }
  const before = state.enemyHp;
  state.enemyHp = Math.max(0, before - dmg);
  floater('enemyPanel', `−${dmg}`, 'fl-crit');
  say(`${state.enemy.name}: −${dmg} HP (осталось ${state.enemyHp}). Нажми «Завершить ход» или «Победа».`);
  render(); // render сам обновляет UI и прогноз
  return before - state.enemyHp;
}

// 2) Победа сразу: награда, счётчики, трофей (draft) — как после честного боя
function winNow() {
  if (!inBattle() || state.busy) { say('победа доступна только в бою'); return false; }
  state.enemyHp = 0;
  victory();
  return true;
}

// 3) Золото
function giveGold(amount = 1000) {
  meta.gold = (meta.gold || 0) + amount;
  saveMeta();
  const goldEl = document.getElementById('goldText');
  if (goldEl) goldEl.textContent = String(meta.gold);
  if (state && state.phase === 'shop' && state.shopOpen) renderShop();
  else updateUI();
  say(`+${amount} золота (итого ${meta.gold}).`);
  return meta.gold;
}

// 4) Полное лечение (и снятие яда игрока)
function healFull() {
  if (!state) return;
  state.playerHp = state.playerMaxHp;
  state.playerPoison = { dmg: 0, turns: 0 };
  say(`HP восстановлены (${state.playerHp}/${state.playerMaxHp}), яд снят.`);
  render();
}

// 5) Сдвиги на текущий ход
function moreMoves(amount = 20) {
  if (!inBattle()) { say('сдвиги доступны только в бою'); return; }
  state.movesLeft += amount;
  say(`+${amount} сдвигов (осталось ${state.movesLeft}).`);
  render();
}

// 6) Усиление колоды до конца забега (и плиток на поле, если бой уже идёт)
function buffDeck(amount = 3) {
  if (!run.deck || !run.deck.length) { say('колода ещё не создана'); return; }
  // Заточка каждой копии отдельно (массив, параллельный run.deck)
  if (!Array.isArray(run.deckUps) || run.deckUps.length !== run.deck.length) {
    run.deckUps = run.deck.map(() => 0);
  }
  for (let i = 0; i < run.deck.length; i++) run.deckUps[i] = (run.deckUps[i] || 0) + amount;
  if (state && Array.isArray(state.grid)) {
    for (const t of state.grid) {
      if (!t) continue;
      if (t.type === 'boost') t.boost += amount; // ↑+-плитки: растёт бонус цепочки
      else t.power += amount;
    }
  }
  say(`Колода +${amount} до конца забега${inBattle() ? ' (и плитки на поле)' : ''}.`);
  render();
}

// 7) Бой с боссом текущего прогресса (run.wins)
function bossFight() {
  startBattle(BOSS_NODE);
  say(`Бой с боссом: ${state.enemy.name} (${state.enemyHp} HP, атака ${state.enemyAtk}).`);
}

// 8) Следующий акт: новая карта (цены/наценка глубины проверяются на актах 2+)
function nextAct() {
  const act = ((run.map && run.map.act) || 1) + 1;
  run.map = generateMap({ act });
  openMap();
  say(`Акт ${act}: новая карта (наценка глубины +${Math.round((depthMarkup(act) - 1) * 100)}%).`);
}

function openShopCheat() {
  openShop();
  say('лавка открыта принудительно.');
}

function openMapCheat() {
  openMap();
  say('карта открыта.');
}

function newRun() {
  init(); // новая жизнь/забег в текущей кампании (жизни не тратятся)
}

// 9) Новая кампания: жизни снова 3, забег с нуля (рекорд и звук остаются)
function newCampaign() {
  startNewCampaign();
  say(`новая кампания: жизней ${campaign.lives}, забег с нуля.`);
}

// Действия отдельным экспортом — удобно дёргать из тестов/консоли
export const cheatActions = {
  killEnemy, winNow, giveGold, healFull, moreMoves, buffDeck, bossFight, nextAct, openShopCheat, openMapCheat, newRun, newCampaign,
};

const MENU_ITEMS = [
  ['⚔️ Врагу −999 HP', () => killEnemy(999)],
  ['🏁 Победа сейчас (трофей)', () => winNow()],
  ['💰 +1000 золота', () => giveGold(1000)],
  ['❤️ Полное HP', () => healFull()],
  ['👟 +20 сдвигов', () => moreMoves(20)],
  ['🔨 Колода +3 (забег)', () => buffDeck(3)],
  ['🏪 Открыть лавку', () => openShopCheat()],
  ['🗺 Открыть карту', () => openMapCheat()],
  ['👑 Бой с боссом', () => bossFight()],
  ['⏭ Следующий акт', () => nextAct()],
  ['🔄 Новый забег', () => newRun()],
  ['🏳 Новая кампания', () => newCampaign()],
];

/* Явный режим разработки (P0.1): в обычном запуске меню «🧪 Читы» скрыто, а действия
   cheatActions остаются доступными тестам и консоли. Включить меню:
   ?dev=1 (или ?dev), либо якорь #dev в адресе страницы. */
export function isDevMode() {
  try {
    if (typeof location === 'undefined' || !location) return false;
    const search = String(location.search || '');
    const hash = String(location.hash || '');
    return /(?:^|[?&])dev(?:=(?:1|true|on))?(?:&|$)/.test(search) || /^#dev$/i.test(hash);
  } catch (e) {
    return false;
  }
}

// Выпадающее меню в левом верхнем углу (без вёрстки: <details> + обычные кнопки)
export function bindCheats() {
  if (typeof document === 'undefined' || !document.body) return null;
  if (document.getElementById('cheatMenu')) return document.getElementById('cheatMenu');

  const box = document.createElement('details');
  box.id = 'cheatMenu';
  box.style.cssText = [
    'position:fixed', 'left:8px', 'top:118px', 'z-index:120',
    'font:12px/1.3 monospace', 'color:#e9dcc0', 'background:#14121a',
    'border:1px solid #6a5a4a', 'border-radius:4px', 'padding:4px 6px', 'opacity:.94',
  ].join(';');

  const summary = document.createElement('summary');
  summary.textContent = '🧪 Читы';
  summary.style.cssText = 'cursor:pointer;user-select:none;outline:none;';
  box.appendChild(summary);

  const list = document.createElement('div');
  list.id = 'cheatList';
  list.style.cssText = 'display:flex;flex-direction:column;gap:4px;margin-top:6px;';
  MENU_ITEMS.forEach(([label, fn]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText = 'text-align:left;padding:2px 6px;cursor:pointer;font:inherit;color:#e9dcc0;background:#241c26;border:1px solid #4a3a56;border-radius:3px;';
    btn.onclick = ev => {
      ev.preventDefault();
      ev.stopPropagation();
      try { fn(); } catch (err) { say(`ошибка: ${err && err.message ? err.message : err}`); }
    };
    list.appendChild(btn);
  });
  box.appendChild(list);
  document.body.appendChild(box);
  return box;
}
