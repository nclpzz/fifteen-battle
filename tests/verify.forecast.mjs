// Верификация прогноза: forecastTurn() против среднего реального endTurn() (Monte Carlo).
// Запуск: node tests/verify.forecast.mjs
// Ничего в игре не меняет; endTurn реальный (state.js) с DOM-заглушкой.
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { ENEMIES } from '../src/data/enemies.js';
import { buildDeck, makeTile } from '../src/game/board.js';
import { TILES_DEF } from '../src/data/tiles.js';
import { forecastTurn } from '../src/game/combat.js';

installDomStub();
const state = await loadStateModule('verify');
const TILE_CTX = { upgrades: {}, meta: { rareBought: {} } };
const DUMMY = { id: 'dummy', name: 'Манекен', trait: null, armor: 0 };

function tile(spec) {
  const [id, upgrades] = Array.isArray(spec) ? spec : [spec, {}];
  return makeTile(id, { upgrades: upgrades || {}, meta: { rareBought: {} } });
}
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
let problems = 0;
function cmp(label, pred, act, tol = 0.15) {
  const d = act - pred;
  const ok = Math.abs(d) <= tol;
  if (!ok) problems++;
  console.log(`  ${ok ? 'OK  ' : 'DIFF'} ${label.padEnd(34)} forecast=${f3(pred).padStart(8)} actual=${f3(act).padStart(8)} diff=${(d >= 0 ? '+' : '') + f3(d)}`);
}

function resetMeta() {
  const meta = state.meta;
  meta.wins = 0; meta.best = 0; meta.gold = 0; meta.luck = 0;
  meta.inventory = []; meta.itemLv = {}; meta.rareBought = {}; meta.sound = false;
  for (const k of Object.keys(meta.upgrades)) delete meta.upgrades[k];
  for (const k of Object.keys(state.upgrades)) delete state.upgrades[k];
  // Кампания: проверка прогноза не должна упираться в лимит жизней (3 смерти = конец кампании)
  if (state.campaign) state.campaign.lives = state.campaign.maxLives;
  return meta;
}

function prepare(prep) {
  const { enemy, enemyHp, enemyAtk = 5, playerHp = 40, playerMaxHp = 40, top = [], below = {}, overrides = {}, grid: customGrid = null } = prep;
  const meta = resetMeta();
  state.init();
  const st = state.gameState;
  st.enemy = enemy;
  st.enemyHp = enemyHp; st.enemyMaxHp = enemyHp;
  st.enemyAtk = enemyAtk;
  st.enemyShield = prep.enemyShield || 0;
  st.playerHp = playerHp; st.playerMaxHp = playerMaxHp;
  st.block = prep.block != null ? prep.block : 0;
  st.turn = prep.turn != null ? prep.turn : 1;
  st.enemyPoison = { dmg: 0, turns: 0, ...(prep.enemyPoison || {}) };
  st.enemyFrost = { amt: 0, turns: 0, ...(prep.enemyFrost || {}) };
  st.playerPoison = { dmg: 0, turns: 0, ...(prep.playerPoison || {}) };
  st.enemyStun = !!prep.enemyStun;
  st.reflectNext = !!prep.reflectNext;
  st.nextMovePenalty = prep.nextMovePenalty || 0;
  st.maxMoves = prep.maxMoves != null ? prep.maxMoves : st.maxMoves;
  st.movesLeft = prep.movesLeft != null ? prep.movesLeft : st.movesLeft;
  if (prep.gold != null) meta.gold = prep.gold;
  if (customGrid) {
    st.grid = customGrid;
  } else {
    const grid = new Array(16).fill(null);
    for (let c = 0; c < 4; c++) if (top[c]) grid[c] = tile(top[c]);
    for (const [idx, spec] of Object.entries(below)) grid[Number(idx)] = tile(spec);
    st.grid = grid;
  }
  Object.assign(st, overrides);
  return st;
}

