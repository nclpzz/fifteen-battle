/* ===== Легендарные плитки (rarity: 'legendary') =====
   Их совсем немного: три штуки. Каждая — уникальная сборка, а не «ещё немного урона». */
export const LEGENDARY_TILES = [
  { id: 'crown',  name: 'Корона',   icon: '👑', type: 'boost',   deckRole: 'boost',   rarity: 'legendary', power: 0, boost: 5, desc: '↑+5 верхней плитке столбца. Нужна сплошная цепочка ↑+ под верхней плиткой.' },
  { id: 'mirror', name: 'Зеркало',  icon: '🪞', type: 'reflect', deckRole: 'defense', rarity: 'legendary', power: 0, boost: 0, desc: 'В верхнем ряду: с шансом 40% отражает атаку врага в этом ходу — он бьёт себя сам. Цепочка ↑+ под ней добавляет силу к отражению.' },
  { id: 'prism',  name: 'Призма',   icon: '🔷', type: 'amplify', deckRole: 'boost',   rarity: 'legendary', power: 0, boost: 0, desc: 'Под верхней плиткой удваивает сумму ↑+ цепочки над собой. Сама цепочку не продолжает и в верхнем ряду бесполезна. Не точится.' },
];
