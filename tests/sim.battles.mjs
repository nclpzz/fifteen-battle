// Симулятор боёв на реальном state.js (DOM-заглушка) с жадным ботом.
// Запуск: node tests/sim.battles.mjs natural 300 | equal 250 4 | necro 400
// Ничего в игре не меняет; это оценочный «референсный» бот (не оптимальный игрок).
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { ENEMIES, makeEnemy } from '../src/data/enemies.js';
import { makeGrid } from '../src/game/board.js';
import { forecastTurn } from '../src/game/combat.js';
import { mulberry32 } from '../src/game/map.js';
import { levelBonus } from '../src/data/balance.js';

installDomStub();
const state = await loadStateModule('sim');

function resetMeta() {
  const meta = state.meta;
  meta.wins = 0; meta.best = 0; meta.gold = 0; meta.luck = 0;
  meta.inventory = []; meta.itemLv = {}; meta.rareBought = {};
  meta.skills = {}; meta.freeRerolls = 0;
  meta.sound = false;
  for (const k of Object.keys(meta.upgrades)) delete meta.upgrades[k];
  for (const k of Object.keys(state.upgrades)) delete state.upgrades[k];
  // Кампания: у симуляции каждый бой — как в свежей кампании с полным запасом жизней
  if (state.campaign) state.campaign.lives = state.campaign.maxLives;
  return meta;
}

// Оценка позиции перед концом хода (ожидания из forecastTurn)
function evaluate(st, meta) {
  const f = forecastTurn(st, meta);
  if (f.flags.definitelyDeadBeforeAttack) return 1e6 - f.totals.damage.expected * 1e-3;
  const cap = st.enemyHp + (st.enemy.trait === 'regen' ? 2 : 0);
  // hpDamage — фактическое снятие HP; сырой урон сверх него уходит в щит стража (тоже полезен)
  const hpDmg = f.totals.hpDamage ? f.totals.hpDamage.expected : f.totals.damage.expected;
  let score = Math.min(hpDmg, cap);
  if (f.totals.damage.expected > hpDmg) score += (f.totals.damage.expected - hpDmg) * 0.35;
  score += f.totals.heal * 0.9;
  score += f.totals.block * 0.6 + f.statuses.block * 0.35;
  const ep = f.statuses.enemyPoison;
  if (ep && ep.turns > 0) score += ep.dmg * Math.max(0, ep.turns - 1) * 0.5;
  score -= f.totals.incomingLoss * 1.7;
  if (f.totals.playerHpAfter <= 0) score -= 1e5;
  score += f.totals.gold * 0.01 - (f.totals.goldLoss || 0) * 0.05;
  return score;
}

// Жадный бот: пока есть сдвиги — делает лучший одношаговый сдвиг (плитка рядом с пустой клеткой)
function botPlay(st, meta) {
  for (let guard = 0; guard < st.movesLeft; guard++) {
    const empty = st.grid.indexOf(null);
    if (empty < 0) break;
    const base = evaluate(st, meta);
    const candidates = [];
    if (empty >= 4) candidates.push(empty - 4);
    if (empty < 12) candidates.push(empty + 4);
    if (empty % 4 > 0) candidates.push(empty - 1);
    if (empty % 4 < 3) candidates.push(empty + 1);
    let bestI = -1, bestScore = base + 1e-9;
    for (const i of candidates) {
      const t = st.grid[i];
      if (!t) continue;
      st.grid[empty] = t; st.grid[i] = null;
      const sc = evaluate(st, meta);
      st.grid[i] = t; st.grid[empty] = null;
      if (sc > bestScore) { bestScore = sc; bestI = i; }
    }
    if (bestI < 0) break;
    const t = st.grid[bestI];
    st.grid[empty] = t; st.grid[bestI] = null;
    st.movesLeft--;
  }
}