function snapshot(st) {
  return {
    grid: st.grid.slice(),
    enemy: st.enemy,
    enemyHp: st.enemyHp, enemyMaxHp: st.enemyMaxHp, enemyAtk: st.enemyAtk,
    enemyShield: st.enemyShield || 0,
    block: st.block,
    enemyPoison: { ...st.enemyPoison }, enemyFrost: { ...st.enemyFrost }, playerPoison: { ...st.playerPoison },
    nextMovePenalty: st.nextMovePenalty, reflectNext: st.reflectNext, enemyStun: st.enemyStun,
    enemyAtkCut: st.enemyAtkCut || 0,
    phoenixUsed: st.phoenixUsed, swapsLeft: st.swapsLeft, swapMode: false,
    turn: st.turn, busy: false, gameOver: false, lastMoved: null,
    shopOffers: [], shopOpen: false,
    playerHp: st.playerHp, playerMaxHp: st.playerMaxHp,
    movesLeft: st.movesLeft, maxMoves: st.maxMoves,
    // Побочные эффекты хода (победа/поражение/фаза/жизни), которые надо откатывать между прогонами
    phase: st.phase, draft: st.draft, pick: st.pick, tempCurse: st.tempCurse,
    gold: state.meta.gold,
    campaign: { ...state.campaign },
    runWins: state.runStats.wins,
    lifeSpent: state.runStats.lifeSpent,
  };
}

// Возврат состояния к снимку перед каждым прогоном: иначе победа/поражение одного прогона
// (фаза draft/gameover, потраченная жизнь, run.wins) обнуляют все следующие.
function restoreSnapshot(st, snap) {
  Object.assign(st, {
    grid: snap.grid.slice(), enemy: snap.enemy,
    enemyHp: snap.enemyHp, enemyMaxHp: snap.enemyMaxHp, enemyAtk: snap.enemyAtk,
    enemyShield: snap.enemyShield, block: snap.block,
    enemyPoison: { ...snap.enemyPoison }, enemyFrost: { ...snap.enemyFrost }, playerPoison: { ...snap.playerPoison },
    nextMovePenalty: snap.nextMovePenalty, reflectNext: snap.reflectNext, enemyStun: snap.enemyStun,
    enemyAtkCut: snap.enemyAtkCut, phoenixUsed: snap.phoenixUsed, swapsLeft: snap.swapsLeft, swapMode: false,
    turn: snap.turn, busy: false, gameOver: false, lastMoved: null, shopOffers: [], shopOpen: false,
    playerHp: snap.playerHp, playerMaxHp: snap.playerMaxHp, movesLeft: snap.movesLeft, maxMoves: snap.maxMoves,
    phase: snap.phase, draft: snap.draft, pick: snap.pick, tempCurse: snap.tempCurse,
  });
  Object.assign(state.campaign, snap.campaign);
  state.runStats.wins = snap.runWins;
  state.runStats.lifeSpent = snap.lifeSpent;
  state.meta.gold = snap.gold;
}

async function measure(st, snap, T) {
  const keys = ['damageTaken', 'dealt', 'playerHpEnd', 'blockEnd', 'wins', 'newTurn', 'movesLeft',
    'enemyPoisonTurns', 'enemyPoisonDmg', 'enemyFrostTurns', 'enemyFrostAmt', 'playerPoisonTurns', 'playerPoisonDmg',
    'enemyStun', 'reflectNext', 'nextMovePenalty', 'curseTiles', 'enemyHpEnd', 'enemyShieldEnd', 'goldEnd'];
  const sums = {};
  for (const k of keys) sums[k] = 0;
  for (let i = 0; i < T; i++) {
    restoreSnapshot(st, snap);
    state.runStats.damageTaken = 0; state.runStats.damageDealt = 0; state.runStats.turns = 0;
    await state.endTurn();
    sums.damageTaken += state.runStats.damageTaken;
    sums.dealt += state.runStats.damageDealt;
    sums.playerHpEnd += st.playerHp;
    sums.blockEnd += st.block;
    if (st.gameOver && st.enemyHp <= 0) sums.wins++;
    if (st.turn > snap.turn) sums.newTurn++;
    sums.movesLeft += st.movesLeft;
    sums.enemyPoisonTurns += st.enemyPoison.turns;
    sums.enemyPoisonDmg += st.enemyPoison.dmg;
    sums.enemyFrostTurns += st.enemyFrost.turns;
    sums.enemyFrostAmt += st.enemyFrost.amt;
    sums.playerPoisonTurns += st.playerPoison.turns;
    sums.playerPoisonDmg += st.playerPoison.dmg;
    if (st.enemyStun) sums.enemyStun++;
    if (st.reflectNext) sums.reflectNext++;
    sums.nextMovePenalty += st.nextMovePenalty;
    sums.curseTiles += st.grid.filter(t => t && t.id === 'curse').length;
    sums.enemyHpEnd += st.enemyHp;
    sums.enemyShieldEnd += st.enemyShield || 0;
    sums.goldEnd += state.meta.gold;
  }
  for (const k of keys) sums[k] /= T;
  return sums;
}

