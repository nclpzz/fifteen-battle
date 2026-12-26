// Тесты временного проклятия некроманта (board.js + state.js через DOM-заглушку).
// Запуск: node tests/curse.test.mjs  (или node --test tests/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import {
  makeGrid, makeTile, injectTemporaryCurse, restoreTemporaryCurse, injectCurse,
  deckRoleOf, shuffle,
} from '../src/game/board.js';

const TILE_CTX = { upgrades: {}, meta: { rareBought: {} } };
const tile = id => makeTile(id, TILE_CTX);

installDomStub();
const state = await loadStateModule('curse');

function resetMeta() {
  const meta = state.meta;
  meta.wins = 0; meta.best = 0; meta.gold = 0; meta.luck = 0;
  meta.inventory = []; meta.itemLv = {}; meta.rareBought = {}; meta.sound = false;
  for (const k of Object.keys(meta.upgrades)) delete meta.upgrades[k];
  for (const k of Object.keys(state.upgrades)) delete state.upgrades[k];
  return meta;
}

// Бой с некромантом на 4-м ходу: враг не бьёт (atk 0) и не умирает (HP 5000)
function startNecroBattle() {
  const meta = resetMeta();
  state.init();
  const st = state.gameState;
  st.enemy = { id: 'necro', name: 'Некромант', icon: '🧙', hp: 5000, atk: 0, reward: 18, trait: 'hex', traitDesc: '', armor: 0 };
  st.enemyHp = 5000; st.enemyMaxHp = 5000; st.enemyAtk = 0;
  st.turn = 4;
  st.playerHp = 40; st.playerMaxHp = 40;
  st.block = 0; st.enemyStun = false; st.reflectNext = false;
  st.grid = makeGrid({ upgrades: {}, meta, enemy: null });
  return st;
}

test('Временное проклятие: 2 полных хода, затем исходная плитка возвращается (после перемешивания)', async () => {
  const st = startNecroBattle();
  const idsBefore = st.grid.filter(t => t).map(t => t.id).sort().join(',');
  await state.endTurn(); // ход 4 → 5: проклятие наложено
  assert.equal(st.turn, 5);
  assert.ok(st.tempCurse, 'проклятие активно');
  assert.equal(st.tempCurse.turnsLeft, 2, 'срок — 2 полных хода');
  const { curseTile, originalTile } = st.tempCurse;
  assert.equal(curseTile.id, 'curse');
  assert.equal(curseTile.type, 'curse', 'боевая механика проклятия сохранена');
  assert.equal(curseTile.deckRole, null);
  assert.equal(st.grid.filter(t => t && t.id === 'curse').length, 1, 'ровно одно проклятие');
  assert.equal(st.grid.filter(t => t === curseTile).length, 1, 'в сетке лежит тот же объект проклятия');
  assert.ok(!st.grid.includes(originalTile), 'исходная плитка изъята из сетки');
  assert.notEqual(deckRoleOf(originalTile.id), 'sustain', 'лечащая плитка не изъята');
  assert.equal(st.grid.filter(t => t).length, 15, 'плиток в сетке 15');

  await state.endTurn(); // ход 5 (первый полный с проклятием) → 6
  assert.equal(st.tempCurse.turnsLeft, 1, 'после первого хода остался 1');
  assert.equal(st.grid.filter(t => t && t.id === 'curse').length, 1, 'проклятие ещё в сетке');

  await state.endTurn(); // ход 6 (второй полный) → 7: восстановление после двух перемешиваний
  assert.equal(st.tempCurse, null, 'временное состояние очищено');
  assert.equal(st.grid.filter(t => t && t.id === 'curse').length, 0, 'проклятий в сетке нет');
  assert.ok(st.grid.includes(originalTile), 'исходная плитка вернулась (тот же объект)');
  assert.ok(!st.grid.includes(curseTile), 'объект проклятия удалён из сетки');
  const idsAfter = st.grid.filter(t => t).map(t => t.id).sort().join(',');
  assert.equal(idsAfter, idsBefore, 'состав колоды полностью восстановлен');
  assert.equal(st.grid.filter(t => t).length, 15);
});

