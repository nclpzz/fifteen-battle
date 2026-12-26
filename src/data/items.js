/* ===== Временный фасад данных =====
   Данные разнесены по назначению: tiles.js (плитки и колода), shop-items.js (лавка),
   upgrades.js (параметры улучшений), balance.js (коэффициенты и цены), enemies.js (враги).
   Файл оставлен для совместимости: старые импорты `data/items.js` продолжают работать.
   Новому коду лучше импортировать данные из конкретного модуля. */
export {
  TILES_DEF, DECK_COMPOSITION, POOL, RARITIES, RARITY_ORDER,
  rarityOf, tilesByRarity, rarityAtLeast,
} from './tiles/index.js';
export { SHOP_GOODS } from './shop-items.js';
export { levelBonus, depthMarkup, shopPrice } from './balance.js';