// Один сценарий: подготовка → прогноз → T реальных ходов → сравнение
async function scenario(title, prep, T) {
  console.log(`\n=== ${title} (T=${T}) ===`);
  const st = prepare(prep);
  const meta = state.meta;
  const f = forecastTurn(st, meta);
  const snap = snapshot(st);
  const m = await measure(st, snap, T);
  return { f, m, st };
}

const T = 8000;

// 1. Яд не тикает после смертельного удара; удар убивает, враг не бьёт
{
  const { f, m } = await scenario('Яд: меч (3) убивает врага с 2 HP при яде 5/3', {
    enemy: DUMMY, enemyHp: 2, top: ['sword'], enemyPoison: { dmg: 5, turns: 3 },
  }, T);
  cmp('победа (шанс)', 1, m.wins, 1e-9);
  cmp('новый ход не наступает', 0, m.newTurn, 1e-9);
  cmp('яда срок (не тронут)', f.statuses.enemyPoison.turns, m.enemyPoisonTurns);
  cmp('HP игрока в конце', f.totals.playerHpAfter, m.playerHpEnd);
  cmp('входящий урон', f.totals.incomingLoss, m.damageTaken);
}

// 2. Вероятностная смерть: кинжал (2/4 крит) против 4 HP и Лечения во 2-м столбце
{
  const { f, m } = await scenario('Кинжал против 4 HP + Лечение: частичная смерть', {
    enemy: DUMMY, enemyHp: 4, top: ['dagger', 'heal'], playerHp: 20, enemyAtk: 5,
  }, T);
  cmp('шанс победы (крит 15%)', 0.15, m.wins, 0.02);
  // При критическом убийстве фактический HP-урон ограничен оставшимися 4 HP;
  // raw damage в forecast намеренно показывает силу удара до overkill.
  cmp('фактический HP-урон (с учётом overkill)', f.totals.hpDamage.expected, m.dealt);
  cmp('лечение (4 x 85%)', f.totals.heal, m.playerHpEnd - 20 + m.damageTaken);
  cmp('входящий урон (5 x 85%)', f.totals.incomingLoss, m.damageTaken);
  cmp('HP игрока в конце', f.totals.playerHpAfter, m.playerHpEnd);
  cmp('новый ход наступает', 1 - 0.15, m.newTurn);
}

// 3. Зеркало с ↑+4: 40% отражение 9 урона, иначе атака 5
{
  const { f, m } = await scenario('Зеркало + Тотем под ним, враг бьёт на 5', {
    enemy: DUMMY, enemyHp: 200, enemyAtk: 5, top: ['mirror'], below: { 4: 'totem' },
  }, T);
  cmp('урон врагу (0.4 x 9)', f.totals.damage.expected, m.dealt);
  cmp('входящий урон (0.6 x 5)', f.totals.incomingLoss, m.damageTaken);
  cmp('HP игрока в конце', f.totals.playerHpAfter, m.playerHpEnd);
  cmp('след. ход: reflectNext', f.statuses.reflectNext ? 1 : 0, m.reflectNext);
  cmp('новый ход наступает', 1, m.newTurn);
}