test('Восстановление после перемешивания и обмена (поиск по ссылке)', () => {
  const grid = makeGrid({ ...TILE_CTX });
  const before = grid.filter(t => t).map(t => t.id).sort().join(',');
  const info = injectTemporaryCurse(grid, () => 0.5, { rows: [1, 2, 3] });
  assert.ok(info);
  for (let i = 0; i < 5; i++) shuffle(grid);
  const from = grid.indexOf(info.curseTile);
  const to = grid.findIndex((t, i) => t && i !== from);
  [grid[from], grid[to]] = [grid[to], grid[from]]; // обмен местами
  const restored = restoreTemporaryCurse(grid, info.curseTile, info.originalTile);
  assert.equal(restored, to, 'исходная плитка встала на текущее место проклятия');
  assert.equal(grid[to], info.originalTile);
  assert.ok(!grid.includes(info.curseTile));
  assert.equal(grid.filter(t => t).map(t => t.id).sort().join(','), before, 'состав восстановлен');
  assert.equal(restoreTemporaryCurse(grid, info.curseTile, info.originalTile), -1, 'повторный вызов безопасен');
});

test('restoreTemporaryCurse безопасен, если проклятия в сетке уже нет', () => {
  const grid = makeGrid({ ...TILE_CTX });
  const info = injectTemporaryCurse(grid, Math.random, { rows: [1, 2, 3] });
  grid[grid.indexOf(info.curseTile)] = tile('sword'); // проклятие «потерялось»
  assert.equal(restoreTemporaryCurse(grid, info.curseTile, info.originalTile), -1);
  assert.equal(restoreTemporaryCurse(null, info.curseTile, info.originalTile), -1);
  assert.equal(restoreTemporaryCurse(grid, null, null), -1);
});

test('Дубликаты запрещены: второе проклятие не появляется, пока активно первое', async () => {
  // board: повторная вставка при наличии проклятия в сетке
  const grid = makeGrid({ ...TILE_CTX });
  const first = injectTemporaryCurse(grid, Math.random, { rows: [1, 2, 3] });
  assert.ok(first);
  assert.equal(injectTemporaryCurse(grid, Math.random, { rows: [1, 2, 3] }), null);
  assert.equal(injectCurse(grid, Math.random, { rows: [1, 2, 3] }), null);
  assert.equal(grid.filter(t => t && t.id === 'curse').length, 1);

  // state: повторный сглаз (8-й ход) при активном проклятии не добавляет второе
  const st = startNecroBattle();
  await state.endTurn(); // ход 4 → 5
  const active = st.tempCurse;
  assert.ok(active);
  st.turn = 8;
  st.tempCurse.turnsLeft = 5;
  st.busy = false;
  st.gameOver = false;
  st.enemyHp = 5000;
  await state.endTurn(); // 8-й ход: hex срабатывает, но проклятие уже есть
  assert.equal(st.tempCurse, active, 'активное проклятие не подменено');
  assert.equal(st.grid.filter(t => t && t.id === 'curse').length, 1, 'в сетке по-прежнему одно проклятие');
  assert.equal(st.grid.filter(t => t === active.curseTile).length, 1);
  assert.ok(!st.grid.includes(active.originalTile));
});

test('Лечащие плитки проклятие не заменяет; если целей нет — проклятие не накладывается', async () => {
  // board: в нижних рядах только лечащие
  const onlySustain = new Array(16).fill(null);
  for (let i = 0; i < 4; i++) onlySustain[i] = tile('sword');
  const sustainIds = ['heal', 'herb', 'meat', 'potion'];
  for (let i = 4; i < 15; i++) onlySustain[i] = tile(sustainIds[i % sustainIds.length]);
  assert.equal(injectTemporaryCurse(onlySustain, Math.random, { rows: [1, 2, 3] }), null);
  assert.equal(injectCurse(onlySustain, Math.random, { rows: [1, 2, 3] }), null);
  assert.equal(onlySustain.filter(t => t && t.id === 'curse').length, 0);

  // board: на реальных колодах лечащая плитка не изымается
  for (let i = 0; i < 300; i++) {
    const grid = makeGrid({ ...TILE_CTX });
    const sustainBefore = grid.filter(t => t && deckRoleOf(t.id) === 'sustain').length;
    const info = injectTemporaryCurse(grid, Math.random, { rows: [1, 2, 3] });
    assert.ok(info);
    assert.notEqual(deckRoleOf(info.originalTile.id), 'sustain', 'изъята не лечащая плитка');
    const sustainAfter = grid.filter(t => t && deckRoleOf(t.id) === 'sustain').length;
    assert.equal(sustainAfter, sustainBefore, 'число лечащих плиток не изменилось');
  }

  // state: у некроманта все нижние ряды — лечащие → проклятие пропускается
  const st = startNecroBattle();
  const grid = new Array(16).fill(null);
  for (let i = 0; i < 4; i++) grid[i] = tile('sword');
  for (let i = 4; i < 15; i++) grid[i] = tile(sustainIds[i % sustainIds.length]);
  st.grid = grid;
  await state.endTurn(); // ход 4 → 5
  assert.equal(st.tempCurse, null, 'безопасной цели нет — проклятие не наложено');
  assert.equal(st.grid.filter(t => t && t.id === 'curse').length, 0);
  assert.equal(st.movesLeft, st.maxMoves - 2, 'сглаз при этом сработал (−2 сдвига)');
  assert.equal(st.nextMovePenalty, 0);
});

