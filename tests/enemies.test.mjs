// Автотесты этапа 4: кривая сложности врагов, элита/босс, новые семейства
// (страж-щитоносец, мимик-грабитель, охотник), прогноз против реального endTurn(),
// статистика адаптации стартовой колоды.
// Запуск: node tests/enemies.test.mjs   (или node --test tests/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { ENEMIES, ENEMY_DECK_ADAPTATION, makeEnemy } from '../src/data/enemies.js';
import {
  ENEMY_SCALING, ELITE_MODIFIERS, BOSS_MODIFIERS, STARTER_RARITY_FACTOR,
  WARDEN_SHIELD_GAIN, WARDEN_SHIELD_CAP, ROBBER_STEAL, ROBBER_LOOT_BONUS,
  HUNTER_MOVE_THRESHOLD, HUNTER_ATTACK_BONUS,
} from '../src/data/balance.js';
import { TILES_DEF } from '../src/data/items.js';
import { buildDeck, makeTile } from '../src/game/board.js';
import { forecastTurn } from '../src/game/combat.js';
import { mulberry32 } from '../src/game/map.js';

const TILE_CTX = { upgrades: {}, meta: { rareBought: {} } };
const META = { itemLv: {}, rareBought: {}, gold: 0 };
const KNOWN_TRAITS = ['regen', 'venom', 'drain', 'hex', 'armor', 'rage', 'phase', 'warden', 'robber', 'hunter'];

function tile(id) { return makeTile(id, TILE_CTX); }
function gridOf(top = [], below = {}) {
  const grid = new Array(16).fill(null);
  for (let col = 0; col < 4; col++) if (top[col]) grid[col] = tile(top[col]);
  for (const [idx, spec] of Object.entries(below)) grid[Number(idx)] = tile(spec);
  return grid;
}
function dummyEnemy(trait = null, extra = {}) {
  return { id: 'dummy', name: 'Манекен', icon: '🎯', hp: 500, atk: 5, reward: 0, trait, traitDesc: '', armor: 0, ...extra };
}
function forecastState(overrides = {}) {
  return {
    grid: overrides.grid || gridOf(),
    enemy: overrides.enemy || dummyEnemy(),
    enemyHp: overrides.enemyHp ?? 100,
    enemyMaxHp: overrides.enemyMaxHp ?? (overrides.enemyHp ?? 100),
    enemyAtk: overrides.enemyAtk ?? 5,
    enemyShield: overrides.enemyShield ?? 0,
    block: overrides.block ?? 0,
    enemyPoison: overrides.enemyPoison ?? { dmg: 0, turns: 0 },
    enemyFrost: overrides.enemyFrost ?? { amt: 0, turns: 0 },
    playerPoison: overrides.playerPoison ?? { dmg: 0, turns: 0 },
    enemyStun: overrides.enemyStun ?? false,
    reflectNext: overrides.reflectNext ?? false,
    enemyAtkCut: overrides.enemyAtkCut ?? 0,
    playerHp: overrides.playerHp ?? 40,
    playerMaxHp: overrides.playerMaxHp ?? 40,
    nextMovePenalty: overrides.nextMovePenalty ?? 0,
    movesLeft: overrides.movesLeft ?? 14,
    maxMoves: overrides.maxMoves ?? 20,
    turn: overrides.turn ?? 1,
  };
}
function assertClose(actual, expected, msg, eps = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= eps, `${msg}: получено ${actual}, ожидалось ${expected}`);
}

// ===== Роспись врагов и кривая сложности =====

