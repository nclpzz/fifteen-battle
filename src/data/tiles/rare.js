/* ===== Редкие плитки (rarity: 'rare') =====
   Не просто «больше урона»: свои правила и комбинации (крит-огонь, вампиризм,
   пробитие брони, два выстрела, отражение, «Эхо» от соседей, «Шипы» из блока, «Весы»). */
export const RARE_TILES = [
  { id: 'fire',   name: 'Огонь',    icon: '🔥', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 4, boost: 0, desc: 'Наносит {power} урона. Крит усиливает удар в 2–4 раза.' },
  { id: 'totem',  name: 'Тотем',    icon: '🗿', type: 'boost',   deckRole: 'boost',   rarity: 'rare', power: 0, boost: 4, desc: 'Даёт +{boost} к силе верхней плитки. Ставь усилители ↑+ подряд прямо под ней.' },
  { id: 'fang',   name: 'Клык',     icon: '🩸', type: 'vampire', deckRole: 'attack',  rarity: 'rare', power: 3, boost: 0, desc: 'Наносит {power} урона. Половина урона возвращается тебе в виде HP.' },
  { id: 'hammer', name: 'Молот',    icon: '🔨', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 4, boost: 0, desc: 'Наносит {power} урона сквозь броню.' },
  { id: 'xbow',   name: 'Арбалет',  icon: '🏹', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 2, boost: 0, desc: 'Два выстрела по {power} урона. Усиление действует на оба, крит у каждого свой.' },
  { id: 'bomb',   name: 'Бомба',    icon: '🧨', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 8, boost: 0, desc: 'Враг получает {power} урона. Ты теряешь 3 HP.' },
  { id: 'chaos',  name: 'Хаос',     icon: '🎲', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 0, boost: 0, desc: 'Каждый удар наносит от {low} до {high} урона.' },
  { id: 'sting',  name: 'Жало',     icon: '🐍', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 3, boost: 0, desc: 'Наносит {power} урона и отравляет на 2 хода. Яд снимает 2 HP за ход.' },
  { id: 'echo',   name: 'Эхо',      icon: '🪃', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 2, boost: 0, desc: 'Наносит {power} урона. Каждое оружие слева или справа даёт ещё +2.' },
  { id: 'potion', name: 'Зелье',    icon: '🧪', type: 'heal',    deckRole: 'sustain', rarity: 'rare', power: 7, boost: 0, desc: 'Восстанавливает {power} HP герою.' },
  { id: 'spikes', name: 'Шипы',     icon: '🦔', type: 'thorns',  deckRole: 'defense', rarity: 'rare', power: 4, boost: 0, desc: 'Превращают до {power} блока в урон. Без блока не сработают.' },
  { id: 'web',    name: 'Сеть',     icon: '🕸️', type: 'stun',    deckRole: 'defense', rarity: 'rare', power: 0, boost: 0, desc: 'С шансом 40% враг пропустит атаку.' },
  { id: 'scale',  name: 'Весы',     icon: '⚖️', type: 'trade',   deckRole: 'economy', rarity: 'rare', power: 2, boost: 0, desc: 'Даёт {power} золота и столько же блока.' },
];
