// Статистика генерации колоды (50 000 генераций). Запуск: node tests/stats.deck.mjs
// Ничего в игре не меняет — только считает и печатает цифры (ASCII-подписи для читаемого вывода).
import { TILES_DEF, DECK_COMPOSITION, RARITY_ORDER, rarityOf } from '../src/data/items.js';
import { ENEMIES, ENEMY_DECK_ADAPTATION } from '../src/data/enemies.js';
import { draftRarityWeights, draftGuarantee } from '../src/data/balance.js';
import {
  buildDeck, makeTile, injectCurse, deckRoleOf, rollDraftOffers,
} from '../src/game/board.js';
import { forecastTurn } from '../src/game/combat.js';

const N = 50000;
const N_ADAPT = 20000;
const BASE_ROLES = ['attack', 'boost', 'sustain', 'defense', 'status', 'economy'];
const META = { itemLv: {}, rareBought: {} };
const TILE_CTX = { upgrades: {}, meta: { rareBought: {} } };

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f3 = x => (Math.round(x * 1000) / 1000).toFixed(3);
const pct = (x, total) => (100 * x / total).toFixed(1) + '%';

// ===== 1. Базовые 50 000 генераций (без врага) =====
const rng = mulberry32(20261222);
const slotSums = {};
for (const r of Object.keys(DECK_COMPOSITION)) slotSums[r] = 0;
const roleSums = {};
for (const r of BASE_ROLES) roleSums[r] = 0;
const sustainDist = {}; // сколько лечащих (deckRole sustain) плиток в колоде
const attackDist = {};
const idPresence = {}; // сколько генераций содержат id хотя бы раз
const idCopies = {}; // суммарное число копий
const wildcardRole = {};
const uniqueDecks = new Set();
const raritySums = {};
for (const r of RARITY_ORDER) raritySums[r] = 0;
let poisonTwice = 0, chestTwice = 0, curseCount = 0, totalTiles = 0;

for (let i = 0; i < N; i++) {
  const deck = buildDeck({ random: rng });
  const ids = deck.ids;
  totalTiles += ids.length;
  uniqueDecks.add(ids.slice().sort().join(','));
  for (const s of deck.slots) slotSums[s.role] = (slotSums[s.role] || 0) + 1;
  const rc = {};
  const seen = new Set();
  for (const s of deck.slots) {
    const role = deckRoleOf(s.id);
    raritySums[rarityOf(s.id)] = (raritySums[rarityOf(s.id)] || 0) + 1;
    rc[role] = (rc[role] || 0) + 1;
    if (s.role === 'wildcard') wildcardRole[role] = (wildcardRole[role] || 0) + 1;
    if (s.id === 'curse') curseCount++;
    if (!seen.has(s.id)) { seen.add(s.id); idPresence[s.id] = (idPresence[s.id] || 0) + 1; }
    idCopies[s.id] = (idCopies[s.id] || 0) + 1;
  }
  for (const r of BASE_ROLES) roleSums[r] += rc[r] || 0;
  sustainDist[rc.sustain || 0] = (sustainDist[rc.sustain || 0] || 0) + 1;
  attackDist[rc.attack || 0] = (attackDist[rc.attack || 0] || 0) + 1;
  if ((rc.status || 0) >= 2) poisonTwice++;
  if ((rc.economy || 0) >= 2) chestTwice++;
}

console.log(`=== 1. Базовые ${N} генераций (без врага) ===`);
console.log('Уникальных колод:', uniqueDecks.size, `(${pct(uniqueDecks.size, N)})`);
console.log('Средние по слотам (DECK_COMPOSITION):', Object.entries(slotSums).map(([r, s]) => `${r}=${f3(s / N)}`).join(' '));
console.log('Средние по категориям плиток (deckRole):', Object.entries(roleSums).map(([r, s]) => `${r}=${f3(s / N)}`).join(' '));
const sus0 = sustainDist[0] || 0, sus1 = sustainDist[1] || 0, sus2 = sustainDist[2] || 0;
console.log('ЛЕЧАЩИЕ (sustain) шт.: 0 ->', pct(sus0, N), '| 1 ->', pct(sus1, N), '| 2 ->', pct(sus2, N),
  '| 3+ ->', pct(N - sus0 - sus1 - sus2, N));
console.log('АТАКУЮЩИЕ шт.: 5 ->', pct(attackDist[5] || 0, N), '| 6 ->', pct(attackDist[6] || 0, N),
  '| >=5 ->', pct((attackDist[5] || 0) + (attackDist[6] || 0), N));