test('Роспись врагов: 11 семейств с корректными полями и метками особенностей', () => {
  assert.equal(ENEMIES.length, 11, 'восемь прежних врагов + три новых семейства');
  const ids = new Set();
  for (const e of ENEMIES) {
    assert.ok(e.id && !ids.has(e.id), `уникальный id: ${e.id}`);
    ids.add(e.id);
    assert.ok(e.name && e.icon, `${e.id}: имя и иконка`);
    assert.ok(e.hp > 0 && e.atk > 0 && e.reward > 0, `${e.id}: характеристики положительны`);
    if (e.trait) {
      assert.ok(KNOWN_TRAITS.includes(e.trait), `${e.id}: неизвестная особенность ${e.trait}`);
      assert.ok(e.traitDesc && e.traitDesc.length > 5, `${e.id}: описание особенности для игрока`);
    }
    if (e.trait === 'armor') assert.ok(e.armor > 0, `${e.id}: броня указана`);
  }
  const byId = id => ENEMIES.find(e => e.id === id);
  assert.equal(byId('warden').trait, 'warden');
  assert.equal(byId('robber').trait, 'robber');
  assert.equal(byId('hunter').trait, 'hunter');
  // Кривая сложности естественного забега: без стен с гигантским HP/атакой
  for (let k = 0; k < ENEMIES.length; k++) {
    const e = makeEnemy(k);
    assert.ok(e.hp >= 70 && e.hp <= 180, `${e.id} на ходе ${k}: HP ${e.hp} вне плавной кривой`);
    assert.ok(e.atk >= 3 && e.atk <= 7, `${e.id} на ходе ${k}: атака ${e.atk} вне плавной кривой`);
    assert.ok(e.reward >= 9 && e.reward <= 45, `${e.id} на ходе ${k}: награда ${e.reward}`);
  }
  assert.equal(ENEMY_SCALING.hpPerWin, 7, 'плавный рост HP за победу');
  assert.equal(ENEMY_SCALING.atkWinsStep, 4, '+1 атака за 4 победы');
});

test('Элита и босс: надбавка к БАЗОВЫМ HP/атаке (не умножает уже прокачанного врага)', () => {
  const elite0 = makeEnemy(0, Math.random, { type: 'elite' });
  const boss0 = makeEnemy(0, Math.random, { type: 'boss' });
  const base0 = makeEnemy(0);
  assert.equal(elite0.hp, base0.hp + Math.round(ENEMIES[0].hp * (ELITE_MODIFIERS.hpMul - 1)));
  assert.equal(elite0.atk, base0.atk + ELITE_MODIFIERS.atkAdd);
  assert.equal(elite0.reward, Math.round(base0.reward * ELITE_MODIFIERS.rewardMul));
  assert.equal(boss0.hp, base0.hp + Math.round(ENEMIES[0].hp * (BOSS_MODIFIERS.hpMul - 1)));
  assert.equal(boss0.atk, base0.atk + BOSS_MODIFIERS.atkAdd);
  assert.equal(boss0.reward, Math.round(base0.reward * BOSS_MODIFIERS.rewardMul));
  assert.ok(elite0.hp > base0.hp && boss0.hp > elite0.hp);
  assert.ok(elite0.atk > base0.atk && boss0.atk > elite0.atk);
  assert.ok(elite0.elite && boss0.boss);
  // На позднем прогрессе надбавка остаётся той же (не растёт вместе с wins)
  const w = ENEMIES.length - 1;
  const normal = makeEnemy(w);
  const elite = makeEnemy(w, Math.random, { type: 'elite' });
  const boss = makeEnemy(w, Math.random, { type: 'boss' });
  assert.equal(elite.hp - normal.hp, Math.round(ENEMIES[w].hp * (ELITE_MODIFIERS.hpMul - 1)));
  assert.equal(boss.hp - normal.hp, Math.round(ENEMIES[w].hp * (BOSS_MODIFIERS.hpMul - 1)));
  assert.equal(elite.atk, normal.atk + ELITE_MODIFIERS.atkAdd);
  assert.equal(boss.atk, normal.atk + BOSS_MODIFIERS.atkAdd);
  assert.ok(elite.hp < normal.hp * 1.4, 'элита не раздувает уже масштабированного врага множителем');
  assert.ok(boss.hp < normal.hp * 1.6, 'босс не раздувает уже масштабированного врага множителем');
  // Особенности сохраняются, босс без особенности получает ярость
  assert.equal(makeEnemy(0, Math.random, { type: 'boss' }).trait, 'rage');
  const wardenIdx = ENEMIES.findIndex(e => e.id === 'warden');
  assert.equal(makeEnemy(wardenIdx, Math.random, { type: 'boss' }).trait, 'warden');
});

// ===== Адаптация стартовой колоды (статистика) =====