// 4. Сеть: 40% оглушение, иначе атака 5
{
  const { f, m } = await scenario('Сеть в верхнем ряду, враг бьёт на 5', {
    enemy: DUMMY, enemyHp: 200, enemyAtk: 5, top: ['web'],
  }, T);
  cmp('урон врагу', f.totals.damage.expected, m.dealt);
  cmp('входящий урон (0.6 x 5)', f.totals.incomingLoss, m.damageTaken);
  cmp('HP игрока в конце', f.totals.playerHpAfter, m.playerHpEnd);
  cmp('оглушение снято', 0, m.enemyStun, 1e-9);
}

// 5. Двойная атака: Арбалет по живому врагу (2 выстрела независимо)
{
  const { f, m } = await scenario('Арбалет по врагу с 200 HP: два выстрела', {
    enemy: DUMMY, enemyHp: 200, enemyAtk: 5, top: ['xbow'],
  }, T);
  cmp('урон врагу (2 x 2.3)', f.totals.damage.expected, m.dealt);
  cmp('входящий урон', f.totals.incomingLoss, m.damageTaken);
  cmp('HP игрока в конце', f.totals.playerHpAfter, m.playerHpEnd);
}

// 6. Арбалет по врагу с 3 HP: первый выстрел может убить, второй тогда не бьёт
{
  const { f, m } = await scenario('Арбалет против 3 HP: второй выстрел условный', {
    enemy: DUMMY, enemyHp: 3, enemyAtk: 5, top: ['xbow'],
  }, T);
  cmp('победа всегда', 1, m.wins, 1e-9);
  cmp('новый ход не наступает', 0, m.newTurn, 1e-9);
  cmp('HP игрока в конце', f.totals.playerHpAfter, m.playerHpEnd);
  cmp('входящий урон', f.totals.incomingLoss, m.damageTaken);
}

// 7. Бомба: победа приоритетнее гибели игрока (враг 3 HP, игрок 2 HP)
{
  const { f, m } = await scenario('Бомба: враг 3 HP, игрок 2 HP', {
    enemy: DUMMY, enemyHp: 3, enemyAtk: 5, playerHp: 2, top: ['bomb'],
  }, T);
  cmp('победа (враг мёртв раньше)', 1, m.wins, 1e-9);
  cmp('новый ход не наступает', 0, m.newTurn, 1e-9);
  cmp('HP игрока в конце (самоурон 2)', f.totals.playerHpAfter, m.playerHpEnd);
  cmp('входящий урон (только бомба)', f.totals.incomingLoss, m.damageTaken);
}

// 8. Детерминированная смерть в столбце 0: Лечение в столбце 1 не срабатывает
{
  const { f, m } = await scenario('Меч (3) убивает врага с 2 HP, Лечение в столбце 1', {
    enemy: DUMMY, enemyHp: 2, top: ['sword', 'heal'], playerHp: 20, enemyAtk: 5,
  }, 500);
  cmp('победа', 1, m.wins, 1e-9);
  cmp('лечение не сработало', 0, f.totals.heal, 1e-9);
  cmp('HP игрока в конце', 20, m.playerHpEnd, 1e-9);
  cmp('входящий урон', 0, m.damageTaken, 1e-9);
}

// 9. Паук: яд на игроке; Травы снимают старый яд, паук вешает новый и он тикает сразу
{
  const spider = { id: 'spider', name: 'Паук', trait: 'venom', armor: 0 };
  const { f, m } = await scenario('Паук (атака 4) + Травы, у игрока яд 3/3', {
    enemy: spider, enemyHp: 200, enemyAtk: 4, playerHp: 30, top: ['herb'],
    playerPoison: { dmg: 3, turns: 3 },
  }, T);
  cmp('лечение 3 (Травы)', f.totals.heal, 3, 1e-9);
  cmp('входящий урон (4 + тик 2)', f.totals.incomingLoss, m.damageTaken);
  cmp('HP игрока в конце', f.totals.playerHpAfter, m.playerHpEnd);
  cmp('яд игрока: сила', f.statuses.playerPoison.dmg, m.playerPoisonDmg);
  cmp('яд игрока: срок', f.statuses.playerPoison.turns, m.playerPoisonTurns);
}