test('Победа очищает временное проклятие', async () => {
  const st = startNecroBattle();
  await state.endTurn(); // проклятие наложено (ход 5)
  assert.ok(st.tempCurse);
  st.grid[0] = tile('sword');
  st.enemyHp = 1;
  st.enemyStun = false;
  st.reflectNext = false;
  st.playerHp = 30;
  await state.endTurn();
  assert.equal(st.phase, 'draft', 'победа');
  assert.equal(st.gameOver, true);
  assert.equal(st.tempCurse, null, 'победа сбрасывает временное проклятие');
});

test('Поражение очищает временное проклятие', async () => {
  const st = startNecroBattle();
  await state.endTurn(); // проклятие наложено (ход 5)
  assert.ok(st.tempCurse);
  for (let c = 0; c < 4; c++) st.grid[c] = null; // верхний ряд пуст
  st.enemyHp = 5000;
  st.enemyAtk = 999;
  st.playerHp = 1;
  st.block = 0;
  st.enemyStun = false;
  st.reflectNext = false;
  st.busy = false;
  await state.endTurn();
  assert.equal(st.gameOver, true);
  assert.equal(st.shopOpen, false, 'поражение');
  assert.equal(st.tempCurse, null, 'поражение сбрасывает временное проклятие');
});

test('Переход к следующему врагу и рестарт очищают временное состояние', async () => {
  // победа с активным проклятием → nextBattle
  const st = startNecroBattle();
  await state.endTurn(); // проклятие (ход 5)
  st.grid[0] = tile('sword');
  st.grid[4] = tile('dagger'); // проклятие могло лечь ровно под мечом — убираем штраф, чтобы удар был добивающим
  st.enemyHp = 1;
  st.enemyStun = false;
  st.reflectNext = false;
  await state.endTurn();
  assert.equal(st.phase, 'draft');
  state.startBattle({ type: 'battle' });
  assert.equal(state.gameState.tempCurse, null, 'startBattle очищает временное проклятие');
  assert.equal(state.gameState.grid.filter(t => t && t.id === 'curse').length, 0, 'в новой сетке нет проклятий');
  assert.equal(state.gameState.grid.filter(t => t).length, 15);

  // рестарт (init) при активном проклятии
  const st2 = startNecroBattle();
  await state.endTurn();
  assert.ok(st2.tempCurse);
  state.init();
  assert.equal(state.gameState.tempCurse, null, 'init очищает временное проклятие');
  assert.equal(state.gameState.grid.filter(t => t && t.id === 'curse').length, 0);
  assert.equal(state.gameState.enemy.id, 'goblin', 'новый забег — первый враг');
});

test('Боевая механика проклятия сохранена: проклятие под верхней плиткой даёт −3 к силе', async () => {
  const grid = new Array(16).fill(null);
  grid[0] = tile('sword'); // верхняя плитка
  grid[4] = tile('curse'); // проклятие ровно под ней
  const st = startNecroBattle();
  st.grid = grid;
  st.block = 0;
  st.enemyAtk = 0;
  const before = st.enemyHp;
  // Фиксируем случайность: иначе 15%-й крит меча иногда делает тест красным.
  const originalRandom = Math.random;
  Math.random = () => 0.99;
  try {
    await state.endTurn(); // ход 4 → 5: проклятие под мечом даёт −3 к силе (4 − 3 = 1)
  } finally {
    Math.random = originalRandom;
  }
  const dealt = before - st.enemyHp;
  assert.ok(dealt <= 1, 'проклятие под верхней плиткой ослабляет её на 3 (меч 4 − 3 = 1)');
});