// Средняя «сила» колоды против конкретного врага по случайным раскладкам (как в stats.deck):
// фактический HP-урон + лечение/блок + урон в щит − входящий урон − украденное золото.
function deckStrength(ids, enemy, rng, layouts = 10) {
  let sum = 0;
  for (let r = 0; r < layouts; r++) {
    const cells = ids.map(id => tile(id));
    cells.push(null);
    for (let k = cells.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      [cells[k], cells[j]] = [cells[j], cells[k]];
    }
    const f = forecastTurn(forecastState({
      grid: cells, enemy, enemyHp: 1000, enemyMaxHp: 1000, enemyAtk: enemy.atk,
    }), META);
    sum += Math.min(f.totals.hpDamage.expected, 1000)
      + f.totals.heal * 0.5 + f.totals.block * 0.5 + f.totals.damage.expected * 0.2
      - f.totals.incomingLoss * 0.6 - f.totals.goldLoss * 0.2;
  }
  return sum / layouts;
}

test('Адаптация стартовой колоды: только common/rare, контр-плитки растут, сила против врага не падает', () => {
  const N = 400;
  let sumDelta = 0, ruleCount = 0;
  for (const enemy of ENEMIES) {
    const rule = ENEMY_DECK_ADAPTATION[enemy.id];
    const rA = mulberry32(4000 + ENEMIES.indexOf(enemy) * 131);
    const rB = mulberry32(4000 + ENEMIES.indexOf(enemy) * 131);
    let adaptedScore = 0, baseScore = 0, adaptedCount = 0;
    for (let i = 0; i < N; i++) {
      const withEnemy = buildDeck({ enemy, random: rA });
      const noEnemy = buildDeck({ random: rB });
      // Стартовая колода (даже с адаптацией) — только common/rare
      for (const id of withEnemy.ids) {
        const def = TILES_DEF.find(t => t.id === id);
        assert.ok(STARTER_RARITY_FACTOR[def.rarity] > 0, `${enemy.id}: ${id} (${def.rarity}) не для стартовой колоды`);
      }
      if (withEnemy.adaptation) {
        adaptedCount++;
        assert.ok(rule, `${enemy.id}: адаптация без правила`);
        assert.ok(!rule.prefer.includes(withEnemy.adaptation.from),
          `${enemy.id}: контр-плитка ${withEnemy.adaptation.from} заменена другой контр-плиткой`);
      }
      // Сортировка: порядок ids из buildDeck зависит от глобального Math.random (shuffle),
      // а раскладки в deckStrength должны быть детерминированными при заданном rng
      adaptedScore += deckStrength(withEnemy.ids.slice().sort(), enemy, rA);
      baseScore += deckStrength(noEnemy.ids.slice().sort(), enemy, rB);
    }
    if (!rule) { assert.equal(adaptedCount, 0, `${enemy.id}: адаптация не должна срабатывать`); continue; }
    ruleCount++;
    assert.ok(adaptedCount > N * 0.15, `${enemy.id}: адаптация почти не срабатывает (${adaptedCount}/${N})`);
    const delta = (adaptedScore - baseScore) / N;
    sumDelta += delta;
    assert.ok(delta >= -0.15, `${enemy.id}: адаптированная колода слабее базовой на ${delta.toFixed(3)}`);
    console.log(`  адаптация ${enemy.id.padEnd(7)}: сработала ${(100 * adaptedCount / N).toFixed(0)}% | сила ${delta >= 0 ? '+' : ''}${delta.toFixed(3)}`);
  }
  assert.ok(ruleCount >= 5, 'правила адаптации для врагов с осмысленными контр-плитками');
  assert.ok(sumDelta / ruleCount > 0.05, `адаптация в среднем должна помогать (${(sumDelta / ruleCount).toFixed(3)})`);
});

// ===== Прогноз новых механик (чистые расчёты) =====

