// Жизненный цикл кампании: 3 жизни, поражение −1 (ровно один раз), чистый новый забег,
// завершение кампании при 0 жизней, «Новая кампания» снова даёт 3 жизни.
// Запуск: node tests/campaign.test.mjs  (или node --test tests/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, readStoredSave, loadStateModule } from './dom-stub.mjs';
import {
  CAMPAIGN_LIVES, createCampaign, normalizeCampaign, spendLife, grantLives,
  isCampaignOver, startNewCampaign, campaignSnapshot,
} from '../src/game/campaign.js';

installDomStub(); // чистый профиль: сохранения нет — как при первом запуске
const state = await loadStateModule('campaign1');

// Поражение в текущем бою: верхний ряд пуст (без лечения/блока), враг бьёт на 999, у героя 1 HP
async function die() {
  const st = state.gameState;
  for (let c = 0; c < 4; c++) st.grid[c] = null;
  st.enemyStun = false;
  st.reflectNext = false;
  st.block = 0;
  st.playerHp = 1;
  st.enemyAtk = 999;
  st.enemyHp = 9999;
  st.enemyMaxHp = 9999;
  st.busy = false;
  st.gameOver = false;
  await state.endTurn();
}

// Новая кампания = 3 жизни и свежий забег (используется как «чистый лист» между тестами)
function freshCampaign() {
  state.startNewCampaign();
  assert.equal(state.campaign.lives, CAMPAIGN_LIVES);
  assert.equal(state.gameState.phase, 'battle');
}

test('Старт кампании: 3 жизни и чистый забег без наследства', () => {
  assert.equal(state.campaign.lives, 3, 'новая кампания начинается с 3 жизней');
  assert.equal(state.campaign.maxLives, 3);
  assert.equal(state.meta.wins, 0);
  state.init();
  const st = state.gameState;
  assert.equal(st.phase, 'battle');
  assert.equal(state.runStats.wins, 0);
  assert.equal(state.meta.gold, 0, 'золото = 0');
  assert.equal(state.meta.luck, 0, 'без бонуса удачи');
  assert.deepEqual(state.meta.itemLv, {}, 'без уровней предметов');
  assert.deepEqual(state.meta.rareBought, {}, 'без редких реликвий');
  assert.deepEqual(state.meta.inventory, [], 'пустой рюкзак');
  assert.deepEqual(state.upgrades, {}, 'без заточек');
  assert.equal(st.playerMaxHp, 40, 'базовое HP');
  assert.equal(st.maxMoves, 20, 'базовые сдвиги');
  assert.equal(st.block, 0, 'без стартового блока');
});

test('Поражение тратит ровно одну жизнь и 30% золота; повторный defeat() вторую не списывает', async () => {
  freshCampaign();
  const st = state.gameState;
  state.meta.gold = 55; // 30% штрафа при смерти: 55 → 38
  await die();
  assert.equal(state.campaign.lives, 2, 'минус одна жизнь');
  assert.equal(state.meta.gold, 38, 'со счёта снято 30% золота (55 → 38)');
  assert.equal(st.phase, 'gameover');
  assert.equal(state.runStats.lifeSpent, true, 'смерть уже обработана (защита от двойного списания)');
  const reason = state.runStats.defeatReason;
  assert.ok(reason.length > 0, 'причина поражения записана');

  // повторные вызовы (двойной обработчик/анимация) жизнь не тратят и итог не переписывают
  state.defeat('повторный вызов');
  state.defeat('повторный вызов');
  assert.equal(state.campaign.lives, 2, 'вторая жизнь не списана');
  assert.equal(state.runStats.defeatReason, reason, 'причина поражения не перезаписана');

  // экран итогов: статистика забега (продолжится тем же врагом) и кнопка «Продолжить…»
  assert.equal(state.runStats.turns >= 1, true, 'итоги показывают ходы текущего забега');
  assert.equal(document.getElementById('resultTitle').textContent, 'Сводка забега');
  assert.match(document.getElementById('resultRestart').innerHTML, /Продолжить — бой заново/);
  assert.match(document.getElementById('resultLives').textContent, /2 из 3/);
  assert.match(document.getElementById('resultLives').textContent, /начнётся заново/);
  assert.equal(document.getElementById('livesText').textContent, '2', 'жизни видны в HUD');
  assert.equal(readStoredSave().lives, 2, 'остаток жизней записан в сохранение');
});

