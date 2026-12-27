/* ===== Обычные плитки (rarity: 'common') =====
   Основа стартовой колоды. Поля плитки:
     id       — стабильный ключ (не менять: на него ссылаются сохранения/тесты/механики);
     name     — имя, icon — emoji-заглушка (пиксель-арт добавится позже);
     type     — БОЕВАЯ механика (её читают combat.js / state.js, не путать с редкостью);
     deckRole — категория ТОЛЬКО для генерации колоды (DECK_COMPOSITION / POOL);
     rarity   — редкость: common | rare | epic | legendary (см. ./index.js);
     power/boost — характеристики; desc — понятное описание для игрока. */
export const COMMON_TILES = [
  { id: 'sword',  name: 'Меч',      icon: '⚔️', type: 'attack',  deckRole: 'attack',  rarity: 'common', power: 4, boost: 0, desc: 'Удар мечом наносит {power} урона.' },
  { id: 'dagger', name: 'Кинжал',   icon: '🗡️', type: 'attack',  deckRole: 'attack',  rarity: 'common', power: 3, boost: 0, desc: 'Удар кинжалом наносит {power} урона.' },
  { id: 'axe',    name: 'Топор',    icon: '🪓', type: 'attack',  deckRole: 'attack',  rarity: 'common', power: 5, boost: 0, desc: 'Удар топором наносит {power} урона.' },
  { id: 'heal',   name: 'Лечение',  icon: '💚', type: 'heal',    deckRole: 'sustain', rarity: 'common', power: 4, boost: 0, desc: 'Восстанавливает {power} HP герою.' },
  { id: 'meat',   name: 'Мясо',     icon: '🍖', type: 'heal',    deckRole: 'sustain', rarity: 'common', power: 3, boost: 0, desc: 'Восстанавливает {power} HP герою.' },
  { id: 'herb',   name: 'Травы',    icon: '🌿', type: 'cleanse', deckRole: 'sustain', rarity: 'common', power: 3, boost: 0, desc: 'Лечит на {power} HP и снимает яд.' },
  { id: 'shield', name: 'Щит',      icon: '🛡️', type: 'block',   deckRole: 'defense', rarity: 'common', power: 3, boost: 0, desc: 'Даёт {power} блока. Остаток переходит на следующий ход.' },
  { id: 'ice',    name: 'Лёд',      icon: '❄️', type: 'debuff',  deckRole: 'defense', rarity: 'common', power: 2, boost: 0, desc: 'Снижает атаку на {power} на два хода. Предел снижения — 5. Повтор продлевает эффект.' },
  { id: 'power',  name: 'Кулак',    icon: '💪', type: 'boost',   deckRole: 'boost',   rarity: 'common', power: 0, boost: 2, desc: 'Даёт +{boost} к силе верхней плитки. Ставь усилители ↑+ подряд прямо под ней.' },
  { id: 'star',   name: 'Звезда',   icon: '⭐', type: 'boost',   deckRole: 'boost',   rarity: 'common', power: 0, boost: 2, desc: 'Даёт +{boost} к силе верхней плитки. Ставь усилители ↑+ подряд прямо под ней.' },
  { id: 'runes',  name: 'Руны',     icon: '🔮', type: 'boost',   deckRole: 'boost',   rarity: 'common', power: 0, boost: 3, desc: 'Даёт +{boost} к силе верхней плитки. Ставь усилители ↑+ подряд прямо под ней.' },
  { id: 'poison', name: 'Яд',       icon: '☠️', type: 'poison',  deckRole: 'status',  rarity: 'common', power: 2, boost: 0, desc: 'Яд наносит {power} урона за ход. Добавляет 3 хода яда. Более сильный яд сохраняется.' },
  { id: 'snare',  name: 'Капкан',   icon: '🪤', type: 'trap',    deckRole: 'status',  rarity: 'common', power: 2, boost: 0, desc: 'Снижает ближайшую атаку на {power}, минимум до 1. Капканы складываются.' },
  { id: 'chest',  name: 'Сундук',   icon: '💰', type: 'gold',    deckRole: 'economy', rarity: 'common', power: 4, boost: 0, desc: 'Даёт {power} золота при каждом залпе.' },
  // Проклятие — особая плитка (deckRole: null): в обычную колоду не попадает, появляется только от некроманта.
  { id: 'curse',  name: 'Проклятие', icon: '💀', type: 'curse',  deckRole: null,      rarity: 'common', power: 0, boost: 0, desc: 'Под верхней плиткой отнимает у неё 3 силы. Разрывает цепочку ↑+.' },
];