test('Страж (прогноз): щит поглощает урон до HP, смерть через щит, прирост в конце хода', () => {
  const warden = dummyEnemy('warden');
  // Меч (4/8 крит) по щиту 5: щит съедает удар, HP не тронуты (кроме крита), затем +3 (до 6)
  const hit = forecastTurn(forecastState({
    grid: gridOf(['sword']), enemy: warden, enemyHp: 20, enemyShield: 5, enemyAtk: 4,
  }), META);
  assertClose(hit.totals.damage.expected, 4 * 0.85 + 8 * 0.15, 'сырой урон с критом');
  assertClose(hit.totals.hpDamage.expected, 0.15 * 3, 'HP-урон только от крита (8 − щит 5)');
  assertClose(hit.statuses.enemyShield, 0.85 * (5 - 4 + 3) + 0.15 * (0 + 3), 'щит: (5−4)+3 при обычном ударе, 0+3 после крита', 1e-9);
  assert.equal(hit.enemyAttack.hpLoss, 4);

  // Топор (5/10 крит) по HP 2 + щит 2: прочность 4 — удар убивает всегда
  const kill = forecastTurn(forecastState({
    grid: gridOf(['axe']), enemy: warden, enemyHp: 2, enemyShield: 2, enemyAtk: 5,
  }), META);
  assert.equal(kill.flags.definitelyDeadBeforeAttack, true, 'щит не спасает от смертельного удара');
  assertClose(kill.totals.hpDamage.expected, 2, 'HP-урон ограничен оставшимся HP');
  assert.equal(kill.totals.incomingLoss, 0, 'мёртвый страж не бьёт');
  assert.equal(kill.statuses.enemyShield, 0);

  // Оглушение (перенесённое) — щит не растёт
  const stunned = forecastTurn(forecastState({
    grid: gridOf(), enemy: warden, enemyHp: 20, enemyShield: 2, enemyAtk: 5, enemyStun: true,
  }), META);
  assert.equal(stunned.statuses.enemyShield, 2, 'оглушённый страж не наращивает щит');
  assert.equal(stunned.totals.incomingLoss, 0);

  // Предел щита: 6 (WARDEN_SHIELD_CAP), прирост 3
  const capped = forecastTurn(forecastState({
    grid: gridOf(), enemy: warden, enemyHp: 20, enemyShield: WARDEN_SHIELD_CAP, enemyAtk: 3,
  }), META);
  assert.equal(capped.statuses.enemyShield, WARDEN_SHIELD_CAP, 'выше предела щит не растёт');
  assert.equal(capped.enemyAttack.wardenGain, 0);
});

test('Грабитель (прогноз): кража только при фактическом уроне по HP игрока', () => {
  const robber = dummyEnemy('robber');
  const gold = { ...META, gold: 10 };
  const clean = forecastTurn(forecastState({ enemy: robber, enemyHp: 200, enemyAtk: 4 }), gold);
  assert.equal(clean.enemyAttack.steal, true);
  assert.equal(clean.enemyAttack.stealMax, ROBBER_STEAL);
  assert.equal(clean.enemyAttack.stealChance, 1);
  assert.equal(clean.totals.goldLoss, ROBBER_STEAL);
  // Блок полностью поглощает удар — кражи нет
  const blocked = forecastTurn(forecastState({ enemy: robber, enemyHp: 200, enemyAtk: 4, block: 10 }), gold);
  assert.equal(blocked.enemyAttack.steal, false);
  assert.equal(blocked.totals.goldLoss, 0);
  // Золота меньше, чем крадёт грабитель
  const poor = forecastTurn(forecastState({ enemy: robber, enemyHp: 200, enemyAtk: 4 }), { ...META, gold: 1 });
  assert.equal(poor.enemyAttack.stealMax, 1);
  assert.equal(poor.totals.goldLoss, 1);
  // Сеть: кража только при удачной атаке (60%)
  const web = forecastTurn(forecastState({ enemy: robber, enemyHp: 200, enemyAtk: 4, grid: gridOf(['web']) }), gold);
  assertClose(web.enemyAttack.stealChance, 0.6, 'шанс кражи = шанс атаки');
  assertClose(web.totals.goldLoss, ROBBER_STEAL * 0.6, 'ожидаемая кража');
  // Обычный враг не крадёт
  const plain = forecastTurn(forecastState({ enemy: dummyEnemy(), enemyHp: 200, enemyAtk: 4 }), gold);
  assert.equal(plain.enemyAttack.steal, false);
  assert.equal(plain.totals.goldLoss, 0);
});

