/* ===== Обычные плитки (rarity: 'common') =====
   Основа стартовой колоды. Поля плитки:
     id       — стабильный ключ (не менять: на него ссылаются сохранения/тесты/механики);
     name     — имя, icon — emoji-заглушка (пиксель-арт добавится позже);
     type     — БОЕВАЯ механика (её читают combat.js / state.js, не путать с редкостью);
     deckRole — категория ТОЛЬКО для генерации колоды (DECK_COMPOSITION / POOL);
     rarity   — редкость: common | rare | epic | legendary (см. ./index.js);
     power/boost — характеристики; desc — понятное описание для игрока. */
export const COMMON_TILES = [
  { id: 'sword',  name: 'Меч',      icon: '⚔️', type: 'attack',  deckRole: 'attack',  rarity: 'common', power: 4, boost: 0, desc: 'В верхнем ряду: 4 урона. Усиление — цепочка ↑+ под ней. Шанс крита 15% (×2).' },
  { id: 'dagger', name: 'Кинжал',   icon: '🗡️', type: 'attack',  deckRole: 'attack',  rarity: 'common', power: 3, boost: 0, desc: 'В верхнем ряду: 3 урона. Усиление — цепочка ↑+ под ней. Шанс крита 15% (×2).' },
  { id: 'axe',    name: 'Топор',    icon: '🪓', type: 'attack',  deckRole: 'attack',  rarity: 'common', power: 5, boost: 0, desc: 'В верхнем ряду: 5 урона. Усиление — цепочка ↑+ под ней. Шанс крита 15% (×2).' },
  { id: 'heal',   name: 'Лечение',  icon: '💚', type: 'heal',    deckRole: 'sustain', rarity: 'common', power: 4, boost: 0, desc: 'В верхнем ряду: лечит 4 HP. Усиление — цепочка ↑+ под ней.' },
  { id: 'meat',   name: 'Мясо',     icon: '🍖', type: 'heal',    deckRole: 'sustain', rarity: 'common', power: 3, boost: 0, desc: 'В верхнем ряду: лечит 3 HP. Усиление — цепочка ↑+ под ней.' },
  { id: 'herb',   name: 'Травы',    icon: '🌿', type: 'cleanse', deckRole: 'sustain', rarity: 'common', power: 3, boost: 0, desc: 'В верхнем ряду: лечит 3 HP и снимает яд. Усиление — цепочка ↑+ под ней.' },
  { id: 'shield', name: 'Щит',      icon: '🛡️', type: 'block',   deckRole: 'defense', rarity: 'common', power: 3, boost: 0, desc: 'В верхнем ряду: +3 блока. Блок сохраняется, пока его не пробьют. Усиление — цепочка ↑+ под ней.' },
  { id: 'ice',    name: 'Лёд',      icon: '❄️', type: 'debuff',  deckRole: 'defense', rarity: 'common', power: 2, boost: 0, desc: 'В верхнем ряду: обморожение −2 к атаке врага на 2 хода (макс. −5). Повтор продлевает срок. Усиление — цепочка ↑+ под ней.' },
  { id: 'power',  name: 'Кулак',    icon: '💪', type: 'boost',   deckRole: 'boost',   rarity: 'common', power: 0, boost: 2, desc: '↑+2 верхней плитке столбца. Нужна сплошная цепочка ↑+ под верхней плиткой.' },
  { id: 'star',   name: 'Звезда',   icon: '⭐', type: 'boost',   deckRole: 'boost',   rarity: 'common', power: 0, boost: 2, desc: '↑+2 верхней плитке столбца. Нужна сплошная цепочка ↑+ под верхней плиткой.' },
  { id: 'runes',  name: 'Руны',     icon: '🔮', type: 'boost',   deckRole: 'boost',   rarity: 'common', power: 0, boost: 3, desc: '↑+3 верхней плитке столбца. Нужна сплошная цепочка ↑+ под верхней плиткой.' },
  { id: 'poison', name: 'Яд',       icon: '☠️', type: 'poison',  deckRole: 'status',  rarity: 'common', power: 2, boost: 0, desc: 'В верхнем ряду: отравляет на три хода, яд в ход = силе плитки. Усиление — цепочка ↑+ под ней. Держится после перемешивания.' },
  { id: 'snare',  name: 'Капкан',   icon: '🪤', type: 'trap',    deckRole: 'status',  rarity: 'common', power: 2, boost: 0, desc: 'В верхнем ряду: следующая атака врага слабее на 2 в этом ходу (но не ниже 1). Несколько капканов складываются. Усиление — цепочка ↑+ под ней.' },
  { id: 'chest',  name: 'Сундук',   icon: '💰', type: 'gold',    deckRole: 'economy', rarity: 'common', power: 4, boost: 0, desc: 'В верхнем ряду: +4 золота за ход. Усиление — цепочка ↑+ под ней.' },
  // Проклятие — особая плитка (deckRole: null): в обычную колоду не попадает, появляется только от некроманта.
  { id: 'curse',  name: 'Проклятие', icon: '💀', type: 'curse',  deckRole: null,      rarity: 'common', power: 0, boost: 0, desc: 'В верхнем ряду бесполезна. Стоя под верхней плиткой — ослабляет её на 3 и рвёт цепочку ↑+.' },
];