// 10. Дракон: ярость на 3-м ходу (x2), обморожение режет на 3
{
  const dragon = { id: 'dragon', name: 'Дракон', trait: 'rage', armor: 0 };
  const { f, m } = await scenario('Дракон: ярость x2 (5->10), обморожение 3', {
    enemy: dragon, enemyHp: 200, enemyAtk: 5, turn: 3, enemyFrost: { amt: 3, turns: 2 },
  }, T);
  cmp('входящий урон (10 - 3)', f.totals.incomingLoss, m.damageTaken);
  cmp('HP игрока в конце', f.totals.playerHpAfter, m.playerHpEnd);
  cmp('обморожение: срок', f.statuses.enemyFrost.turns, m.enemyFrostTurns);
  cmp('обморожение: сила', f.statuses.enemyFrost.amt, m.enemyFrostAmt);
}

// 11. Некромант: сглаз на 4-м ходу (-2 сдвига) + проклятие
{
  const necro = { id: 'necro', name: 'Некромант', trait: 'hex', armor: 0 };
  const below = Object.fromEntries(Array.from({ length: 11 }, (_, k) => [4 + k, 'sword']));
  const { f, m, st } = await scenario('Некромант: 4-й ход, сглаз и проклятие', {
    enemy: necro, enemyHp: 200, enemyAtk: 5, turn: 4, below,
  }, 600);
  cmp('сглаз: штраф сдвигов', 2, f.statuses.nextMovePenalty, 1e-9);
  cmp('сдвиги нового хода', st.maxMoves - 2, m.movesLeft, 1e-9);
  cmp('проклятий в сетке', 1, m.curseTiles, 1e-9);
  cmp('входящий урон', f.totals.incomingLoss, m.damageTaken);
  cmp('HP игрока в конце', f.totals.playerHpAfter, m.playerHpEnd);
}

// 12. Голем: броня 3; Огонь (4) и Молот (4, сквозь броню)
{
  const golem = { id: 'golem', name: 'Голем', trait: 'armor', armor: 3 };
  const { f, m } = await scenario('Голем: Огонь и Молот в верхнем ряду', {
    enemy: golem, enemyHp: 200, enemyAtk: 5, top: ['fire', 'hammer'],
  }, T);
  cmp('урон врагу (2.2 + 4.6)', f.totals.damage.expected, m.dealt);
  cmp('входящий урон', f.totals.incomingLoss, m.damageTaken);
}

// 13. Призрак: уклон 30%; Жало вешает яд даже при уклоне, тик яда тоже может быть уклонившимся
{
  const ghost = { id: 'ghost', name: 'Призрак', trait: 'phase', armor: 0 };
  const { f, m } = await scenario('Призрак: Жало (урон + яд 2/2)', {
    enemy: ghost, enemyHp: 200, enemyAtk: 5, top: ['sting'],
  }, T);
  cmp('урон врагу (удар + тик)', f.totals.damage.expected, m.dealt);
  cmp('яд врага: срок', f.statuses.enemyPoison.turns, m.enemyPoisonTurns);
  cmp('яд врага: сила', f.statuses.enemyPoison.dmg, m.enemyPoisonDmg);
  cmp('входящий урон', f.totals.incomingLoss, m.damageTaken);
}

console.log(problems ? `\nИТОГО: расхождений сверх допуска: ${problems}` : '\nИТОГО: все сценарии в пределах допуска');

// === Проверка исправленных приближений прогноза (были DIFF до правок) ===
console.log('\n=== Исправленные приближения прогноза ===');

