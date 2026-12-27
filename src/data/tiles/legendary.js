/* ===== Легендарные плитки (rarity: 'legendary') =====
   Их совсем немного: три штуки. Каждая — уникальная сборка, а не «ещё немного урона». */
export const LEGENDARY_TILES = [
  { id: 'crown',  name: 'Корона',   icon: '👑', type: 'boost',   deckRole: 'boost',   rarity: 'legendary', power: 0, boost: 5, desc: 'Даёт +{boost} к силе верхней плитки. Ставь усилители ↑+ подряд прямо под ней.' },
  { id: 'mirror', name: 'Зеркало',  icon: '🪞', type: 'reflect', deckRole: 'defense', rarity: 'legendary', power: 0, boost: 0, desc: 'С шансом 40% возвращает удар врагу. Усилители ↑+ добавляют урон.' },
  { id: 'prism',  name: 'Призма',   icon: '🔷', type: 'amplify', deckRole: 'boost',   rarity: 'legendary', power: 0, boost: 0, desc: 'Поставь под цепочкой ↑+, чтобы удвоить её бонус. Ниже цепочка не идёт.' },
];