test('Охотник (прогноз): бонус к атаке за 8+ потраченных сдвигов', () => {
  const hunter = dummyEnemy('hunter');
  const edge = forecastTurn(forecastState({
    enemy: hunter, enemyHp: 200, enemyAtk: 4, maxMoves: 20, movesLeft: 20 - HUNTER_MOVE_THRESHOLD,
  }), META);
  assert.equal(edge.enemyAttack.hunter, true);
  assert.equal(edge.enemyAttack.hunterBonus, HUNTER_ATTACK_BONUS);
  assert.equal(edge.enemyAttack.afterRage, 4 + HUNTER_ATTACK_BONUS);
  assert.equal(edge.totals.incomingLoss, 4 + HUNTER_ATTACK_BONUS);
  const under = forecastTurn(forecastState({
    enemy: hunter, enemyHp: 200, enemyAtk: 4, maxMoves: 20, movesLeft: 20 - HUNTER_MOVE_THRESHOLD + 1,
  }), META);
  assert.equal(under.enemyAttack.hunterBonus, 0);
  assert.equal(under.totals.incomingLoss, 4);
  // Обморожение и капкан режут уже усиленную атаку (минимум 1)
  const frost = forecastTurn(forecastState({
    enemy: hunter, enemyHp: 200, enemyAtk: 4, maxMoves: 20, movesLeft: 5,
    enemyFrost: { amt: 4, turns: 2 }, enemyAtkCut: 2,
  }), META);
  assert.equal(frost.enemyAttack.afterRage, 7);
  assert.equal(frost.enemyAttack.afterFrost, 3);
  assert.equal(frost.enemyAttack.afterTrap, 1, 'капкан оставляет минимум 1');
  assert.equal(frost.totals.incomingLoss, 1);
  // Обычный враг не получает бонус
  const plain = forecastTurn(forecastState({
    enemy: dummyEnemy(), enemyHp: 200, enemyAtk: 4, maxMoves: 20, movesLeft: 0,
  }), META);
  assert.equal(plain.enemyAttack.hunterBonus, 0);
});

// ===== Прогноз против реального endTurn() =====

installDomStub();
const state = await loadStateModule('enemies');

function resetRunState() {
  const meta = state.meta;
  meta.gold = 0; meta.luck = 0; meta.inventory = []; meta.itemLv = {}; meta.rareBought = {};
  for (const k of Object.keys(meta.upgrades)) delete meta.upgrades[k];
  for (const k of Object.keys(state.upgrades)) delete state.upgrades[k];
  if (state.campaign) state.campaign.lives = state.campaign.maxLives;
  state.init();
  return state.gameState;
}

// Готовит бой по описанию (как verify.forecast): враг, HP, щит, атака, верхний ряд, прочее
function prepareBattle(prep) {
  const st = resetRunState();
  state.meta.gold = prep.gold || 0;
  st.enemy = prep.enemy;
  st.enemyHp = prep.enemyHp; st.enemyMaxHp = prep.enemyHp;
  st.enemyAtk = prep.enemyAtk ?? 5;
  st.enemyShield = prep.enemyShield || 0;
  st.playerHp = prep.playerHp ?? 40; st.playerMaxHp = 40;
  st.block = prep.block ?? 0;
  st.enemyPoison = { dmg: 0, turns: 0, ...(prep.enemyPoison || {}) };
  st.enemyFrost = { amt: 0, turns: 0, ...(prep.enemyFrost || {}) };
  st.playerPoison = { dmg: 0, turns: 0 };
  st.enemyStun = !!prep.enemyStun;
  st.reflectNext = !!prep.reflectNext;
  st.enemyAtkCut = prep.enemyAtkCut || 0;
  st.maxMoves = prep.maxMoves ?? st.maxMoves;
  st.movesLeft = prep.movesLeft ?? st.maxMoves;
  st.turn = prep.turn ?? 1;
  const grid = new Array(16).fill(null);
  for (let c = 0; c < 4; c++) if (prep.top && prep.top[c]) grid[c] = tile(prep.top[c]);
  for (const [idx, id] of Object.entries(prep.below || {})) grid[Number(idx)] = tile(id);
  st.grid = grid;
  Object.assign(st, prep.overrides || {});
  return { st, f: forecastTurn(st, state.meta) };
}