test('«Продолжить — бой заново»: тот же враг, забег и всё имущество сохраняются, HP и счётчики боя — с нуля', async () => {
  // Наследуем всё, что только можно: золото, удачу, предметы, реликвии, заточки, тренировки, колоду
  state.meta.gold = 500;
  state.meta.luck = 4;
  state.meta.itemLv = { heart: 3, sandglass: 2, armor: 3, gauntlet: 2, crit: 2 };
  state.meta.rareBought = { greed: true, pact: true, phoenix: true };
  state.meta.inventory = [{ id: 'heart', name: '❤️ Сердце гиганта ур.3', effect: '+10 макс. HP' }];
  state.upgrades.sword = 4;
  state.meta.upgrades.sword = 4;
  state.runStats.deckUps = state.runStats.deck.map(() => 3); // как после трёх тренировок каждой копии
  state.runStats.deck[0] = 'meteor';
  state.runStats.wins = 5;
  assert.ok(state.runStats.deck.includes('meteor'));
  const enemyBefore = state.gameState.enemy;
  assert.ok(enemyBefore, 'враг, от которого погибли, зафиксирован');

  state.resultAction(); // клик по «Продолжить — бой заново» (жизнь уже была списана при смерти)
  const st = state.gameState;
  assert.equal(st.phase, 'battle', 'бой с тем же врагом начат заново');
  assert.equal(st.enemy, enemyBefore, 'враг — тот самый, от которого погибли');
  assert.equal(st.enemyHp, st.enemyMaxHp, 'враг с полным HP');
  assert.equal(st.playerHp, st.playerMaxHp, 'герой с полным HP');
  assert.equal(st.turn, 1, 'бой с первого хода');
  assert.equal(state.campaign.lives, 2, 'оставшиеся жизни сохранились');
  assert.equal(state.runStats.wins, 5, 'прогресс забега сохранён');
  assert.equal(state.runStats.deck.length, 15, 'колода из 15 плиток при герое');
  assert.ok(state.runStats.deck.includes('meteor'), 'колода не пересобрана');
  assert.deepEqual(state.runStats.deckUps, state.runStats.deck.map(() => 3), 'тренировки копий сохранены');
  assert.equal(state.runStats.map.act, 1, 'карта забега при герое');
  assert.equal(state.meta.gold, 500, 'золото при герое (штраф взят в момент смерти)');
  assert.equal(state.meta.luck, 4, 'удача сохранена');
  assert.deepEqual(state.meta.itemLv, { heart: 3, sandglass: 2, armor: 3, crit: 2 }, 'уровни предметов сохранены (Перчатка вора мигрировала в навык «Обмен»)');
  assert.deepEqual(state.meta.rareBought, { greed: true, pact: true, phoenix: true }, 'редкие реликвии сохранены');
  assert.deepEqual(state.meta.inventory, [{ id: 'heart', name: '❤️ Сердце гиганта ур.3', effect: '+10 макс. HP' }], 'рюкзак при герое');
  assert.deepEqual(state.meta.upgrades, { sword: 4 }, 'заточки плиток сохранены');
  assert.deepEqual(state.upgrades, { sword: 4 }, 'заточки плиток сохранены');
  assert.equal(st.swapsLeft > 0, true, '«Обмен» (Перчатка вора) снова даёт обмены');
  assert.equal(state.runStats.lifeSpent, false, 'следующая смерть снова потратит жизнь');
});

test('Три смерти за кампанию: game over и полный рестарт; «Новая кампания» снова даёт 3 жизни', async () => {
  freshCampaign();
  await die();
  assert.equal(state.campaign.lives, 2);
  assert.match(document.getElementById('resultRestart').innerHTML, /Продолжить — бой заново/);
  state.resultAction();
  assert.equal(state.gameState.phase, 'battle');

  await die();
  assert.equal(state.campaign.lives, 1);
  state.resultAction();
  assert.equal(state.gameState.phase, 'battle');

  await die();
  assert.equal(state.campaign.lives, 0, 'третья смерть обнуляет жизни');
  assert.equal(state.gameState.phase, 'gameover');
  assert.equal(document.getElementById('resultTitle').textContent, 'Кампания завершена');
  assert.match(document.getElementById('resultRestart').innerHTML, /Новая кампания/);
  assert.match(document.getElementById('resultLives').textContent, /жизни закончились/i);
  assert.equal(document.getElementById('livesText').textContent, '0', 'HUD показывает 0 жизней');
  assert.equal(readStoredSave().lives, 0);

  // с нулём жизней забег не начинается
  state.init();
  assert.equal(state.gameState.phase, 'gameover', 'нет жизней — нет нового забега');
  assert.equal(state.gameState.gameOver, true);
  assert.equal(state.campaign.lives, 0, 'жизни не восстанавливаются сами');

  // «Новая кампания»: жизни снова 3, забег чистый
  state.resultAction();
  assert.equal(state.campaign.lives, 3, 'новая кампания — снова 3 жизни');
  assert.equal(state.campaign.maxLives, 3);
  assert.equal(state.gameState.phase, 'battle');
  assert.equal(state.gameState.enemy.id, 'goblin');
  assert.equal(state.runStats.wins, 0);
  assert.equal(state.meta.gold, 0);
  assert.equal(readStoredSave().lives, 3);
});

