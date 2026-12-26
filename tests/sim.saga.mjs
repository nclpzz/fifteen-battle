// Сравнительная симуляция забегов: СТАРЫЙ поток (линейные бои, случайная колода каждый бой,
// лавка после каждой победы) vs НОВЫЙ (карта с узлами, постоянная колода, трофеи, костры, лавки на карте).
// Бот один и тот же (жадные сдвиги из sim.battles.mjs). HP между боями сохраняется в обоих потоках.
// Запуск: node tests/sim.saga.mjs [N=200]
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { makeEnemy } from '../src/data/enemies.js';
import { makeGrid, rollDraftOffers } from '../src/game/board.js';
import { availableNodes, nodeAt, mulberry32 } from '../src/game/map.js';
import { forecastTurn } from '../src/game/combat.js';
import { ENEMIES } from '../src/data/enemies.js';

installDomStub();
const state = await loadStateModule('simsaga');
const N = Math.max(20, parseInt(process.argv[2] || '200', 10));

// ===== Жадный бот (как в sim.battles.mjs) =====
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

function resetMeta() {
  const meta = state.meta;
  meta.wins = 0; meta.best = 0; meta.gold = 0; meta.luck = 0;
  meta.inventory = []; meta.itemLv = {}; meta.rareBought = {};
  meta.skills = {}; meta.freeRerolls = 0;
  meta.sound = false;
  for (const k of Object.keys(meta.upgrades)) delete meta.upgrades[k];
  for (const k of Object.keys(state.upgrades)) delete state.upgrades[k];
  // Кампания: расчёт баланса не должен упираться в лимит жизней (3 смерти = конец кампании)
  if (state.campaign) state.campaign.lives = state.campaign.maxLives;
  return meta;
}

// Профиль покупок (как в sim.battles.mjs): применяем «ступень» прокачки
const PROFILE = [
  {}, { heart: 1 }, { heart: 1, sandglass: 1 },
  { heart: 1, sandglass: 1, armor: 1, crit: 1 },
  { heart: 2, sandglass: 1, armor: 1, crit: 1 },
  { heart: 2, sandglass: 2, armor: 1, crit: 2 },
  { heart: 2, sandglass: 2, armor: 2, crit: 2 },
  { heart: 3, sandglass: 3, armor: 2, crit: 2 },
];
// Цены берём из настоящего каталога лавки (shop.js), чтобы профиль покупок совпадал с игрой.
import { shopCatalog } from '../src/game/shop.js';
const CATALOG = shopCatalog();
const COSTS = {};
for (const id of ['heart', 'sandglass', 'armor', 'crit']) {
  const good = CATALOG.find(g => g.id === id);
  COSTS[id] = good ? good.costs.slice() : [];
}
function profileStepCost(step) {
  const prev = PROFILE[step - 1] || {};
  const next = PROFILE[step] || {};
  let cost = 0;
  for (const [id, lv] of Object.entries(next)) {
    const grown = lv - (prev[id] || 0);
    for (let l = 0; l < grown; l++) cost += COSTS[id] ? COSTS[id][(prev[id] || 0) + l] : 0;
  }
  return cost;
}
function applyProfileStep(st, meta, step) {
  const prev = PROFILE[step - 1] || {};
  const next = PROFILE[step] || {};
  for (const [id, lv] of Object.entries(next)) {
    const grown = lv - (prev[id] || 0);
    if (!grown) continue;
    meta.itemLv[id] = lv;
    if (id === 'heart') { st.playerMaxHp += 10 * grown; st.playerHp += 10 * grown; }
  }
}

