// P1.2: эксперимент темпа первого боя (balance.js / enemies.js). По умолчанию выключен.
// Только обычный гоблин стартового узла акта 1: HP = max(1, round(HP × 0.70)) → 96 → 67.
// Повтор боя и загрузка снимка множитель не применяют снова; прочие враги и награды не меняются.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { makeEnemy } from '../src/data/enemies.js';
import { FIRST_BATTLE_HP_EXPERIMENT, experimentalStartHp } from '../src/data/balance.js';
import { makeTile } from '../src/game/board.js';

const CTX = { upgrades: {}, meta: { rareBought: {} } };
function withExperiment(on, fn) {
  const prev = FIRST_BATTLE_HP_EXPERIMENT.enabled;
  FIRST_BATTLE_HP_EXPERIMENT.enabled = on;
  try { return fn(); } finally { FIRST_BATTLE_HP_EXPERIMENT.enabled = prev; }
}

test('эксперимент по умолчанию выключен: контрольный гоблин 96 HP', () => {
  assert.equal(FIRST_BATTLE_HP_EXPERIMENT.enabled, false, 'по умолчанию выключен');
  assert.equal(FIRST_BATTLE_HP_EXPERIMENT.ratio, 0.70);
  assert.equal(makeEnemy(0).hp, 96, 'контроль: 96 HP');
  assert.equal(makeEnemy(0, Math.random, { type: 'battle' }, { act: 1 }).hp, 96);
  assert.equal(experimentalStartHp({ id: 'goblin', hp: 96 }), null, 'без включения — null');
});

test('включённый эксперимент: 96 → 67 только у стартового гоблина акта 1', () => {
  withExperiment(true, () => {
    const start = makeEnemy(0, Math.random, { type: 'battle' }, { act: 1 });
    assert.equal(start.id, 'goblin');
    assert.equal(start.hp, 67, 'max(1, round(96 × 0.70)) = 67');
    assert.equal(start.atk, 5, 'атака не изменилась');
    assert.equal(start.reward, 9, 'награда не изменилась');
    assert.equal(makeEnemy(0).hp, 67, 'стартовый бой без узла — тоже 67');
    // элита и босс того же гоблина не задеты
    assert.equal(makeEnemy(0, Math.random, { type: 'elite' }, { act: 1 }).hp, 96 + Math.round(96 * 0.25));
    assert.equal(makeEnemy(0, Math.random, { type: 'boss' }, { act: 1 }).hp, 96 + Math.round(96 * 0.30));
    // акт 2 — не стартовый узел акта 1
    assert.equal(makeEnemy(0, Math.random, { type: 'battle' }, { act: 2 }).hp, 96 + 3 * 7);
    // последующие узлы/победы: враг уже другой или wins > 0
    assert.equal(makeEnemy(1, Math.random, { type: 'battle' }, { act: 1 }).id, 'zombie');
    assert.equal(makeEnemy(1, Math.random, { type: 'battle' }, { act: 1 }).hp, 84 + 7);
    // прочие враги не задеты правилом
    assert.equal(experimentalStartHp({ id: 'zombie', hp: 84 }), null);
    assert.equal(experimentalStartHp({ id: 'goblin', hp: 96, runWins: 1 }), null);
    assert.equal(experimentalStartHp({ id: 'goblin', hp: 96, nodeType: 'elite' }), null);
    assert.equal(experimentalStartHp({ id: 'goblin', hp: 96, act: 2 }), null);
    // нижняя граница: max(1, ...)
    assert.equal(experimentalStartHp({ id: 'goblin', hp: 1 }), 1);
    assert.equal(experimentalStartHp({ id: 'goblin', hp: 0 }), 1);
  });
  assert.equal(makeEnemy(0).hp, 96, 'после выключения — снова 96');
});

test('src: стартовый бой в эксперименте, повтор боя и загрузка снимка не множат HP', async () => {
  installDomStub();
  FIRST_BATTLE_HP_EXPERIMENT.enabled = true;
  try {
    const state = await loadStateModule('exp1');
    state.init();
    const st = state.gameState;
    st.tutorial = null;
    assert.equal(st.enemy.id, 'goblin');
    assert.equal(st.enemy.hp, 67, 'стартовый гоблин экспериментальный');
    assert.equal(st.enemyHp, 67);
    assert.equal(st.enemyMaxHp, 67);
    // загрузка снимка не применяет множитель заново
    state.saveRunNow();
    const reloaded = await loadStateModule('exp2');
    reloaded.bindUI();
    assert.equal(reloaded.boot(), false);
    assert.equal(reloaded.continueRun(), true);
    assert.equal(reloaded.gameState.enemy.hp, 67, 'после загрузки — те же 67, а не 46');
    assert.equal(reloaded.gameState.enemyMaxHp, 67);
    // повтор боя после смерти: тот же враг с теми же HP
    reloaded.campaign.lives = 2;
    const rst = reloaded.gameState;
    rst.playerHp = 1;
    rst.enemyHp = 999; rst.enemyMaxHp = 999; rst.enemyAtk = 99; rst.block = 0;
    for (let c = 0; c < 4; c++) rst.grid[c] = makeTile('shield', CTX);
    await reloaded.endTurn();
    assert.equal(rst.phase, 'gameover');
    reloaded.resultAction(); // «Продолжить — бой заново»
    assert.equal(reloaded.gameState.enemy.id, 'goblin');
    assert.equal(reloaded.gameState.enemy.hp, 67, 'повтор боя не уменьшает HP снова');
    assert.equal(reloaded.gameState.enemyMaxHp, 67);
  } finally {
    FIRST_BATTLE_HP_EXPERIMENT.enabled = false;
  }
});
