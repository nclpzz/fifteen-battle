/* ===== Плитки: совместимый фасад =====
   Сами определения разнесены по файлам редкости в ./tiles/:
     tiles/common.js, tiles/rare.js, tiles/epic.js, tiles/legendary.js, агрегатор tiles/index.js.
   Поля плитки: id (стабильный), name, icon (emoji-заглушка), type (боевая механика),
   deckRole (категория генерации колоды), rarity (common|rare|epic|legendary), power/boost, desc.
   Файл оставлен для совместимости: старые импорты `data/tiles.js` продолжают работать.
   Новому коду лучше импортировать из './tiles/index.js'. */
export {
  TILES_DEF, DECK_COMPOSITION, POOL, RARITIES, RARITY_ORDER,
  rarityOf, tilesByRarity, rarityAtLeast,
} from './tiles/index.js';