console.log('Проклятий в генерации:', curseCount, '| плиток всего:', totalTiles);
console.log('Wildcard попадает в категории:', Object.entries(wildcardRole).map(([r, c]) => `${r}=${pct(c, N)}`).join(' '));
console.log('POISON: присутствует', pct(idPresence.poison || 0, N), '| 2 копии', pct(poisonTwice, N), '| среднее копий', f3((idCopies.poison || 0) / N));
console.log('CHEST:  присутствует', pct(idPresence.chest || 0, N), '| 2 копии', pct(chestTwice, N), '| среднее копий', f3((idCopies.chest || 0) / N));
console.log('Редкость в стартовой колоде (среднее плиток на колоду):',
  RARITY_ORDER.map(r => `${r}=${f3((raritySums[r] || 0) / N)}`).join(' '));
console.log('Частота плиток (присутствие за генерацию / среднее копий):');
const rows = TILES_DEF.filter(t => t.deckRole !== null)
  .map(t => ({ id: t.id, role: t.deckRole, rarity: t.rarity, pres: (idPresence[t.id] || 0) / N, copies: (idCopies[t.id] || 0) / N }))
  .sort((a, b) => b.pres - a.pres);
for (const r of rows) {
  console.log(`  ${r.id.padEnd(7)} ${r.role.padEnd(8)} ${r.rarity.padEnd(9)} presence=${f3(r.pres)} copies=${f3(r.copies)}`);
}

// ===== 2. Адаптация под врагов =====
console.log(`\n=== 2. Адаптация под врагов (${N_ADAPT} генераций на врага) ===`);
const basePresence = id => (idPresence[id] || 0) / N;
for (const enemy of ENEMIES) {
  const rule = ENEMY_DECK_ADAPTATION[enemy.id];
  const rngA = mulberry32(1000 + ENEMIES.indexOf(enemy) * 101);
  let adapted = 0;
  const preferAny = {};
  const preferCountSum = {};
  if (rule) for (const id of rule.prefer) { preferAny[id] = 0; preferCountSum[id] = 0; }
  for (let i = 0; i < N_ADAPT; i++) {
    const deck = buildDeck({ enemy, random: rngA });
    if (deck.adaptation) adapted++;
    if (rule) {
      for (const id of rule.prefer) {
        const n = deck.ids.filter(x => x === id).length;
        if (n > 0) preferAny[id]++;
        preferCountSum[id] += n;
      }
    }
  }
  if (!rule) {
    console.log(`${enemy.id.padEnd(7)}: правила адаптации нет (adapted=${pct(adapted, N_ADAPT)})`);
    continue;
  }
  const parts = rule.prefer.map(id => {
    const base = basePresence(id);
    const withA = preferAny[id] / N_ADAPT;
    return `${id}: presence ${f3(base)}->${f3(withA)} (x${(withA / Math.max(1e-9, base)).toFixed(2)}), copies ${f3(basePresence(id))}->${f3(preferCountSum[id] / N_ADAPT)}`;
  });
  console.log(`${enemy.id.padEnd(7)} role=${rule.role.padEnd(7)} chance=${rule.chance} adapted=${pct(adapted, N_ADAPT)} | ${parts.join(' | ')}`);
}

// ===== 3. Влияние проклятия некроманта на колоду =====
console.log('\n=== 3. Проклятие некроманта: что теряет колода (3000 боёв-раскладок) ===');
const N_CURSE = 3000;
const rngC = mulberry32(555);
const lostRole = {};
let lostUniqueId = 0;
let beforeDmg = 0, afterDmg = 0, beforeDef = 0, afterDef = 0, beforeInc = 0, afterInc = 0;
let attackBefore = 0, attackAfter = 0;
const dummyEnemy = { id: 'dummy', trait: null, armor: 0 };

