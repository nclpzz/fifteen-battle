/* ===== «Летопись»: три разовые отметки за реально исполненные события (P2) =====
   Чистые правила без DOM: отметки открываются ТОЛЬКО в момент настоящего исполнения
   (в залпе / в атаке врага), а не в прогнозе, подготовке или отмене. Хранятся отдельно от
   pyat_save и партии — своим ключом через адаптер (pyat_lore), переживают новую кампанию.
   Порядок LORE_MARKS = порядок показа в «Летописи» и приоритет цели на итогах. */

import { TILES_DEF } from '../data/tiles.js';

const TILE_TYPES = Object.fromEntries(TILES_DEF.map(t => [t.id, t.type]));

export const LORE_ORDER = ['chain', 'echo', 'block'];

export const LORE_MARKS = {
  chain: {
    id: 'chain',
    icon: '⛓',
    name: 'Двойное усиление',
    desc: 'Удар плитки верхнего ряда с непрерывной цепочкой минимум из двух ↑+.',
    needs: 'Нужны боевая плитка и две плитки ↑+ в колоде.',
    short: 'атака с цепочкой из двух ↑+',
  },
  echo: {
    id: 'echo',
    icon: '🪃',
    name: 'Эхо между бойцами',
    desc: '«Эхо» в верхнем ряду сработало, когда по бокам от него стояли две боевые плитки.',
    needs: 'Нужна плитка «Эхо» и две боевые плитки рядом с ней.',
    short: '«Эхо» с двумя боевыми соседями',
  },
  block: {
    id: 'block',
    icon: '🛡',
    name: 'Полный блок',
    desc: 'Положительный удар врага целиком погашен блоком — без оглушения, отражения, обморожения, капкана и талисмана.',
    needs: 'Нужна плитка блока (например, «Щит») и запас блока к атаке врага.',
    short: 'полный блок удара врага',
  },
};

// Пустая/битая запись → чистая структура: { opened: [...] } без дублей и лишних id.
export function normalizeLore(raw) {
  const out = [];
  const list = raw && Array.isArray(raw.opened) ? raw.opened : [];
  for (const id of list) {
    if (LORE_ORDER.includes(id) && !out.includes(id)) out.push(id);
  }
  return { opened: out };
}

export function loreHas(lore, id) {
  return !!(lore && Array.isArray(lore.opened) && lore.opened.includes(id));
}

// Открыть отметку. Возвращает true, только если она открылась впервые (дублей нет).
export function markLore(lore, id) {
  if (!lore || typeof lore !== 'object') return false;
  if (!Array.isArray(lore.opened)) lore.opened = [];
  if (!LORE_ORDER.includes(id) || lore.opened.includes(id)) return false;
  lore.opened.push(id);
  return true;
}

export function loreCount(lore) {
  return lore && Array.isArray(lore.opened) ? lore.opened.filter(id => LORE_ORDER.includes(id)).length : 0;
}

export function loreComplete(lore) {
  return loreCount(lore) >= LORE_ORDER.length;
}

// Запись для адаптера (версия + открытые id в порядке LORE_ORDER).
export function loreSnapshot(lore) {
  return { v: 1, opened: LORE_ORDER.filter(id => loreHas(lore, id)) };
}

const BATTLE_TYPES = ['attack', 'vampire'];
const BLOCK_TYPES = ['block', 'trade'];

// Доступна ли цель по текущей колоде (без RNG и без изменений состояния).
// Возвращает { available, missing: [строки-условия] }.
export function loreGoalAvailability(id, deckIds = []) {
  const deck = Array.isArray(deckIds) ? deckIds : [];
  const type = deckId => TILE_TYPES[deckId] || '';
  const count = pred => deck.filter(d => pred(d)).length;
  if (id === 'chain') {
    const battles = count(d => BATTLE_TYPES.includes(type(d)));
    const boosts = count(d => type(d) === 'boost');
    const missing = [];
    if (!battles) missing.push('боевая плитка');
    if (boosts < 2) missing.push('две плитки ↑+');
    return { available: missing.length === 0, missing };
  }
  if (id === 'echo') {
    const echoes = count(d => d === 'echo');
    const battles = count(d => BATTLE_TYPES.includes(type(d)) && d !== 'echo');
    const missing = [];
    if (!echoes) missing.push('плитка «Эхо»');
    if (battles < 2) missing.push('две боевые плитки рядом с «Эхом»');
    return { available: missing.length === 0, missing };
  }
  if (id === 'block') {
    const blocks = count(d => BLOCK_TYPES.includes(type(d)));
    return {
      available: blocks > 0,
      missing: blocks > 0 ? [] : ['плитка блока (например, «Щит» или «Весы»)'],
    };
  }
  return { available: false, missing: [] };
}

/* Одна ещё не выполненная цель для экрана итогов (P2.2):
   - приоритет — цели, доступные по текущей колоде;
   - если доступных нет — первая невыполненная с условием (какой плитки не хватает);
   - всё выполнено (3/3) → null (на итогах появится памятная рамка рекорда).
   Возвращает { id, name, icon, desc, goal, condition, available } либо null. */
export function loreNextGoal(lore, deckIds = []) {
  const uncompleted = LORE_ORDER.filter(id => !loreHas(lore, id));
  if (!uncompleted.length) return null;
  const rows = uncompleted.map(id => ({ id, ...loreGoalAvailability(id, deckIds) }));
  const pick = rows.find(r => r.available) || rows[0];
  const mark = LORE_MARKS[pick.id];
  return {
    id: pick.id,
    icon: mark.icon,
    name: mark.name,
    desc: mark.desc,
    available: pick.available,
    condition: pick.available ? '' : `Условие: ${pick.missing.join(' и ')} в колоде.`,
    goal: pick.available
      ? `${mark.icon} Цель: ${mark.desc}`
      : `${mark.icon} Цель: ${mark.desc} ${`Условие: ${pick.missing.join(' и ')} в колоде.`}`,
  };
}
