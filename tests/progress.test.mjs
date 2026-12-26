// Проверка прогрессии и жизненного цикла: кампания (жизни/рекорд/победы/звук) vs забег
// (золото/предметы/заточки/колода). Старое сохранение мигрирует без постоянных улучшений.
// Запуск: node tests/progress.test.mjs  (или node --test tests/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, readStoredSave, loadStateModule } from './dom-stub.mjs';
import { makeTile } from '../src/game/board.js';

// «Старое» сохранение: прежняя модель, где между забегами переносилось всё (золото/предметы/заточки/удача)
const OLD_SAVE = {
  wins: 42, best: 42, gold: 137, luck: 4,
  upgrades: { sword: 3, shield: 1 },
  inventory: [{ id: 'heart', name: '❤️ Сердце гиганта ур.2', effect: '+10 макс. HP' }],
  sound: true,
  itemLv: { heart: 2, sandglass: 1, armor: 1, crit: 1 },
  rareBought: { greed: true },
};

installDomStub(OLD_SAVE);
const state = await loadStateModule('progress1');

function tile(id) {
  return makeTile(id, { upgrades: state.upgrades, meta: state.meta });
}
async function forceWin() {
  const st = state.gameState;
  st.grid[0] = tile('sword');
  st.enemyHp = 1;
  st.enemyStun = false;
  st.reflectNext = false;
  st.playerHp = 30; // бонус к награде floor(30/10) = 3
  await state.endTurn();
}

test('Старое сохранение: рекорд, победы и звук сохраняются, постоянные улучшения НЕ переносятся', () => {
  assert.equal(state.meta.wins, 42);
  assert.equal(state.meta.best, 42);
  assert.equal(state.meta.sound, true);
  assert.equal(state.campaign.lives, 3, 'старое сохранение без жизней → полная кампания');
  assert.equal(state.campaign.maxLives, 3);
  // Наследство старой меты не переезжает в новую модель
  assert.equal(state.meta.gold, 0);
  assert.equal(state.meta.luck, 0);
  assert.deepEqual(state.meta.inventory, []);
  assert.deepEqual(state.meta.itemLv, {});
  assert.deepEqual(state.meta.rareBought, {});
  assert.deepEqual(state.meta.upgrades, {});
  assert.deepEqual(state.upgrades, {});
  // Сохранение переписано в новый формат: только кампания
  const saved = readStoredSave();
  assert.equal(saved.lives, 3);
  assert.equal(saved.wins, 42);
  assert.equal(saved.best, 42);
  assert.equal(saved.sound, true);
  for (const legacy of ['gold', 'luck', 'upgrades', 'inventory', 'itemLv', 'rareBought']) {
    assert.equal(legacy in saved, false, `в сохранении нет старого поля ${legacy}`);
  }
});

test('init(): чистый забег с базовыми характеристиками, враг масштабируется по забегу, а не по meta.wins=42', () => {
  state.init();
  const st = state.gameState;
  assert.equal(state.runStats.wins, 0);
  assert.equal(state.runStats.turns, 0);
  assert.equal(state.runStats.goldEarned, 0);
  assert.equal(state.runStats.defeatReason, '');
  assert.equal(st.enemy.id, 'goblin', 'первый бой забега — гоблин');
  assert.equal(st.enemy.hp, 96, 'HP без прибавки за 42 общие победы');
  assert.equal(st.enemy.atk, 5);
  assert.equal(st.enemy.reward, 9);
  assert.equal(st.playerMaxHp, 40, 'базовое HP: Сердце гиганта из старого сохранения не перенесено');
  assert.equal(st.maxMoves, 20, 'базовые сдвиги: часы и корона жадности не перенесены');
  assert.equal(st.block, 0, 'Доспех из старого сохранения не перенесён');
  assert.equal(state.meta.wins, 42, 'общий счётчик побед не тронут');
  assert.equal(state.campaign.lives, 3, 'жизни кампании на старте');
});

test('Победа: награда от прогресса забега, meta.wins и run.wins растут, открывается трофей, сохранение пишется', async () => {
  await forceWin();
  const st = state.gameState;
  assert.equal(st.phase, 'draft', 'после победы — выбор трофея');
  assert.equal(st.draft.offers.length, 3, 'три трофейных предложения');
  assert.equal(state.runStats.wins, 1);
  assert.equal(state.meta.wins, 43);
  assert.equal(state.meta.best, 43);
  // 9 (враг) + 2*0 (run.wins до победы) + 0 (удача) + 3 (HP 30/10)
  assert.equal(state.meta.gold, 12);
  const saved = readStoredSave();
  assert.equal(saved.wins, 43, 'счётчик побед кампании сохранён');
  assert.equal('gold' in saved, false, 'золото забега в сохранение не попадает');
  assert.equal('run' in saved, false, 'run в сохранение не попадает');
});

test('Трофей: замена плитки колоды, состав остаётся 15 без 3-х копий', () => {
  const st = state.gameState;
  const deckBefore = state.runStats.deck.slice();
  const offer = st.draft.offers[0];
  state.pickDraftOffer(0);
  assert.equal(st.phase, 'pick', 'выбор жертвы');
  const victim = state.runStats.deck.find(id => id !== offer);
  state.deckTilePick(victim);
  assert.equal(st.phase, 'map', 'после замены — карта');
  assert.equal(state.runStats.deck.length, 15, 'в колоде ровно 15 плиток');
  assert.ok(state.runStats.deck.includes(offer), 'новая плитка в колоде');
  const changed = state.runStats.deck.filter((id, i) => id !== deckBefore[i]).length;
  assert.equal(changed, 1, 'ровно одна позиция изменилась');
  const copies = state.runStats.deck.filter(id => id === offer).length;
  assert.ok(copies <= 2, 'не больше двух копий новой плитки');
});