function strength(ids, random) {
  // Средняя ценность колоды при случайной раскладке (24 раскладки): урон / защита / входящий урон
  let dmg = 0, def = 0, inc = 0;
  const R = 24;
  for (let r = 0; r < R; r++) {
    const grid = ids.map(id => makeTile(id, TILE_CTX));
    grid.push(null);
    for (let k = grid.length - 1; k > 0; k--) {
      const j = Math.floor(random() * (k + 1));
      [grid[k], grid[j]] = [grid[j], grid[k]];
    }
    const st = {
      grid, enemy: dummyEnemy, enemyHp: 1000, enemyMaxHp: 1000, enemyAtk: 5,
      block: 0, enemyPoison: { dmg: 0, turns: 0 }, enemyFrost: { amt: 0, turns: 0 },
      playerPoison: { dmg: 0, turns: 0 }, enemyStun: false, reflectNext: false,
      playerHp: 40, playerMaxHp: 40, turn: 1, nextMovePenalty: 0,
    };
    const f = forecastTurn(st, META);
    dmg += f.totals.damage.expected;
    def += f.totals.heal + f.totals.block;
    inc += f.totals.incomingLoss;
  }
  return { dmg: dmg / R, def: def / R, inc: inc / R };
}

for (let i = 0; i < N_CURSE; i++) {
  const deck = buildDeck({ random: rngC });
  const beforeIds = deck.ids.slice();
  // сетка как в бою: 15 плиток + пустая клетка, перемешано
  const cells = beforeIds.map(id => makeTile(id, TILE_CTX));
  cells.push(null);
  for (let k = cells.length - 1; k > 0; k--) {
    const j = Math.floor(rngC() * (k + 1));
    [cells[k], cells[j]] = [cells[j], cells[k]];
  }
  const info = injectCurse(cells, rngC, { rows: [1, 2, 3] });
  if (!info) continue;
  const role = deckRoleOf(info.oldId);
  lostRole[role] = (lostRole[role] || 0) + 1;
  if (beforeIds.filter(x => x === info.oldId).length < 2) lostUniqueId++;
  const afterIds = cells.filter(t => t).map(t => t.id);
  const b = strength(beforeIds, rngC);
  const a = strength(afterIds, rngC);
  beforeDmg += b.dmg; afterDmg += a.dmg;
  beforeDef += b.def; afterDef += a.def;
  beforeInc += b.inc; afterInc += a.inc;
  attackBefore += beforeIds.filter(id => deckRoleOf(id) === 'attack').length;
  attackAfter += afterIds.filter(id => deckRoleOf(id) === 'attack').length;
}
console.log('Категория потерянной плитки:', Object.entries(lostRole).map(([r, c]) => `${r}=${pct(c, N_CURSE)}`).join(' '));
console.log('Уникальный id исчез из колоды:', pct(lostUniqueId, N_CURSE), '(в остальных случаях в колоде была вторая копия)');
console.log('Атакующих плиток:', f3(attackBefore / N_CURSE), '->', f3(attackAfter / N_CURSE));
console.log('Ценность колоды (среднее по случайным раскладкам) ДО -> ПОСЛЕ:');
console.log(`  урон: ${f3(beforeDmg / N_CURSE)} -> ${f3(afterDmg / N_CURSE)} (${pct(afterDmg - beforeDmg, beforeDmg)})`);
console.log(`  защита (лечение+блок): ${f3(beforeDef / N_CURSE)} -> ${f3(afterDef / N_CURSE)} (${pct(afterDef - beforeDef, beforeDef)})`);
console.log(`  входящий урон: ${f3(beforeInc / N_CURSE)} -> ${f3(afterInc / N_CURSE)} (${pct(afterInc - beforeInc, beforeInc)})`);

// ===== 4. Драфт трофеев: редкость по источникам и глубине =====
console.log('\n=== 4. Драфт трофеев: доля уровней редкости в предложениях ===');
const N_DRAFT = 20000;
const rngD = mulberry32(909);
for (const source of ['battle', 'elite', 'treasure', 'boss']) {
  for (const [act, wins] of [[1, 0], [2, 8]]) {
    const deck = buildDeck({ random: rngD }).ids;
    const tiers = {};
    for (const r of RARITY_ORDER) tiers[r] = 0;
    let total = 0;
    for (let i = 0; i < N_DRAFT; i++) {
      for (const id of rollDraftOffers(deck, { random: rngD, source, act, wins })) {
        tiers[rarityOf(id)] += 1;
        total += 1;
      }
    }
    const w = draftRarityWeights({ source, act, wins });
    console.log(
      `${source.padEnd(8)} акт ${act} побед ${String(wins).padStart(2)} | ` +
      RARITY_ORDER.map(r => `${r}=${pct(tiers[r], total)}`).join(' ') +
      ` | гарантия: ${draftGuarantee(source) || '—'} | веса: ${RARITY_ORDER.map(r => f3(w[r])).join('/')}`,
    );
  }
}
