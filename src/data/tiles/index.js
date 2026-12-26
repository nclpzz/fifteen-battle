/* ===== Агрегатор данных плиток =====
   Определения разнесены по файлам редкости:
     common.js | rare.js | epic.js | legendary.js — сами плитки (поле rarity = редкость);
     этот файл — общий список TILES_DEF, редкости (RARITIES/порядок), состав стартовой колоды
     DECK_COMPOSITION и веса POOL.
   Редкость (rarity) — это НЕ type (боевая механика) и НЕ deckRole (категория генерации колоды). */
import { COMMON_TILES } from './common.js';
import { RARE_TILES } from './rare.js';
import { EPIC_TILES } from './epic.js';
import { LEGENDARY_TILES } from './legendary.js';

export const TILES_DEF = [...COMMON_TILES, ...RARE_TILES, ...EPIC_TILES, ...LEGENDARY_TILES];

// ===== Редкости =====
// name — подпись в карточке трофея, color — цвет подписи/рамки.
export const RARITIES = {
  common:    { id: 'common',    name: 'Обычная',     color: '#a9b4c2' },
  rare:      { id: 'rare',      name: 'Редкая',      color: '#6fb2ff' },
  epic:      { id: 'epic',      name: 'Эпическая',   color: '#c48bff' },
  legendary: { id: 'legendary', name: 'Легендарная', color: '#ffc24d' },
};
// Порядок от слабой к сильной: используется для «не ниже такого-то уровня» (гарантии драфта).
export const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary'];

const TILE_BY_ID = new Map(TILES_DEF.map(t => [t.id, t]));

export function rarityOf(id) {
  const def = TILE_BY_ID.get(id);
  return def ? def.rarity : null;
}
export function tilesByRarity(rarity) {
  return TILES_DEF.filter(t => t.rarity === rarity);
}
// Редкость не ниже min (min — 'common' | 'rare' | 'epic' | 'legendary').
export function rarityAtLeast(rarity, min) {
  return RARITY_ORDER.indexOf(rarity) >= RARITY_ORDER.indexOf(min);
}

// ===== Состав стартовой колоды =====
// Ровно 15 плиток: по DECK_COMPOSITION[role] плиток каждой категории.
// wildcard — «универсальный» слот: случайная плитка из любой разрешённой категории (кроме проклятий).
// Старт — только обычные (common) плитки: редкие и выше добываются трофеями. Атакующих плиток
// больше (6), чем усилителей (2): обычные плитки бьют слабее редких, объём компенсирует силу.
export const DECK_COMPOSITION = {
  attack: 5,
  boost: 3,
  sustain: 2,
  defense: 2,
  status: 1,
  economy: 1,
  wildcard: 1,
};

// ===== Взвешенный пул плиток =====
// Веса выбора конкретной плитки внутри её категории (чем больше — тем чаще).
// Используются и в стартовой колоде (с поправкой на редкость, см. board.js), и в драфте
// (внутри выбранного уровня редкости). curse остаётся в пуле для совместимости,
// но в генерацию не попадает (deckRole: null).
export const POOL = {
  // common — костяк колоды
  sword: 3, dagger: 2, axe: 4, heal: 2, meat: 2, herb: 2, shield: 2, ice: 2,
  power: 2, star: 2, runes: 3, poison: 2, snare: 2, chest: 2,
  // rare — заметные, но не ломающие старт
  fire: 3, fang: 2, sting: 2, xbow: 2, hammer: 1, bomb: 1, chaos: 1, echo: 1, totem: 2,
  potion: 1, spikes: 1, web: 1, scale: 1,
  // epic
  meteor: 1, berserk: 1, plague: 1,
  // legendary — по одной плитке каждого «вида»
  crown: 1, mirror: 1, prism: 1,
  // служебное (deckRole: null)
  curse: 2,
};
