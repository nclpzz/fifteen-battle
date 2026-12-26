/* ===== Редкие плитки (rarity: 'rare') =====
   Не просто «больше урона»: свои правила и комбинации (крит-огонь, вампиризм,
   пробитие брони, два выстрела, отражение, «Эхо» от соседей, «Шипы» из блока, «Весы»). */
export const RARE_TILES = [
  { id: 'fire',   name: 'Огонь',    icon: '🔥', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 4, boost: 0, desc: 'В верхнем ряду: 4 урона. Усиление — цепочка ↑+ под ней. Шанс крита 15% (×2–×4).' },
  { id: 'totem',  name: 'Тотем',    icon: '🗿', type: 'boost',   deckRole: 'boost',   rarity: 'rare', power: 0, boost: 4, desc: '↑+4 верхней плитке столбца. Нужна сплошная цепочка ↑+ под верхней плиткой.' },
  { id: 'fang',   name: 'Клык',     icon: '🩸', type: 'vampire', deckRole: 'attack',  rarity: 'rare', power: 3, boost: 0, desc: 'В верхнем ряду: 3 урона врагу и +50% от нанесённого урона в HP (округление вниз). Усиление — цепочка ↑+ под ней. Шанс крита 15% (×2).' },
  { id: 'hammer', name: 'Молот',    icon: '🔨', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 4, boost: 0, desc: 'В верхнем ряду: 4 урона, игнорирует броню. Усиление — цепочка ↑+ под ней. Шанс крита 15% (×2).' },
  { id: 'xbow',   name: 'Арбалет',  icon: '🏹', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 2, boost: 0, desc: 'В верхнем ряду: 2 урона дважды. Усиление ↑+ и крит 15% (×2) — на каждый выстрел.' },
  { id: 'bomb',   name: 'Бомба',    icon: '🧨', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 8, boost: 0, desc: 'В верхнем ряду: 8 урона врагу, но 3 HP вам. Усиление — цепочка ↑+ под ней. Шанс крита 15% (×2).' },
  { id: 'chaos',  name: 'Хаос',     icon: '🎲', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 0, boost: 0, desc: 'В верхнем ряду: 1–7 урона случайно (в прогнозе ≈4). Усиление — цепочка ↑+ под ней. Шанс крита 15% (×2).' },
  { id: 'sting',  name: 'Жало',     icon: '🐍', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 3, boost: 0, desc: 'В верхнем ряду: 3 урона и яд 2/ход на 2 хода. Усиление — цепочка ↑+ под ней. Шанс крита 15% (×2).' },
  { id: 'echo',   name: 'Эхо',      icon: '🪃', type: 'attack',  deckRole: 'attack',  rarity: 'rare', power: 2, boost: 0, desc: 'В верхнем ряду: 2 урона и +2 за каждую соседнюю боевую плитку в верхнем ряду (слева и справа). Усиление — цепочка ↑+ под ней. Шанс крита 15% (×2).' },
  { id: 'potion', name: 'Зелье',    icon: '🧪', type: 'heal',    deckRole: 'sustain', rarity: 'rare', power: 7, boost: 0, desc: 'В верхнем ряду: лечит 7 HP. Усиление — цепочка ↑+ под ней.' },
  { id: 'spikes', name: 'Шипы',     icon: '🦔', type: 'thorns',  deckRole: 'defense', rarity: 'rare', power: 4, boost: 0, desc: 'В верхнем ряду: тратит до 4 блока и наносит врагу ровно столько же урона. Блок уходит. Усиление — цепочка ↑+ под ней. Без блока не бьёт.' },
  { id: 'web',    name: 'Сеть',     icon: '🕸️', type: 'stun',    deckRole: 'defense', rarity: 'rare', power: 0, boost: 0, desc: 'В верхнем ряду: с шансом 40% оглушает врага — он пропускает атаку. Урона нет.' },
  { id: 'scale',  name: 'Весы',     icon: '⚖️', type: 'trade',   deckRole: 'economy', rarity: 'rare', power: 2, boost: 0, desc: 'В верхнем ряду: +2 золота и +2 блока (блок сохраняется). Усиление — цепочка ↑+ под ней.' },
];
