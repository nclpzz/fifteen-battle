// Адресный сценарий P1.2: стартовая ветка забега (обычный гоблин стартового узла акта 1)
// с выключенным и включённым экспериментом темпа первого боя. Парные seed'ы: один и тот же
// поток случайности в обоих вариантах. Запуск: node tests/sim.experiment.mjs [N=200]
// Сравниваются: ходы до драфта, победы, золото после боя и доступность «Обмена» в первой лавке.
// Это референсный жадный бот, а не живой игрок: числа годятся для сравнения вариантов между
// собой, но НЕ для выводов об удержании людей.
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { forecastTurn } from '../src/game/combat.js';
import { mulberry32 } from '../src/game/map.js';
import { FIRST_BATTLE_HP_EXPERIMENT, levelBonus } from '../src/data/balance.js';
import { firstShopSwapPromise } from '../src/game/shop.js';

installDomStub();
const state = await loadStateModule('simexp');

function resetProfile() {
  const meta = state.meta;
  meta.gold = 0; meta.luck = 0; meta.inventory = []; meta.itemLv = {}; meta.rareBought = {};
  meta.skills = {}; meta.freeRerolls = 0; meta.sound = false;
  for (const k of Object.keys(meta.upgrades)) delete meta.upgrades[k];
  if (state.campaign) state.campaign.lives = state.campaign.maxLives;
}

function evaluate(st, meta) {
  const f = forecastTurn(st, meta);
  if (f.flags.definitelyDeadBeforeAttack) return 1e6 - f.totals.damage.expected * 1e-3;
  const cap = st.enemyHp + (st.enemy.trait === 'regen' ? 2 : 0);
  const hpDmg = f.totals.hpDamage ? f.totals.hpDamage.expected : f.totals.damage.expected;
  let score = Math.min(hpDmg, cap);
  if (f.totals.damage.expected > hpDmg) score += (f.totals.damage.expected - hpDmg) * 0.35;
  score += f.totals.heal * 0.9 + f.totals.block * 0.6 + f.statuses.block * 0.35;
  const ep = f.statuses.enemyPoison;
  if (ep && ep.turns > 0) score += ep.dmg * Math.max(0, ep.turns - 1) * 0.5;
  score -= f.totals.incomingLoss * 1.7;
  if (f.totals.playerHpAfter <= 0) score -= 1e5;
  score += f.totals.gold * 0.01 - (f.totals.goldLoss || 0) * 0.05;
  return score;
}

function botPlay(st, meta) {
  for (let guard = 0; guard < st.movesLeft; guard++) {
    const empty = st.grid.indexOf(null);
    if (empty < 0) break;
    const base = evaluate(st, meta);
    const candidates = [empty - 4, empty + 4, empty - 1, empty + 1]
      .filter((i, k) => i >= 0 && i < 16 && st.grid[i] && !(k < 2 && (i < 0 || i > 15)));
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

// Один старт забега: init → бой с первым врагом → до драфта (или поражения)
async function runStart(seed, experiment) {
  FIRST_BATTLE_HP_EXPERIMENT.enabled = experiment;
  const original = Math.random;
  Math.random = mulberry32(seed);
  try {
    resetProfile();
    state.init();
    const st = state.gameState;
    st.tutorial = null;
    const startHp = st.enemy.hp;
    let turns = 0;
    while (!st.gameOver && turns < 60) {
      botPlay(st, state.meta);
      await state.endTurn();
      turns++;
    }
    const won = st.enemyHp <= 0 && st.phase === 'draft';
    const gold = state.meta.gold;
    const swap = firstShopSwapPromise({ meta: state.meta, run: state.runStats });
    return { startHp, won, turns, gold, swapEnough: !!(swap && swap.enough), hpLeft: st.playerHp };
  } finally {
    Math.random = original;
  }
}

const N = Math.max(10, parseInt(process.argv[2] || '200', 10));
const rows = [];
for (let i = 0; i < N; i++) {
  const seed = 1234000 + i; // один seed на пару ON/OFF
  const off = await runStart(seed, false);
  const on = await runStart(seed, true);
  rows.push({ off, on });
}
FIRST_BATTLE_HP_EXPERIMENT.enabled = false;

const median = arr => {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const avg = arr => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const pct = (num, den) => (den ? (100 * num / den) : 0);

const offWin = rows.filter(r => r.off.won);
const onWin = rows.filter(r => r.on.won);
console.log(`=== Эксперимент темпа стартового боя (${N} парных seed'ов, гоблин акта 1) ===`);
console.log(`HP стартового гоблина: OFF=${rows[0].off.startHp}  ON=${rows[0].on.startHp}`);
console.log(`победы: OFF ${pct(offWin.length, N).toFixed(1)}%  ON ${pct(onWin.length, N).toFixed(1)}%  (Δ ${(pct(onWin.length, N) - pct(offWin.length, N)).toFixed(1)} п.п.)`);
console.log(`ходы до драфта (победы): OFF медиана ${median(offWin.map(r => r.off.turns))} (среднее ${avg(offWin.map(r => r.off.turns)).toFixed(2)})` +
  `  ON медиана ${median(onWin.map(r => r.on.turns))} (среднее ${avg(onWin.map(r => r.on.turns)).toFixed(2)})`);
console.log(`золото после боя: OFF среднее ${avg(rows.map(r => r.off.gold)).toFixed(1)}  ON ${avg(rows.map(r => r.on.gold)).toFixed(1)}`);
console.log(`«Обмен» по карману в первой лавке: OFF ${pct(rows.filter(r => r.off.swapEnough).length, N).toFixed(1)}%` +
  `  ON ${pct(rows.filter(r => r.on.swapEnough).length, N).toFixed(1)}%` +
  `  (Δ ${(pct(rows.filter(r => r.on.swapEnough).length, N) - pct(rows.filter(r => r.off.swapEnough).length, N)).toFixed(1)} п.п.)`);
console.log('Напоминание: это бот, а не живой игрок — числа сравнивают варианты между собой и не заменяют проверку с людьми.');