// A. Перенесённое Зеркало + Зеркало с ↑+4: бонус ↑+ срабатывает только при успехе Зеркала (40%)
{
  const { f, m } = await scenario('Перенесённое Зеркало + Зеркало с ↑+4', {
    enemy: DUMMY, enemyHp: 200, enemyAtk: 5, reflectNext: true, top: ['mirror'], below: { 4: 'totem' },
  }, T);
  cmp('урон врагу (факт 5 + 0.4x4 = 6.6)', f.totals.damage.expected, m.dealt, 0.1);
  cmp('отражение: бонус ↑+ (ожид. 1.6)', f.enemyAttack.reflectBonus, 1.6, 0.01);
  cmp('входящий урон', f.totals.incomingLoss, m.damageTaken, 0.01);
}

// B. Перенесённое Зеркало + Сеть: при оглушении (40%) reflectNext сохраняется на следующий ход
{
  const { f, m } = await scenario('Перенесённое Зеркало + Сеть: reflectNext после хода', {
    enemy: DUMMY, enemyHp: 200, enemyAtk: 5, reflectNext: true, top: ['web'],
  }, T);
  cmp('шанс reflectNext на след. ход (40%)', f.statuses.reflectNextChance, m.reflectNext, 0.02);
  cmp('reflectNext (детерм. флаг)', f.statuses.reflectNext ? 1 : 0, 0, 1e-9);
  cmp('входящий урон', f.totals.incomingLoss, m.damageTaken, 0.01);
}

// C. Паук + Сеть при старом яде 3/2: если атака не прошла, тикает старый яд (3), если прошла — новый (2)
{
  const spider = { id: 'spider', name: 'Паук', trait: 'venom', armor: 0 };
  const { f, m } = await scenario('Паук + Сеть, у игрока яд 3/2', {
    enemy: spider, enemyHp: 200, enemyAtk: 4, playerHp: 30, top: ['web'],
    playerPoison: { dmg: 3, turns: 2 },
  }, T);
  cmp('входящий урон (факт 0.4x3 + 0.6x6 = 4.8)', f.totals.incomingLoss, m.damageTaken, 0.1);
  cmp('яд игрока: сила (факт 0.4x3 + 0.6x2 = 2.4)', f.statuses.playerPoison.dmg, m.playerPoisonDmg, 0.05);
}

// ===== Новые семейства врагов (этап 4): щит стража, грабёж, охота =====
console.log('\n=== Новые семейства: страж, грабитель, охотник ===');

// D. Страж: щит поглощает урон до HP, затем нарастает в конце хода (+3, до 6)
{
  const warden = { id: 'warden', name: 'Страж', trait: 'warden', armor: 0 };
  const { f, m } = await scenario('Страж: щит 5, Меч (3), атака 4', {
    enemy: warden, enemyHp: 20, enemyShield: 5, enemyAtk: 4, top: ['sword'],
  }, T);
  cmp('сырой урон (в т.ч. в щит)', f.totals.damage.expected, m.dealt);
  cmp('HP-урон сквозь щит', f.totals.hpDamage.expected, 20 - m.enemyHpEnd);
  cmp('щит после хода (ост. + прирост)', f.statuses.enemyShield, m.enemyShieldEnd, 0.1);
  cmp('входящий урон', f.totals.incomingLoss, m.damageTaken);
}

// E. Страж: оглушение останавливает прирост щита и пропускает атаку
{
  const warden = { id: 'warden', name: 'Страж', trait: 'warden', armor: 0 };
  const { f, m } = await scenario('Страж + Сеть: оглушение останавливает щит', {
    enemy: warden, enemyHp: 50, enemyShield: 2, enemyAtk: 5, top: ['web'],
  }, T);
  cmp('щит после хода (0.4x2 + 0.6x5)', f.statuses.enemyShield, m.enemyShieldEnd, 0.05);
  cmp('входящий урон (0.6 x 5)', f.totals.incomingLoss, m.damageTaken, 0.1);
}