test('Жизнь не тратится за победу, бой с боссом и закрытие меню кампании', () => {
  freshCampaign();
  // кнопка экрана итогов вне экрана итогов ничего не делает (забег не сбрасывается)
  state.meta.gold = 7;
  state.resultAction();
  assert.equal(state.gameState.phase, 'battle', 'в бою кнопка итогов не сбрасывает забег');
  assert.equal(state.meta.gold, 7, 'забег не перезапущен');
  state.victory(); // победа над врагом
  assert.equal(state.campaign.lives, 3, 'победа не тратит жизнь');
  state.skipDraft();
  state.startBattle({ type: 'boss' });
  assert.equal(state.campaign.lives, 3, 'переход к боссу не тратит жизнь');
  state.victory();
  assert.equal(state.campaign.lives, 3, 'победа над боссом не тратит жизнь');
  state.skipDraft();
  // открыть и закрыть меню кампании (в т.ч. как Escape) — жизни на месте
  state.openCampaignMenu();
  state.closeCampaignMenu();
  assert.equal(state.campaign.lives, 3, 'закрытие окна не тратит жизнь');
  assert.equal(document.getElementById('campaignOverlay').classList.contains('hidden'), true);
});

test('Меню кампании: «Новая кампания» срабатывает только по второму клику', () => {
  freshCampaign();
  state.campaign.lives = 1;
  state.openCampaignMenu();
  assert.match(document.getElementById('campaignInfo').innerHTML, /Жизни: <b>1<\/b> из <b>3<\/b>/);
  state.campaignRestartClick(); // первый клик — только предупреждение
  assert.equal(state.campaign.lives, 1, 'первый клик ничего не сбрасывает');
  assert.match(document.getElementById('campaignRestart').innerHTML, /Точно/);
  state.closeCampaignMenu();
  state.campaignRestartClick(); // после закрытия предупреждение снято
  assert.equal(state.campaign.lives, 1, 'нужен новый подтверждающий клик');
  state.campaignRestartClick(); // второй клик подряд — новая кампания
  assert.equal(state.campaign.lives, 3, 'новая кампания: снова 3 жизни');
  assert.equal(state.gameState.phase, 'battle');
});

test('Жизни кампании сохраняются между перезапусками и перезагрузкой страницы', async () => {
  freshCampaign();
  await die();
  state.resultAction(); // новая жизнь
  assert.equal(state.campaign.lives, 2);
  await die();
  state.resultAction();
  assert.equal(state.campaign.lives, 1);

  const reloaded = await loadStateModule('campaign2'); // как после F5
  assert.equal(reloaded.campaign.lives, 1, 'жизни переживают перезагрузку');
  assert.equal(reloaded.meta.gold, 0, 'золото забега не сохраняется');
  assert.deepEqual(reloaded.meta.itemLv, {});
  assert.equal(reloaded.runStats.wins, 0);
  reloaded.init();
  assert.equal(reloaded.gameState.phase, 'battle', 'с оставшейся жизнью забег стартует');
  assert.equal(reloaded.campaign.lives, 1);
});

test('campaign.js: чистые правила жизней (задел на покупку жизней) и миграция', () => {
  const c = createCampaign();
  assert.equal(c.lives, 3);
  assert.equal(isCampaignOver(c), false);
  assert.equal(spendLife(c), 2);
  assert.equal(spendLife(c), 1);
  assert.equal(spendLife(c), 0);
  assert.equal(spendLife(c), 0, 'ниже нуля жизни не уходят');
  assert.equal(isCampaignOver(c), true);
  assert.equal(grantLives(c, 1), 1, 'выдача жизни поднимает запас');
  assert.equal(isCampaignOver(c), false);
  assert.equal(grantLives(c, 0), 1, 'ноль жизней ничего не меняет');
  assert.equal(startNewCampaign(c).lives, 3);
  assert.equal(c.lives, 3);

  // миграция старого сохранения: рекорд/победы/звук остаются, постоянные улучшения отбрасываются
  const legacy = normalizeCampaign({
    wins: 9, best: 12, gold: 999, luck: 5, itemLv: { heart: 3 }, rareBought: { greed: true },
    upgrades: { sword: 4 }, inventory: [{ name: 'x' }], sound: false,
  });
  assert.deepEqual(legacy, { lives: 3, maxLives: 3, wins: 9, best: 12, sound: false });
  assert.deepEqual(normalizeCampaign(null), { lives: 3, maxLives: 3, wins: 0, best: 0, sound: true });
  assert.equal(normalizeCampaign({ lives: 0, wins: 3, best: 3 }).lives, 0, 'кампания с 0 жизней остаётся завершённой');
  assert.equal(normalizeCampaign({ lives: 99 }).lives, 3, 'запас жизней не превышает максимум');

  // снимок сохранения — только поля кампании
  const snap = campaignSnapshot(legacy);
  assert.deepEqual(Object.keys(snap).sort(), ['best', 'lives', 'maxLives', 'sound', 'version', 'wins']);
});