async function battle(enemy, { adapt = true, wins = 0, maxTurns = 60, itemLv = {}, seed = null } = {}) {
  const originalRandom = Math.random;
  if (seed != null) Math.random = mulberry32(seed); // парные seed'ы: ON/OFF сравниваются на тех же боях
  try {
    const meta = resetMeta();
    state.init();
    Object.assign(meta.itemLv, itemLv); // профиль покупок из лавки (влияет на HP/сдвиги/крит/стартовый блок)
    const st = state.gameState;
    if (Object.keys(itemLv).length) {
      // init() сбрасывает профиль забега — применяем покупки после него (HP/сдвиги/стартовый блок)
      st.playerMaxHp = state.baseMaxHp();
      st.playerHp = st.playerMaxHp;
      st.maxMoves = state.baseMaxMoves();
      st.movesLeft = st.maxMoves;
      st.block = levelBonus(meta.itemLv.armor || 0);
    }
    state.runStats.wins = wins;
    st.enemy = enemy;
    st.enemyHp = enemy.hp; st.enemyMaxHp = enemy.hp; st.enemyAtk = enemy.atk;
    st.enemyShield = 0;
    st.grid = makeGrid({ upgrades: {}, meta, enemy: adapt ? enemy : null });
    st.busy = false; st.gameOver = false; st.turn = 1;
    let turns = 0, curseSeen = false, curseTurn = 0;
    while (!st.gameOver && turns < maxTurns) {
      botPlay(st, meta);
      await state.endTurn();
      turns++;
      if (!curseSeen && st.grid.some(t => t && t.id === 'curse')) { curseSeen = true; curseTurn = turns; }
    }
    return {
      won: st.gameOver === true && st.enemyHp <= 0, turns, playerHp: st.playerHp, enemyHp: st.enemyHp,
      curseSeen, curseTurn, timeout: !st.gameOver, gold: state.meta.gold,
    };
  } finally {
    Math.random = originalRandom;
  }
}

function summarize(list) {
  const n = list.length;
  const wins = list.filter(r => r.won);
  const losses = list.filter(r => !r.won);
  const avg = arr => arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : 0;
  return {
    n,
    winPct: 100 * wins.length / n,
    turns: avg(list.map(r => r.turns)),
    turnsWin: avg(wins.map(r => r.turns)),
    turnsLose: avg(losses.map(r => r.turns)),
    hpLeftWin: avg(wins.map(r => r.playerHp)),
    enemyHpLeftLose: avg(losses.map(r => r.enemyHp)),
    timeouts: list.filter(r => r.timeout).length,
  };
}
const f2 = x => x.toFixed(2);

function scaledEnemy(base, wins) {
  return {
    ...base, armor: base.armor || 0,
    hp: base.hp + 20 * wins,
    atk: base.atk + Math.floor(wins / 2),
    reward: base.reward + 2 * wins,
  };
}

// Примерный профиль покупок к k-й победе (траты в пределах суммарной награды за прошлые бои)
function profileFor(k) {
  const P = [
    {},
    { heart: 1 },
    { heart: 1, sandglass: 1 },
    { heart: 1, sandglass: 1, armor: 1, crit: 1 },
    { heart: 2, sandglass: 1, armor: 1, crit: 1 },
    { heart: 2, sandglass: 2, armor: 1, crit: 2 },
    { heart: 2, sandglass: 2, armor: 2, crit: 2 },
    { heart: 3, sandglass: 3, armor: 2, crit: 2 },
  ];
  return P[Math.min(k, P.length - 1)];
}

const [scenario = 'natural', arg1 = '200', arg2 = '4', arg3 = ''] = process.argv.slice(2);
const N = Math.max(10, parseInt(arg1, 10) || 200);
const enemyFilter = arg3 ? arg3.split(',').map(s => s.trim()).filter(Boolean) : null;