// F. Страж: враг со щитом 2 и HP 2 погибает от Меча/яда — атаки нет, щита тоже
{
  const warden = { id: 'warden', name: 'Страж', trait: 'warden', armor: 0 };
  const { f, m } = await scenario('Страж: Меч + яд при щите 2 и HP 2', {
    enemy: warden, enemyHp: 2, enemyShield: 2, enemyAtk: 5, top: ['sword'], enemyPoison: { dmg: 3, turns: 2 },
  }, T);
  cmp('победа (шанс)', 1, m.wins, 1e-9);
  cmp('HP-урон (враг добит)', f.totals.hpDamage.expected, 2 - m.enemyHpEnd);
  cmp('щит после боя', 0, m.enemyShieldEnd, 1e-9);
  cmp('входящий урон (враг мёртв)', 0, m.damageTaken, 1e-9);
}

// G. Мимик-грабитель: крадёт 2 золота при удачном ударе, за победу платит +10
{
  const robber = { id: 'robber', name: 'Мимик', trait: 'robber', armor: 0 };
  const { f, m } = await scenario('Грабитель: золото 10, атака 4 без блока', {
    enemy: robber, enemyHp: 200, enemyAtk: 4, top: [], gold: 10,
  }, T);
  cmp('ожидаемая кража золота', f.totals.goldLoss, 10 - m.goldEnd, 0.01);
  cmp('шанс кражи', 1, f.enemyAttack.stealChance, 1e-9);
  cmp('входящий урон', f.totals.incomingLoss, m.damageTaken);
}
{
  const robber = { id: 'robber', name: 'Мимик', trait: 'robber', armor: 0 };
  const { f, m } = await scenario('Грабитель + Сеть: кража только при удачной атаке', {
    enemy: robber, enemyHp: 200, enemyAtk: 4, top: ['web'], gold: 10,
  }, T);
  cmp('ожидаемая кража (0.6 x 2)', f.totals.goldLoss, 10 - m.goldEnd, 0.05);
  cmp('входящий урон (0.6 x 4)', f.totals.incomingLoss, m.damageTaken, 0.1);
}

// H. Охотник: наказывает за долгую подготовку хода (потрачено 8+ сдвигов)
{
  const hunter = { id: 'hunter', name: 'Охотник', trait: 'hunter', armor: 0 };
  const long = await scenario('Охотник: потрачено 12 сдвигов (атака +3)', {
    enemy: hunter, enemyHp: 200, enemyAtk: 4, maxMoves: 20, movesLeft: 8,
  }, T);
  cmp('бонус охоты', 3, long.f.enemyAttack.hunterBonus, 1e-9);
  cmp('входящий урон (4 + 3)', long.f.totals.incomingLoss, long.m.damageTaken);
  cmp('HP игрока в конце', long.f.totals.playerHpAfter, long.m.playerHpEnd);
  const short = await scenario('Охотник: потрачено 5 сдвигов (без бонуса)', {
    enemy: hunter, enemyHp: 200, enemyAtk: 4, maxMoves: 20, movesLeft: 15,
  }, T);
  cmp('бонус охоты', 0, short.f.enemyAttack.hunterBonus, 1e-9);
  cmp('входящий урон (4)', short.f.totals.incomingLoss, short.m.damageTaken);
}

