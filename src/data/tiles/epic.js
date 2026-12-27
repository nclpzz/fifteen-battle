/* ===== Эпические плитки (rarity: 'epic') =====
   Меняют правила, а не только числа: «Берсерк» (риск/награда), «Чума» (складывается с ядом),
   «Метеор» (тяжёлый удар). В стартовую колоду не попадают — только трофеи. */
export const EPIC_TILES = [
  { id: 'meteor',  name: 'Метеор',   icon: '☄️', type: 'attack', deckRole: 'attack', rarity: 'epic', power: 6, boost: 0, desc: 'Метеор наносит {power} урона.' },
  { id: 'berserk', name: 'Берсерк',  icon: '💢', type: 'attack', deckRole: 'attack', rarity: 'epic', power: 4, boost: 0, desc: 'Наносит {power} урона и отнимает у тебя 2 HP. При половине HP или меньше бьёт вдвое сильнее.' },
  { id: 'plague',  name: 'Чума',     icon: '🦠', type: 'poison', deckRole: 'status', rarity: 'epic', power: 2, boost: 0, desc: 'Добавляет {power} к урону яда и продлевает его на 3 хода. Предел — 9 урона за ход.' },
];
