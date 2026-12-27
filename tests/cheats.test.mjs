// Тесты отладочного чит-меню (src/game/cheats.js): действия меняют состояние игры,
// но не ломают фазы; DOM-меню в Node не строится (нет document.body) и это безопасно.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub } from './dom-stub.mjs';

installDomStub();
const cheats = await import('../src/game/cheats.js');
const state = await import('../src/game/state.js');

test('Читы: урон 999, золото, HP, сдвиги, усиление колоды, победа, босс, акт, лавка, новый забег', () => {
  state.init();
  const st = state.gameState;
  const run = state.runStats;
  assert.equal(st.phase, 'battle');
  assert.equal(cheats.bindCheats(), null, 'без document.body меню не строится (не падает)');
  assert.ok(cheats.cheatActions && cheats.cheatActions.killEnemy, 'действия экспортируются');

  // 1) удар на 999
  const hp0 = st.enemyHp;
  const dealt = cheats.cheatActions.killEnemy(999);
  assert.equal(st.enemyHp, Math.max(0, hp0 - 999));
  assert.equal(dealt, hp0 - st.enemyHp, 'вернулось фактически снятое HP');

  // 2) золото
  const gold0 = state.meta.gold;
  cheats.cheatActions.giveGold(1000);
  assert.equal(state.meta.gold, gold0 + 1000);

  // 3) полное лечение + снятие яда
  st.playerHp = 1;
  st.playerPoison = { dmg: 2, turns: 3 };
  cheats.cheatActions.healFull();
  assert.equal(st.playerHp, st.playerMaxHp);
  assert.deepEqual(st.playerPoison, { dmg: 0, turns: 0 });

  // 4) сдвиги
  const moves0 = st.movesLeft;
  cheats.cheatActions.moreMoves(20);
  assert.equal(st.movesLeft, moves0 + 20);

  // 5) усиление колоды: deckPower +3 и плитки на поле (↑+-плиткам — в boost)
  const boostTileBefore = st.grid.find(t => t && t.type === 'boost');
  const boostBefore = boostTileBefore ? boostTileBefore.boost : null;
  cheats.cheatActions.buffDeck(3);
  assert.ok(run.deckUps.every(n => n >= 3), 'каждая копия колоды усилена (+3)');
  if (boostTileBefore) assert.equal(boostTileBefore.boost, boostBefore + 3, '↑+-плитка на поле получила +3 к бонусу');

  // 6) победа сейчас открывает трофей и двигает счётчики
  const wins0 = state.meta.wins;
  cheats.cheatActions.winNow();
  assert.equal(st.phase, 'draft');
  assert.equal(state.meta.wins, wins0 + 1);
  assert.ok(st.draft && st.draft.offers.length === 3, 'открылся выбор трофея');

  // 7) трофей пропускаем → карта; следующий акт
  state.skipDraft();
  assert.equal(st.phase, 'map');
  const act0 = run.map.act;
  cheats.cheatActions.nextAct();
  assert.equal(run.map.act, act0 + 1, 'акт увеличился');
  assert.equal(st.phase, 'map');

  // 8) бой с боссом
  cheats.cheatActions.bossFight();
  assert.equal(st.phase, 'battle');
  assert.equal(st.enemy.boss, true, 'враг — босс');
  assert.ok(st.enemyHp > 0, 'босс начал бой с полным HP');

  // 9) лавка
  cheats.cheatActions.openShopCheat();
  assert.equal(st.phase, 'shop');
  assert.equal(st.shopOpen, true);

  // 10) новый забег (новая жизнь в текущей кампании): жизни не тратятся
  const lives0 = state.campaign.lives;
  cheats.cheatActions.newRun();
  assert.equal(state.runStats.wins, 0);
  assert.equal(state.runStats.deck.length, 15);
  assert.equal(state.gameState.phase, 'battle');
  assert.equal(state.campaign.lives, lives0, 'новый забег не тратит жизнь кампании');
  assert.equal(state.meta.gold, 0, 'новый забег начинается без золота');

  // 11) новая кампания: жизни снова 3, рекорд (лучший забег) остаётся, счётчик кампании — с нуля
  state.campaign.lives = 1;
  cheats.cheatActions.newCampaign();
  assert.equal(state.campaign.lives, 3, 'новая кампания возвращает 3 жизни');
  assert.equal(state.gameState.phase, 'battle');
  assert.equal(state.meta.wins, 0, 'новая кампания: счётчик врагов кампании с нуля');
});

test('Читы вне боя не ломают состояние (урон/победа/сдвиги игнорируются)', () => {
  state.init();
  const st = state.gameState;
  state.openMap();
  assert.equal(st.phase, 'map');
  const hp0 = st.enemyHp;
  cheats.cheatActions.killEnemy(999);
  assert.equal(st.enemyHp, hp0, 'вне боя урон не применяется');
  assert.equal(cheats.cheatActions.winNow(), false, 'вне боя победа недоступна');
  const moves0 = st.movesLeft;
  cheats.cheatActions.moreMoves(20);
  assert.equal(st.movesLeft, moves0, 'вне боя сдвиги не меняются');
  assert.equal(st.phase, 'map');
});

test('Переход на 75-й акт усиливает бой, сохраняя фактические победы и рекорд', async () => {
  state.init();
  cheats.cheatActions.winNow();
  state.skipDraft();
  const { wins, best } = state.meta;
  for (let i = 1; i < 75; i++) cheats.cheatActions.nextAct();
  state.startBattle({ type: 'battle' });
  assert.equal(state.runStats.map.act, 75);
  assert.equal(state.runStats.wins, 1);
  assert.equal(state.meta.wins, wins);
  assert.equal(state.meta.best, best);
  const { enemy, enemyMaxHp, enemyAtk } = state.gameState;
  assert.equal(enemy.id, 'zombie');
  assert.equal(enemyMaxHp, 1638);
  assert.equal(enemyAtk, 60);
  const { makeEnemy, ENEMIES } = await import('../src/data/enemies.js');
  const zombie = () => 1.5 / ENEMIES.length;
  for (const type of ['battle', 'elite', 'boss']) {
    const natural = makeEnemy(222, zombie, { type });
    assert.deepEqual(makeEnemy(1, zombie, { type }, { act: 75 }), natural);
    assert.deepEqual(makeEnemy(250, zombie, { type }, { act: 75 }), makeEnemy(250, zombie, { type }));
  }
});