async function oneTurn(prep) {
  const { st, f } = prepareBattle(prep);
  const meta = state.meta;
  state.runStats.damageTaken = 0; state.runStats.damageDealt = 0; state.runStats.turns = 0;
  await state.endTurn();
  return { st, f, meta, dealt: state.runStats.damageDealt, taken: state.runStats.damageTaken };
}

// Монте-Карло: один и тот же бой T раз, возвращает средние значения
async function monteCarlo(prep, T = 2000) {
  const first = prepareBattle(prep);
  const f = first.f;
  const st = first.st;
  const base = {
    playerHp: st.playerHp, playerMaxHp: st.playerMaxHp, enemyHp: st.enemyHp, enemyShield: st.enemyShield,
    enemyAtk: st.enemyAtk, block: st.block, grid: st.grid.slice(), gold: state.meta.gold,
    enemyPoison: { ...st.enemyPoison }, enemyFrost: { ...st.enemyFrost }, playerPoison: { ...st.playerPoison },
    enemyStun: st.enemyStun, reflectNext: st.reflectNext, enemyAtkCut: st.enemyAtkCut,
    turn: st.turn, movesLeft: st.movesLeft, maxMoves: st.maxMoves,
    campaign: { ...state.campaign }, runWins: state.runStats.wins,
  };
  const sums = { shieldEnd: 0, enemyHpEnd: 0, goldEnd: 0, taken: 0, dealt: 0, playerHpEnd: 0, wins: 0 };
  for (let i = 0; i < T; i++) {
    Object.assign(st, {
      grid: base.grid.slice(), enemyHp: base.enemyHp, enemyShield: base.enemyShield, enemyAtk: base.enemyAtk,
      block: base.block, playerHp: base.playerHp, playerMaxHp: base.playerMaxHp,
      enemyPoison: { ...base.enemyPoison }, enemyFrost: { ...base.enemyFrost }, playerPoison: { ...base.playerPoison },
      enemyStun: base.enemyStun, reflectNext: base.reflectNext, enemyAtkCut: base.enemyAtkCut,
      turn: base.turn, movesLeft: base.movesLeft, maxMoves: base.maxMoves,
      busy: false, gameOver: false, phase: 'battle', draft: null, pick: null, tempCurse: null,
      shopOpen: false, lastMoved: null,
    });
    state.meta.gold = base.gold;
    Object.assign(state.campaign, base.campaign);
    state.runStats.wins = base.runWins;
    state.runStats.lifeSpent = false;
    state.runStats.damageTaken = 0; state.runStats.damageDealt = 0; state.runStats.turns = 0;
    await state.endTurn();
    sums.shieldEnd += st.enemyShield || 0;
    sums.enemyHpEnd += st.enemyHp;
    sums.goldEnd += state.meta.gold;
    sums.taken += state.runStats.damageTaken;
    sums.dealt += state.runStats.damageDealt;
    sums.playerHpEnd += st.playerHp;
    if (st.gameOver && st.enemyHp <= 0) sums.wins++;
  }
  const avg = {};
  for (const k of Object.keys(sums)) avg[k] = sums[k] / T;
  return { f, avg };
}

const warden = dummyEnemy('warden');
const robber = dummyEnemy('robber');
const hunter = dummyEnemy('hunter');