// ===== СТАРЫЙ поток: линейные бои, случайная колода, «лавка» = ступень профиля после каждой победы =====
async function runOld() {
  const meta = resetMeta();
  state.init();
  const st = state.gameState;
  st.playerHp = 40; st.playerMaxHp = 40;
  let gold = 0, step = 0;
  // Линейный режим тоже использует ту же кампанию с тремя жизнями.
  for (let wins = 0; wins < 30; wins++) {
    const enemy = makeEnemy(wins);
    let won = false;
    let attempts = 0;
    while (!won && attempts++ < 3) {
      meta.gold = gold;
      st.enemy = enemy;
      st.enemyHp = enemy.hp; st.enemyMaxHp = enemy.hp; st.enemyAtk = enemy.atk;
      st.grid = makeGrid({ upgrades: {}, meta, enemy });
      st.busy = false; st.gameOver = false; st.turn = 1; st.phase = 'battle';
      st.block = 0; st.movesLeft = st.maxMoves;
      let guard = 0;
      while (!st.gameOver && guard++ < 60) {
        botPlay(st, meta);
        await state.endTurn(); // DOM-заглушка исполняет таймеры сразу
        if (st.enemyHp <= 0 && st.gameOver) break;
      }
      if (st.enemyHp <= 0 && st.gameOver) {
        won = true;
        break;
      }
      if (st.phase === 'gameover' && (state.campaign?.lives || 0) > 0) {
        // Поражение расходует жизнь и 30% золота; продолжение даёт полный HP
        // и повторяет тот же бой, как в актуальном интерфейсе.
        gold = meta.gold;
        state.resultAction();
        continue;
      }
      break;
    }
    if (won) {
      gold = meta.gold + enemy.reward + 2 * wins + Math.floor(Math.max(0, st.playerHp) / 10);
      meta.gold = gold;
      // Лавка после каждой победы: ступень профиля, если хватает золота.
      while (step + 1 < PROFILE.length && gold >= profileStepCost(step + 1)) {
        step++;
        gold -= profileStepCost(step);
        meta.gold = gold;
        applyProfileStep(st, meta, step);
      }
      continue;
    }
    return { wins, gold: meta.gold, acts: 1, drafts: 0, dead: true };
  }
  return { wins: 30, gold, acts: 1, drafts: 0, dead: false };
}
// ===== НОВЫЙ поток: карта, постоянная колода, трофеи, костры, лавки-узлы =====
function tileScore(id, extra = 0) {
  const def = { sword: 4, axe: 5, fire: 4, poison: 2, dagger: 3, meteor: 6, runes: 3, power: 2,
    totem: 4, heal: 4, potion: 7, shield: 3, bomb: 6, ice: 2, fang: 3, chaos: 4, meat: 3,
    star: 2, hammer: 4, xbow: 4, mirror: 2, sting: 3.5, web: 2, chest: 4, herb: 3.5, crown: 5,
    // новые плитки этапа редкостей
    snare: 3, echo: 3, spikes: 3, scale: 3, berserk: 5, plague: 4, prism: 3 }[id];
  const base = def === undefined ? 0 : def;
  return base + extra;
}

// заточка копии i колоды (массив run.deckUps параллелен run.deck)
function deckUpsAt(run, i) {
  return (Array.isArray(run.deckUps) && Number.isFinite(run.deckUps[i]) && run.deckUps[i]) || 0;
}

function handleDraft(st, run) {
  if (st.phase !== 'draft' || !st.draft) return;
  // лучший оффер по ценности
  let bestIdx = -1, bestScore = -1;
  st.draft.offers.forEach((id, idx) => {
    const s = tileScore(id);
    if (s > bestScore) { bestScore = s; bestIdx = idx; }
  });
  if (bestIdx < 0) { state.skipDraft(); return; }
  const offerId = st.draft.offers[bestIdx];
  // самая слабая плитка колоды (не единственная лечащая — не усложняем: просто минимум)
  let victimIdx = 0, victimScore = Infinity;
  run.deck.forEach((id, i) => {
    const s = tileScore(id, deckUpsAt(run, i));
    if (s < victimScore) { victimScore = s; victimIdx = i; }
  });
  if (bestScore > victimScore + 0.4) {
    state.pickDraftOffer(bestIdx);
    state.deckTilePick(run.deck[victimIdx]);
  } else {
    state.skipDraft();
  }
}