test('startBattle(): следующий враг и награда — по run.wins (1), победа №2', async () => {
  state.startBattle({ type: 'battle' });
  const st = state.gameState;
  assert.equal(state.runStats.wins, 1);
  assert.equal(st.enemy.id, 'zombie');
  assert.equal(st.enemy.hp, 84 + 7 * 1);
  assert.equal(st.enemy.atk, 5);
  assert.equal(st.enemy.reward, 11 + 2 * 1);
  assert.equal(st.gameOver, false);
  // сетка собрана из постоянной колоды
  const gridIds = st.grid.filter(t => t).map(t => t.id).sort().join(',');
  const deckIds = state.runStats.deck.slice().sort().join(',');
  assert.equal(gridIds, deckIds, 'сетка боя — это колода забега');
  await forceWin();
  assert.equal(state.runStats.wins, 2);
  assert.equal(state.meta.wins, 44);
  // 13 (враг: зомби 11 + 2 за прогресс) + 2*1 (run.wins=1) + 0 (удача) + 3 (HP 30/10)
  assert.equal(state.meta.gold, 12 + 18);
  assert.equal(readStoredSave().wins, 44);
});

test('Поражение и новая жизнь: жизнь тратится, новый забег не наследует золото/предметы/заточки', async () => {
  state.startBattle({ type: 'battle' });
  const st = state.gameState;
  assert.equal(st.enemy.id, 'spider');
  assert.equal(st.enemy.hp, 80 + 7 * 2);
  assert.equal(st.enemy.atk, 4);
  for (let c = 0; c < 4; c++) st.grid[c] = null; // верхний ряд пуст — без лечения/блока
  st.enemyStun = false;
  st.reflectNext = false;
  st.block = 0;
  st.playerHp = 1;
  st.enemyAtk = 999;
  st.enemyHp = 9999;
  await state.endTurn();
  assert.equal(st.gameOver, true);
  assert.ok(state.runStats.defeatReason.length > 0);
  assert.equal(state.meta.wins, 44, 'meta.wins не изменился при поражении');
  assert.equal(state.runStats.wins, 2, 'run.wins не изменился при поражении');
  assert.equal(state.campaign.lives, 2, 'поражение тратит ровно одну жизнь');
  assert.equal(readStoredSave().lives, 2, 'остаток жизней сохранён');

  state.init(); // «Продолжить с новой жизнью»
  assert.equal(state.runStats.wins, 0, 'новый забег — счётчик забега сброшен');
  assert.equal(state.gameState.enemy.id, 'goblin', 'снова первый враг');
  assert.equal(state.gameState.enemy.hp, 96, 'враг не усилен 44 общими победами');
  assert.equal(state.meta.wins, 44, 'общий счётчик сохранён');
  assert.equal(state.campaign.lives, 2, 'оставшиеся жизни сохранены');
  assert.equal(state.meta.gold, 0, 'новый забег начинается без золота');
  assert.deepEqual(state.meta.inventory, [], 'рюкзак пуст');
  assert.deepEqual(state.meta.itemLv, {}, 'уровни предметов сброшены');
  assert.deepEqual(state.meta.rareBought, {}, 'редкие реликвии сброшены');
  assert.equal(state.meta.luck, 0, 'бонус удачи сброшен');
  assert.ok((state.runStats.deckUps || []).every(n => !n), 'тренировки копий забега сброшены');
});

test('Перезагрузка страницы (новый экземпляр модуля): кампания читается, забег начинается с нуля', async () => {
  const fresh = await loadStateModule('progress2'); // как после F5: модуль читает localStorage
  assert.equal(fresh.meta.wins, 44);
  assert.equal(fresh.meta.best, 44);
  assert.equal(fresh.campaign.lives, 2, 'жизни кампании переживают перезагрузку');
  assert.equal(fresh.meta.gold, 0, 'золото забега не сохраняется');
  assert.deepEqual(fresh.meta.itemLv, {});
  assert.equal(fresh.runStats.wins, 0);
  fresh.init();
  assert.equal(fresh.runStats.wins, 0);
  assert.equal(fresh.gameState.enemy.id, 'goblin');
  assert.equal(fresh.gameState.enemy.hp, 96);
  assert.equal(fresh.meta.wins, 44);
});

test('Минимальное очень старое сохранение: отсутствующие поля берутся по умолчанию', async () => {
  globalThis.localStorage.setItem('pyat_save', JSON.stringify({ wins: 5, best: 7, gold: 10 }));
  const minimal = await loadStateModule('progress3');
  assert.equal(minimal.meta.wins, 5);
  assert.equal(minimal.meta.best, 7);
  assert.equal(minimal.meta.gold, 0, 'золото из старого сохранения не переносится');
  assert.equal(minimal.meta.luck, 0);
  assert.equal(minimal.meta.sound, true);
  assert.deepEqual(minimal.meta.itemLv, {});
  assert.deepEqual(minimal.meta.rareBought, {});
  assert.deepEqual(minimal.meta.upgrades, {});
  assert.deepEqual(minimal.meta.inventory, []);
  assert.equal(minimal.campaign.lives, 3);
  minimal.init();
  assert.equal(minimal.runStats.wins, 0);
  assert.equal(minimal.gameState.enemy.id, 'goblin');
  assert.equal(minimal.gameState.enemy.hp, 96);
  assert.equal(minimal.gameState.maxMoves, 20);
  assert.equal(minimal.gameState.playerMaxHp, 40);
});