if (scenario === 'natural' || scenario === 'adapt') {
  console.log(`=== Прогресс забега: wins=0..${ENEMIES.length - 1}, ${N} боёв на врага, адаптация вкл/выкл ===`);
  console.log('wins enemy   hp  atk | adapt ON: win% turns hpLeft | adapt OFF: win% turns hpLeft | dWin%');
  let sumDelta = 0, tested = 0;
  for (let k = 0; k < ENEMIES.length; k++) {
    const enemy = makeEnemy(k);
    if (enemyFilter && !enemyFilter.includes(enemy.id)) continue;
    tested++;
    const on = [], off = [];
    for (let i = 0; i < N; i++) {
      const seed = 900000 + k * 100003 + i; // одинаковый seed для ON и OFF — парное сравнение
      on.push(await battle(enemy, { adapt: true, wins: k, seed }));
      off.push(await battle(enemy, { adapt: false, wins: k, seed }));
    }
    const a = summarize(on), b = summarize(off);
    const delta = a.winPct - b.winPct;
    sumDelta += delta;
    console.log(`${k}    ${enemy.id.padEnd(7)} ${String(enemy.hp).padStart(3)} ${String(enemy.atk).padStart(3)} | ` +
      `${f2(a.winPct).padStart(5)}% ${f2(a.turns)} ${f2(a.hpLeftWin)} | ` +
      `${f2(b.winPct).padStart(5)}% ${f2(b.turns)} ${f2(b.hpLeftWin)} | ${delta >= 0 ? '+' : ''}${f2(delta)}`);
    if (scenario === 'natural') {
      console.log(`      on : turnsWin=${f2(a.turnsWin)} turnsLose=${f2(a.turnsLose)} hpLeftWin=${f2(a.hpLeftWin)} enemyHpLose=${f2(a.enemyHpLeftLose)} timeouts=${a.timeouts}`);
      console.log(`      off: turnsWin=${f2(b.turnsWin)} turnsLose=${f2(b.turnsLose)} hpLeftWin=${f2(b.hpLeftWin)} enemyHpLose=${f2(b.enemyHpLeftLose)} timeouts=${b.timeouts}`);
    }
  }
  console.log(`Средняя разница win% от адаптации: ${(sumDelta / Math.max(1, tested)) >= 0 ? '+' : ''}${f2(sumDelta / Math.max(1, tested))}`);
}

if (scenario === 'up') {
  console.log(`=== Прогресс забега с покупками (wins=0..${ENEMIES.length - 1}, ${N} боёв на врага, адаптация вкл/выкл) ===`);
  console.log('wins enemy   hp  atk items               | ON: win% turnsWin turnsLose hpLeft | OFF: win% | dWin%');
  let sumDelta = 0;
  for (let k = 0; k < ENEMIES.length; k++) {
    const enemy = makeEnemy(k);
    if (enemyFilter && !enemyFilter.includes(enemy.id)) continue;
    const itemLv = profileFor(k);
    const on = [], off = [];
    for (let i = 0; i < N; i++) {
      const seed = 700000 + k * 100003 + i;
      on.push(await battle(enemy, { adapt: true, wins: k, itemLv, seed }));
      off.push(await battle(enemy, { adapt: false, wins: k, itemLv, seed }));
    }
    const a = summarize(on), b = summarize(off);
    const delta = a.winPct - b.winPct;
    sumDelta += delta;
    const items = Object.entries(itemLv).map(([id, lv]) => `${id}${lv}`).join(',') || '-';
    console.log(`${k}    ${enemy.id.padEnd(7)} ${String(enemy.hp).padStart(3)} ${String(enemy.atk).padStart(3)} ${items.padEnd(19)} | ` +
      `${f2(a.winPct).padStart(5)}% ${f2(a.turnsWin)} ${f2(a.turnsLose)} ${f2(a.hpLeftWin)} | ${f2(b.winPct).padStart(5)}% | ${delta >= 0 ? '+' : ''}${f2(delta)}`);
  }
  if (!enemyFilter) console.log(`Средняя разница win% от адаптации: ${(sumDelta / ENEMIES.length) >= 0 ? '+' : ''}${f2(sumDelta / ENEMIES.length)}`);
}