test('Страж в бою: щит поглощает урон, растёт (+3, до 6) и не растёт при оглушении', async () => {
  // Яд 3 по щиту 5 и HP 4: щит съедает яд, HP целы; затем прирост +3 (до 6) → щит 5
  const tick = await oneTurn({
    enemy: warden, enemyHp: 4, enemyShield: 5, enemyAtk: 4, enemyPoison: { dmg: 3, turns: 2 }, playerHp: 40,
  });
  assert.equal(tick.st.enemyHp, 4, 'яд ушёл в щит, HP стража не тронуты');
  assert.equal(tick.st.enemyShield, 5, 'щит: 5 − 3 + 3 = 5');
  assert.equal(tick.st.playerHp, 36);
  assertClose(tick.f.totals.hpDamage.expected, 0, 'прогноз HP-урона 0');
  assertClose(tick.f.statuses.enemyShield, 5, 'прогноз щита после хода');
  assertClose(tick.f.totals.incomingLoss, 4, 'прогноз входящего урона');

  // Блок 3 и щит 6 (предел): атака врага 4 → 1 в HP; щит остаётся 6 (выше предела не растёт)
  const capped = await oneTurn({ enemy: warden, enemyHp: 20, enemyShield: WARDEN_SHIELD_CAP, enemyAtk: 4, top: ['shield'] });
  assert.equal(capped.st.enemyShield, WARDEN_SHIELD_CAP);
  assert.equal(capped.st.playerHp, 39);
  assertClose(capped.f.statuses.enemyShield, WARDEN_SHIELD_CAP);
  assertClose(capped.f.totals.incomingLoss, 1);

  // Оглушение (перенесённое): атака пропущена, щит не растёт
  const stunned = await oneTurn({ enemy: warden, enemyHp: 20, enemyShield: 2, enemyAtk: 5, enemyStun: true });
  assert.equal(stunned.st.enemyShield, 2, 'оглушённый страж не наращивает щит');
  assert.equal(stunned.st.playerHp, 40, 'оглушённый страж пропускает атаку');
  assertClose(stunned.f.statuses.enemyShield, 2);
  assertClose(stunned.f.totals.incomingLoss, 0);

  // Босс-страж сохраняет механику щита
  const wardenBoss = { ...makeEnemy(ENEMIES.findIndex(e => e.id === 'warden'), Math.random, { type: 'boss' }), hp: 40, atk: 4 };
  const bossHit = await oneTurn({ enemy: wardenBoss, enemyHp: 40, enemyShield: 0, enemyAtk: 4 });
  assert.equal(bossHit.st.enemyShield, WARDEN_SHIELD_GAIN, 'босс-страж тоже наращивает щит');
});

test('Страж: прогноз щита и HP-урона совпадает с реальным боем (Монте-Карло)', async () => {
  const sword = await monteCarlo({
    enemy: warden, enemyHp: 20, enemyShield: 5, enemyAtk: 4, top: ['sword'], playerHp: 40,
  });
  assertClose(sword.avg.shieldEnd, sword.f.statuses.enemyShield, 'щит после хода', 0.15);
  assertClose(20 - sword.avg.enemyHpEnd, sword.f.totals.hpDamage.expected, 'HP-урон сквозь щит', 0.08);
  assertClose(sword.avg.dealt, sword.f.totals.damage.expected, 'сырой урон (в т.ч. в щит)', 0.15);
  assertClose(sword.avg.taken, sword.f.totals.incomingLoss, 'входящий урон', 0.15);

  const web = await monteCarlo({
    enemy: warden, enemyHp: 50, enemyShield: 2, enemyAtk: 5, top: ['web'], playerHp: 40,
  });
  assertClose(web.avg.shieldEnd, web.f.statuses.enemyShield, 'щит при оглушении (шанс 40%)', 0.15);
  assertClose(web.avg.taken, web.f.totals.incomingLoss, 'входящий урон при оглушении', 0.15);
});