// 14. Случайные состояния (100 состояний x 300 реальных ходов): средние ошибки прогноза
console.log('\n=== Случайные состояния: 100 состояний x 300 реальных ходов ===');
// Произвольная колода из ВСЕХ генерабельных плиток (включая эпические/легендарные и новые),
// чтобы прогноз сверялся с боем не только на стартовых common/rare плитках.
const ALL_IDS = TILES_DEF.filter(t => t && t.deckRole).map(t => t.id);
function randomDeck(rng) {
  const counts = {};
  const ids = [];
  let guard = 0;
  while (ids.length < 15 && guard++ < 500) {
    const id = ALL_IDS[Math.floor(rng() * ALL_IDS.length)];
    if ((counts[id] || 0) >= 2) continue;
    counts[id] = (counts[id] || 0) + 1;
    ids.push(id);
  }
  return ids;
}
{
  const rng = mulberry32(987654);
  const enemies = [DUMMY, ...ENEMIES];
  const stateCount = 100, trialsPerState = 300;
  const keys = ['hp', 'dmg', 'block', 'enemyPoisonTurns', 'playerPoisonTurns', 'frostTurns', 'enemyFrostAmt', 'enemyShield']; 
  const err = {};
  for (const k of keys) err[k] = [];
  const worst = [];
  for (let s = 0; s < stateCount; s++) {
    // половина состояний — стартовая колода, половина — случайный набор из всех плиток
    const ids = s % 2 === 0 ? buildDeck({ random: rng }).ids : randomDeck(rng);
    const cells = ids.map(id => makeTile(id, TILE_CTX));
    cells.push(null);
    for (let k = cells.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      [cells[k], cells[j]] = [cells[j], cells[k]];
    }
    const enemy = enemies[Math.floor(rng() * enemies.length)];
    const hpMax = 40 + Math.floor(rng() * 25);
    resetMeta();
    state.init();
    const st = state.gameState;
    st.enemy = enemy;
    st.enemyHp = 5 + Math.floor(rng() * 120); st.enemyMaxHp = st.enemyHp;
    st.enemyAtk = 2 + Math.floor(rng() * 10);
    st.enemyShield = Math.floor(rng() * 6);
    st.playerHp = 5 + Math.floor(rng() * (hpMax - 5)); st.playerMaxHp = hpMax;
    st.block = Math.floor(rng() * 8);
    st.enemyPoison = { dmg: Math.floor(rng() * 5), turns: Math.floor(rng() * 4) };
    st.enemyFrost = { amt: Math.floor(rng() * 4), turns: Math.floor(rng() * 4) };
    st.playerPoison = { dmg: Math.floor(rng() * 4), turns: Math.floor(rng() * 4) };
    st.enemyStun = rng() < 0.2;
    st.reflectNext = rng() < 0.2;
    st.turn = 1 + Math.floor(rng() * 8);
    st.grid = cells;
    const desc = `${enemy.id} ehp=${st.enemyHp} eatk=${st.enemyAtk} php=${st.playerHp}/${st.playerMaxHp} block=${st.block} turn=${st.turn} ePoison=${st.enemyPoison.dmg}/${st.enemyPoison.turns} pPoison=${st.playerPoison.dmg}/${st.playerPoison.turns} frost=${st.enemyFrost.amt}/${st.enemyFrost.turns} stun=${st.enemyStun} refl=${st.reflectNext}`;
    const f = forecastTurn(st, state.meta);
    const snap = snapshot(st);
    const m = await measure(st, snap, trialsPerState);
    err.hp.push(m.playerHpEnd - f.totals.playerHpAfter);
    err.dmg.push(m.damageTaken - f.totals.incomingLoss);
    err.block.push(m.blockEnd - f.statuses.block);
    err.enemyPoisonTurns.push(m.enemyPoisonTurns - f.statuses.enemyPoison.turns);
    err.playerPoisonTurns.push(m.playerPoisonTurns - f.statuses.playerPoison.turns);
    err.frostTurns.push(m.enemyFrostTurns - f.statuses.enemyFrost.turns);
    err.enemyFrostAmt.push(m.enemyFrostAmt - f.statuses.enemyFrost.amt);
    err.enemyShield.push(m.enemyShieldEnd - f.statuses.enemyShield);
    worst.push({ abs: Math.abs(err.hp[err.hp.length - 1]), err: err.hp[err.hp.length - 1], desc });
  }
  const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
  const mae = a => a.reduce((s, x) => s + Math.abs(x), 0) / a.length;
  console.log('метрика                 mean(факт-прогноз)   mean|ошибка|');
  for (const k of keys) {
    console.log(`  ${k.padEnd(22)} ${(mean(err[k]) >= 0 ? '+' : '') + f3(mean(err[k])).padStart(9)}            ${f3(mae(err[k]))}`);
  }
  worst.sort((a, b) => b.abs - a.abs);
  console.log('Топ-5 расхождений по HP (среднее по 300 ходам):');
  for (const w of worst.slice(0, 5)) console.log(`  diff=${(w.err >= 0 ? '+' : '') + f3(w.err)} | ${w.desc}`);
}