async function runNew() {
  const meta = resetMeta();
  state.init();
  const st = state.gameState;
  const run = state.runStats;
  let step = 0, guard = 0;
  while (guard++ < 400) {
    if (st.phase === 'battle') {
      botPlay(st, meta);
      await state.endTurn();
      continue;
    }
    if (st.phase === 'gameover') {
      // В реальной кампании поражение при оставшихся жизнях не завершает забег:
      // игрок нажимает «Продолжить» и повторяет тот же бой с полным HP.
      // Симулятор обязан учитывать эту механику, иначе искусственно занижает глубину забега.
      if ((state.campaign?.lives || 0) > 0) {
        state.resultAction();
        continue;
      }
      break;
    }
    if (st.phase === 'draft') { handleDraft(st, run); continue; }
    if (st.phase === 'map') {
      const av = availableNodes(run.map);
      if (!av.length) break; // застряли (не должно случаться)
      let choice = null;
      // стратегия: костёр при средне-низком HP > лавка по профилю > сокровищница > бой > элита
      const treasure = av.find(n => n.type === 'treasure');
      const campfire = av.find(n => n.type === 'campfire');
      const shop = av.find(n => n.type === 'shop');
      const battle = av.find(n => n.type === 'battle');
      const elite = av.find(n => n.type === 'elite');
      if (campfire && st.playerHp < st.playerMaxHp * 0.7) choice = campfire;
      else if (shop && step + 1 < PROFILE.length && meta.gold >= profileStepCost(step + 1)) choice = shop;
      else if (treasure) choice = treasure;
      else if (battle) choice = battle;
      else if (campfire) choice = campfire;
      else if (shop) choice = shop;
      else if (elite) choice = elite;
      else choice = av[0];
      state.enterNode(choice.id);
      continue;
    }
    if (st.phase === 'shop') {
      // покупаем следующую ступень профиля, если хватает золота
      while (step + 1 < PROFILE.length && meta.gold >= profileStepCost(step + 1)) {
        step++;
        meta.gold -= profileStepCost(step);
        applyProfileStep(st, meta, step);
      }
      state.openMap();
      continue;
    }
    if (st.phase === 'campfire') {
      if (st.playerHp < st.playerMaxHp * 0.6) state.campfireChoice('rest');
      else {
        state.campfireChoice('train');
        // тренируем самый сильный атакующий id колоды
        let bestIdx = 0, bestS = -1;
        // тренируем конкретную копию — самую сильную с учётом её заточки
        run.deck.forEach((id, i) => {
          const s = tileScore(id, deckUpsAt(run, i));
          if (s > bestS) { bestS = s; bestIdx = i; }
        });
        state.deckTilePick(bestIdx);
      }
      continue;
    }
    break;
  }
  const won = st.enemyHp <= 0 && st.gameOver;
  return { wins: run.wins - (won ? 0 : 0), gold: meta.gold, acts: run.map.act, drafts: run.draftsTaken, dead: !won };
}

function stats(list) {
  const avg = f => list.length ? list.reduce((s, x) => s + f(x), 0) / list.length : 0;
  const res = { n: list.length, avgWins: avg(x => x.wins), avgActs: avg(x => x.acts), avgDrafts: avg(x => x.drafts) };
  for (const k of [1, 3, 5, 8, 10, 12]) res['p>=' + k] = 100 * list.filter(x => x.wins >= k).length / list.length;
  return res;
}
const f2 = x => x.toFixed(2);

const oldRuns = [], newRuns = [];
for (let i = 0; i < N; i++) {
  // Детерминированные seed'ы на прогон: сравнение «до/после» не дрожит от случайности
  const originalRandom = Math.random;
  Math.random = mulberry32(111000 + i);
  oldRuns.push(await runOld());
  Math.random = mulberry32(222000 + i);
  newRuns.push(await runNew());
  Math.random = originalRandom;
}
const A = stats(oldRuns), B = stats(newRuns);

console.log(`=== Забеги: старый поток vs карта+колода (${N} прогонов, бот одинаков, HP переносится) ===`);
console.log('метрика                          старый         новый');
console.log(`средняя глубина (победы)          ${f2(A.avgWins).padStart(6)}        ${f2(B.avgWins).padStart(6)}`);
console.log(`средний акт                      ${f2(A.avgActs).padStart(6)}        ${f2(B.avgActs).padStart(6)}`);
console.log(`среднее трофеев в колоду          ${f2(A.avgDrafts).padStart(6)}        ${f2(B.avgDrafts).padStart(6)}`);
for (const k of [1, 3, 5, 8, 10, 12]) {
  console.log(`P(забег >= ${String(k).padStart(2)} побед)           ${f2(A['p>=' + k]).padStart(5)}%       ${f2(B['p>=' + k]).padStart(5)}%`);
}
console.log('\n(профиль покупок одинаков; лавка в старом — после каждого боя, в новом — только в узлах 🏺)');