test('Грабитель в бою: крадёт золото при ударе, не крадёт при блоке, за победу платит бонус', async () => {
  const stolen = await oneTurn({ enemy: robber, enemyHp: 100, enemyAtk: 4, gold: 10, playerHp: 40 });
  assert.equal(stolen.st.playerHp, 36);
  assert.equal(stolen.meta.gold, 10 - ROBBER_STEAL, 'золото украдено при удачном ударе');
  assertClose(stolen.f.totals.goldLoss, ROBBER_STEAL, 'прогноз кражи');

  const blocked = await oneTurn({ enemy: robber, enemyHp: 100, enemyAtk: 4, gold: 10, block: 10 });
  assert.equal(blocked.meta.gold, 10, 'блок поглотил удар — кражи нет');
  assertClose(blocked.f.totals.goldLoss, 0);

  const partial = await oneTurn({ enemy: robber, enemyHp: 100, enemyAtk: 4, gold: 10, block: 2 });
  assert.equal(partial.st.playerHp, 38, '2 урона прошло сквозь блок');
  assert.equal(partial.meta.gold, 8, 'кража при частично пробитом блоке');

  const poor = await oneTurn({ enemy: robber, enemyHp: 100, enemyAtk: 4, gold: 1 });
  assert.equal(poor.meta.gold, 0, 'больше, чем есть, грабитель не украдёт');
  assertClose(poor.f.totals.goldLoss, 1);

  // Победа над грабителем: награда +ROBBER_LOOT_BONUS (враг reward 0, HP 30 → floor(30/10)=3)
  const win = await oneTurn({ enemy: robber, enemyHp: 1, enemyAtk: 0, gold: 0, playerHp: 30, top: ['sword'] });
  assert.equal(win.st.phase, 'draft', 'победа открывает трофей');
  assert.equal(win.meta.gold, 3 + ROBBER_LOOT_BONUS, 'награда: HP-бонус 3 + добыча грабителя');

  const web = await monteCarlo({
    enemy: robber, enemyHp: 200, enemyAtk: 4, top: ['web'], gold: 10, playerHp: 40,
  });
  assertClose(10 - web.avg.goldEnd, web.f.totals.goldLoss, 'прогноз кражи с шансом атаки', 0.15);
  assertClose(web.avg.taken, web.f.totals.incomingLoss, 'входящий урон', 0.15);
});

test('Охотник в бою: атака +3 за 8+ сдвигов; прогноз совпадает с реальным уроном', async () => {
  const long = await oneTurn({
    enemy: hunter, enemyHp: 100, enemyAtk: 4, playerHp: 40, maxMoves: 20, movesLeft: 20 - HUNTER_MOVE_THRESHOLD,
  });
  assert.equal(long.st.playerHp, 40 - (4 + HUNTER_ATTACK_BONUS), 'охотник бьёт на 4 + 3');
  assert.equal(long.f.enemyAttack.hunterBonus, HUNTER_ATTACK_BONUS);
  assertClose(long.f.totals.incomingLoss, 4 + HUNTER_ATTACK_BONUS);
  assertClose(long.f.totals.playerHpAfter, long.st.playerHp);

  const short = await oneTurn({
    enemy: hunter, enemyHp: 100, enemyAtk: 4, playerHp: 40, maxMoves: 20, movesLeft: 20 - HUNTER_MOVE_THRESHOLD + 1,
  });
  assert.equal(short.st.playerHp, 40 - 4, 'на один сдвиг меньше порога — бонуса нет');
  assert.equal(short.f.enemyAttack.hunterBonus, 0);
  assertClose(short.f.totals.incomingLoss, 4);

  // Блок 5 против атаки 7: 2 идут в HP; прогноз совпадает
  const blocked = await oneTurn({
    enemy: hunter, enemyHp: 100, enemyAtk: 4, playerHp: 40, block: 5, maxMoves: 20, movesLeft: 4,
  });
  assert.equal(blocked.st.playerHp, 38);
  assert.equal(blocked.f.enemyAttack.hunterBonus, HUNTER_ATTACK_BONUS);
  assertClose(blocked.f.enemyAttack.attackBlocked, 5);
  assertClose(blocked.f.enemyAttack.attackHpLoss, 2);
  assertClose(blocked.f.totals.incomingLoss, 2);
  assertClose(blocked.f.totals.playerHpAfter, 38);

  // Обморожение режет уже усиленную атаку (7 − 3 = 4)
  const frost = await oneTurn({
    enemy: hunter, enemyHp: 100, enemyAtk: 4, playerHp: 40, maxMoves: 20, movesLeft: 4,
    enemyFrost: { amt: 3, turns: 2 },
  });
  assert.equal(frost.f.enemyAttack.afterRage, 7);
  assert.equal(frost.f.enemyAttack.afterFrost, 4);
  assert.equal(frost.st.playerHp, 36);
  assertClose(frost.f.totals.incomingLoss, 4);

  // Оглушение: охотник пропускает атаку
  const stunned = await oneTurn({
    enemy: hunter, enemyHp: 100, enemyAtk: 4, playerHp: 40, maxMoves: 20, movesLeft: 4, enemyStun: true,
  });
  assert.equal(stunned.st.playerHp, 40);
  assertClose(stunned.f.totals.incomingLoss, 0);
});