if (scenario === 'equal') {
  const W = parseInt(arg2, 10) || 4;
  console.log(`=== Все враги при одинаковой прокачке wins=${W} (HP +${20 * W}, атака +${Math.floor(W / 2)}), ${N} боёв на врага ===`);
  console.log('enemy     hp  atk trait  | adapt ON win% turns hpLeft | adapt OFF win% turns');
  for (const base of ENEMIES) {
    if (enemyFilter && !enemyFilter.includes(base.id)) continue;
    const enemy = scaledEnemy(base, W);
    const on = [], off = [];
    for (let i = 0; i < N; i++) {
      const seed = 500000 + ENEMIES.indexOf(base) * 100003 + i;
      on.push(await battle(enemy, { adapt: true, wins: W, seed }));
      off.push(await battle(enemy, { adapt: false, wins: W, seed }));
    }
    const a = summarize(on), b = summarize(off);
    console.log(`${base.id.padEnd(9)} ${String(enemy.hp).padStart(3)} ${String(enemy.atk).padStart(3)} ${String(base.trait || '-').padEnd(6)} | ` +
      `${f2(a.winPct).padStart(5)}% ${f2(a.turns)} ${f2(a.hpLeftWin)} | ${f2(b.winPct).padStart(5)}% ${f2(b.turns)}`);
  }
}

if (scenario === 'nodes') {
  // Обычный / элита / босс на естественной позиции врага (k = его индекс в ENEMIES):
  // проверка, что множители узлов не превращают прокачанного врага в стену.
  console.log(`=== Обычный / элита / босс на естественной позиции (${N} боёв, адаптация вкл, профиль покупок) ===`);
  console.log('enemy     normal: win% turns | elite: win% turns | boss: win% turns');
  for (let k = 0; k < ENEMIES.length; k++) {
    const base = ENEMIES[k];
    if (enemyFilter && !enemyFilter.includes(base.id)) continue;
    const variants = [makeEnemy(k), makeEnemy(k, Math.random, { type: 'elite' }), makeEnemy(k, Math.random, { type: 'boss' })];
    const itemLv = profileFor(k);
    const cells = [];
    for (let v = 0; v < variants.length; v++) {
      const rows = [];
      for (let i = 0; i < N; i++) {
        rows.push(await battle(variants[v], { adapt: true, wins: k, itemLv, seed: 410000 + k * 10007 + v * 1000 + i }));
      }
      const s = summarize(rows);
      cells.push(`${f2(s.winPct).padStart(5)}% ${f2(s.turns).padStart(5)}`);
    }
    console.log(`${base.id.padEnd(9)} ${cells.join(' | ')}`);
  }
}

if (scenario === 'necro') {
  const W = parseInt(arg2, 10) || 5;
  const necro = scaledEnemy(ENEMIES.find(e => e.id === 'necro'), W);
  const clone = { ...necro, id: 'necro_clone', trait: null, traitDesc: '' };
  const list = [];
  for (let i = 0; i < N; i++) list.push(await battle(necro, { adapt: true, wins: W, seed: 300000 + i }));
  const listClone = [];
  for (let i = 0; i < N; i++) listClone.push(await battle(clone, { adapt: true, wins: W, seed: 300000 + i }));
  const a = summarize(list), b = summarize(listClone);
  const cursed = list.filter(r => r.curseSeen);
  console.log(`=== Некромант vs клон без черт (wins=${W}, hp=${necro.hp}, atk=${necro.atk}), ${N} боёв ===`);
  console.log(`necromancer (hex): win%=${f2(a.winPct)} turns=${f2(a.turns)} turnsWin=${f2(a.turnsWin)} turnsLose=${f2(a.turnsLose)} hpLeftWin=${f2(a.hpLeftWin)}`);
  console.log(`clone (без hex)  : win%=${f2(b.winPct)} turns=${f2(b.turns)} turnsWin=${f2(b.turnsWin)} turnsLose=${f2(b.turnsLose)} hpLeftWin=${f2(b.hpLeftWin)}`);
  console.log(`Курс проклятия: P(бой дошёл до 4-го хода и получил проклятие)=${f2(100 * cursed.length / N)}%`);
  if (cursed.length) {
    const c = summarize(cursed);
    const noCurse = list.filter(r => !r.curseSeen);
    console.log(`  с проклятием:  n=${c.n} win%=${f2(c.winPct)} turns=${f2(c.turns)} turnsWin=${f2(c.turnsWin)}`);
    if (noCurse.length) {
      const nc = summarize(noCurse);
      console.log(`  без проклятия: n=${nc.n} win%=${f2(nc.winPct)} turns=${f2(nc.turns)} (в основном бои, кончившиеся до 4-го хода)`);
    }
  }
}
