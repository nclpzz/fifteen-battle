// P0.1: подсказка первого хода. Чистые правила (src/game/tutorial.js) + сквозной сценарий
// через state.js с DOM-заглушкой: разные раскладки, обе стороны, отсутствие пары,
// пропуск и повторный вход, сохранность 15 экземпляров и одной пустой клетки.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { makeTile, DECK_SIZE } from '../src/game/board.js';
import { boostChargeEvents } from '../src/game/combat.js';
import {
  PLAIN_WEAPON_IDS, findTutorialMove, arrangeTutorialStart, hintText, hintResultText,
  isHintMove, stepDirection,
} from '../src/game/tutorial.js';

const CTX = { upgrades: {}, meta: { rareBought: {} }, playerHp: 40, playerMaxHp: 40 };
const T = (id, up = 0) => makeTile(id, { ...CTX, up });

// Сетка из 15 плиток и одной пустой клетки: ids — 16 элементов (null — пустота).
function gridOf(ids) {
  return ids.map(id => (id === null ? null : T(id)));
}
// Полная сетка из 15 плиток с пустотой в указанной клетке.
function fullGrid(emptyIdx, top = []) {
  const ids = [];
  for (let i = 0; i < 16; i++) ids.push('shield');
  ids[emptyIdx] = null;
  for (const [i, id] of top) ids[i] = id;
  return gridOf(ids);
}
const multiset = grid => grid.map(t => (t ? t.id : null)).sort().join(',');
const refs = grid => grid.filter(Boolean);

test('направление сдвига и «обычное оружие»', () => {
  assert.deepEqual(PLAIN_WEAPON_IDS, ['sword', 'dagger', 'axe']);
  assert.equal(stepDirection(0, 1), 'right');
  assert.equal(stepDirection(1, 0), 'left');
  assert.equal(stepDirection(4, 0), 'up');
  assert.equal(stepDirection(0, 4), 'down');
  assert.equal(stepDirection(0, 5), null, 'по диагонали сдвига нет');
});

test('подсказка справа: пустота в верхнем ряду, оружие слева, ↑+ под пустотой', () => {
  const grid = fullGrid(1, [[0, 'dagger'], [5, 'star']]); // star = ↑+2
  const hint = findTutorialMove(grid, CTX);
  assert.ok(hint, 'позиция найдена');
  assert.equal(hint.kind, 'boost');
  assert.equal(hint.from, 0);
  assert.equal(hint.to, 1);
  assert.equal(hint.dir, 'right');
  assert.equal(hint.base, 3, 'кинжал бьёт на 3');
  assert.equal(hint.boost, 2, '↑+2 под пустотой');
  assert.equal(hint.effective, 5, 'сила 3 с ↑+2 даёт 5');
  assert.equal(hintText(hint), 'Сдвинь кинжал вправо на ↑+2');
  assert.equal(hintResultText(hint), 'Кинжал 3 + 2↑ = 5 до крита. Можно завершить ход.');
  assert.equal(hint.promise, true);
});

test('подсказка слева: та же позиция зеркально', () => {
  const grid = fullGrid(2, [[3, 'axe'], [6, 'runes']]); // runes = ↑+3
  const hint = findTutorialMove(grid, CTX);
  assert.ok(hint);
  assert.equal(hint.dir, 'left');
  assert.equal(hint.from, 3);
  assert.equal(hint.to, 2);
  assert.equal(hint.base, 5);
  assert.equal(hint.boost, 3);
  assert.equal(hint.effective, 8);
  assert.equal(hintText(hint), 'Сдвинь топор влево на ↑+3');
});

test('цепочка ↑+ из двух звеньев и «Призма» учитываются в силе', () => {
  // пустота (0,0), оружие справа в (0,2) → сдвиг влево, под пустотой цепочка из двух ↑+
  const grid = fullGrid(1, [[2, 'sword'], [5, 'star'], [9, 'runes']]);
  const hint = findTutorialMove(grid, CTX);
  assert.ok(hint);
  assert.equal(hint.dir, 'left');
  assert.equal(hint.base, 4, 'меч 4');
  assert.equal(hint.boost, 5, 'звезда +2 и руны +3 подряд');
  assert.equal(hint.effective, 9);
  // «Призма» под цепочкой удваивает сумму ↑+ (стоит сразу под ↑+, ряд 2)
  const withPrism = fullGrid(1, [[2, 'sword'], [5, 'star'], [9, 'prism']]);
  const prismHint = findTutorialMove(withPrism, CTX);
  assert.equal(prismHint.boost, 4, '↑+2 ×2 от призмы');
  assert.equal(prismHint.amplified, true);
});

test('нет пары: подсказывается разрешённый сдвиг без обещания усиления', () => {
  // В сетке нет ↑+ вовсе — promise быть не может.
  const ids = Array.from({ length: 16 }, () => 'shield');
  ids[0] = 'sword';
  ids[1] = null;
  const grid = gridOf(ids);
  const hint = findTutorialMove(grid, CTX);
  assert.ok(hint, 'разрешённый сдвиг есть');
  assert.equal(hint.kind, 'plain');
  assert.equal(hint.promise, false, 'усиления не обещаем');
  assert.equal(hint.boost, 0);
  assert.doesNotMatch(hintText(hint), /↑\+/, 'в тексте нет обещания ↑+');
  assert.equal(hintText(hint), 'Сдвинь меч вправо');
  // нет оружия вовсе — всё равно подсказываем разрешённый сдвиг
  const noWeapon = Array.from({ length: 16 }, (_, i) => (i === 1 ? null : 'shield'));
  const plain = findTutorialMove(gridOf(noWeapon), CTX);
  assert.ok(plain);
  assert.equal(plain.kind, 'move');
  assert.equal(plain.promise, false);
});

test('перестановка уже созданных экземпляров: состав, ссылки и силы копий сохраняются', () => {
  // Пустота в нижнем ряду, оружие и ↑+ вразброс — подходящей позиции в верхнем ряду нет.
  const ids = Array.from({ length: 16 }, () => 'shield');
  ids[13] = 'dagger';
  ids[14] = 'star';
  ids[15] = null;
  const grid = gridOf(ids);
  // Заточенная копия кинжала: сила 3 + 2 = 5 — должна сохраниться после перестановки.
  grid[13] = T('dagger', 2);
  const before = multiset(grid);
  const beforeRefs = refs(grid);
  const beforePowers = grid.map(t => (t ? `${t.id}:${t.power}:${t.boost}` : null)).sort();
  const natural = findTutorialMove(grid, CTX);
  assert.notEqual(natural.kind, 'boost', 'до перестановки усиления нет');

  const hint = arrangeTutorialStart(grid, CTX);
  assert.ok(hint, 'позиция устроена');
  assert.equal(hint.kind, 'boost');
  assert.equal(multiset(grid), before, 'состав колоды тот же (15 плиток и один null)');
  assert.equal(grid.filter(t => t === null).length, 1, 'пустая клетка ровно одна');
  assert.equal(grid.filter(Boolean).length, DECK_SIZE, 'ровно 15 плиток');
  for (const tile of beforeRefs) assert.ok(grid.includes(tile), 'экземпляр плитки сохранён по ссылке');
  const afterPowers = grid.map(t => (t ? `${t.id}:${t.power}:${t.boost}` : null)).sort();
  assert.deepEqual(afterPowers, beforePowers, 'силы и заточки копий не изменились');
  assert.equal(hint.tileId, 'dagger');
  assert.equal(hint.base, 5, 'заточенный кинжал бьёт на 3 + 2');
  assert.equal(hint.boost, 2);
  // Перестановка не тратит случайность.
  const originalRandom = Math.random;
  Math.random = () => { throw new Error('arrangeTutorialStart не должен звать Math.random'); };
  try {
    const grid2 = gridOf(ids);
    assert.ok(arrangeTutorialStart(grid2, CTX));
  } finally {
    Math.random = originalRandom;
  }
});

test('перестановка не трогает раскладку, если подходящая позиция уже есть', () => {
  const grid = fullGrid(1, [[0, 'dagger'], [5, 'star']]);
  const before = grid.map(t => (t ? t.id : null));
  const hint = arrangeTutorialStart(grid, CTX);
  assert.ok(hint && hint.kind === 'boost');
  assert.deepEqual(grid.map(t => (t ? t.id : null)), before, 'готовая раскладка не меняется');
  assert.equal(isHintMove(hint, 0, 1), true);
  assert.equal(isHintMove(hint, 1, 0), false);
});

test('нет пары вовсе (нет оружия или ↑+): перестановка не выдумывает плитки', () => {
  const noBoost = gridOf(Array.from({ length: 16 }, (_, i) => (i === 0 ? null : 'sword')));
  assert.equal(arrangeTutorialStart(noBoost, CTX), null, 'без ↑+ пары нет');
  const noWeapon = gridOf(Array.from({ length: 16 }, (_, i) => (i === 0 ? null : i === 5 ? 'star' : 'shield')));
  assert.equal(arrangeTutorialStart(noWeapon, CTX), null, 'без оружия пары нет');
});

// ===== Сквозной сценарий через state.js =====

test('первый ход стартового боя: подсказка, верный сдвиг, расчёт силы, отметка обучения', async () => {
  installDomStub(); // чистое хранилище: обучение ещё не пройдено
  const state = await loadStateModule('tutor1');
  state.init();
  const st = state.gameState;
  assert.equal(st.phase, 'battle');
  assert.equal(state.runStats.wins, 0);
  assert.ok(st.tutorial && st.tutorial.hint, 'подсказка первого хода показана');
  const hint = st.tutorial.hint;
  assert.equal(hint.kind, 'boost', 'в стартовой колоде есть и оружие, и ↑+ — позиция найдена или устроена');
  assert.equal(st.grid.filter(t => t === null).length, 1, 'одна пустая клетка');
  assert.equal(st.grid.filter(Boolean).length, 15, '15 плиток');
  assert.equal(st.grid[hint.from].id, hint.tileId, 'подсказка указывает на реальную плитку');
  assert.equal(st.grid[hint.to], null, 'цель сдвига — пустая клетка');

  const movesBefore = st.movesLeft;
  const gridBefore = st.grid.slice();
  const moved = gridBefore.slice();
  moved[hint.to] = moved[hint.from];
  moved[hint.from] = null;
  assert.ok(boostChargeEvents(gridBefore, moved).length > 0, 'после верного сдвига срабатывает зарядка цепочки ↑+');

  state.onTileClick(hint.from);
  assert.equal(st.movesLeft, movesBefore - 1, 'потрачен ровно один сдвиг');
  assert.equal(st.grid[hint.to].id, hint.tileId, 'плитка встала в верхний ряд');
  assert.equal(st.grid[hint.from], null, 'старая клетка опустела');
  assert.equal(st.tutorial.resolved, 'done', 'подсказка закрыта как выполненная');
  assert.match(st.tutorial.result, /до крита/, 'показан расчёт силы до крита');
  assert.match(st.tutorial.result, /Можно завершить ход/, 'разрешение завершить ход');
  assert.ok(st.tutorial.result.includes(`= ${hint.effective}`), 'сила совпадает с правилами');
  assert.equal(st.grid[hint.to].power, hint.base, 'сила копии не изменилась');
  // отметка обучения сохранена отдельно от pyat_save
  const raw = JSON.parse(globalThis.localStorage.getItem('pyat_tutorial'));
  assert.equal(raw.firstMoveDone, true, 'отметка обучения записана через адаптер');
  const save = JSON.parse(globalThis.localStorage.getItem('pyat_save') || '{}');
  assert.ok(!('tutorial' in save) && !('firstMoveDone' in save), 'схема pyat_save не изменилась');
  // автозалпа нет даже при нуле сдвигов
  st.movesLeft = 0;
  state.onTileClick(hint.from);
  assert.equal(st.phase, 'battle', 'ноль сдвигов не завершает ход автоматически');
  assert.equal(st.turn, 1);

  const tutorialHint = document.getElementById('tutorialHint');
  assert.equal(tutorialHint.classList.contains('hidden'), false, 'результат виден до залпа');
  const volley = state.endTurn();
  assert.equal(tutorialHint.classList.contains('hidden'), true, 'результат скрыт до показа расчёта урона');
  await volley;
  assert.equal(tutorialHint.classList.contains('hidden'), true, 'результат не возвращается после залпа');
});

test('иной ход убирает устаревший совет и закрывает обучение', async () => {
  installDomStub();
  const state = await loadStateModule('tutor2');
  state.init();
  const st = state.gameState;
  const hint = st.tutorial.hint;
  const emptyIdx = st.grid.indexOf(null);
  const other = [emptyIdx - 4, emptyIdx + 4, emptyIdx - 1, emptyIdx + 1]
    .find(i => i >= 0 && i < 16 && st.grid[i] && i !== hint.from);
  assert.ok(other !== undefined, 'есть другой разрешённый сдвиг');
  state.onTileClick(other);
  assert.equal(st.tutorial.resolved, 'moved', 'устаревший совет снят');
  assert.ok(!st.tutorial.result, 'расчёта нет — сдвиг был не тот');
  assert.equal(JSON.parse(globalThis.localStorage.getItem('pyat_tutorial')).firstMoveDone, true);
});

test('«Пропустить» и повторный вход: подсказка больше не показывается', async () => {
  installDomStub();
  const first = await loadStateModule('tutor3');
  first.init();
  assert.ok(first.gameState.tutorial, 'при первом знакомстве подсказка есть');
  first.skipTutorial();
  assert.equal(first.gameState.tutorial.resolved, 'skipped');
  assert.equal(first.gameState.movesLeft, 20, 'пропуск ничего не тратит');

  const second = await loadStateModule('tutor4'); // повторный вход читает отметку из хранилища
  second.init();
  assert.equal(second.gameState.tutorial, null, 'после пропуска подсказка не возвращается');
});

test('обучение однократное: после пройденного хода и нового боя подсказки нет', async () => {
  installDomStub();
  const state = await loadStateModule('tutor5');
  state.init();
  const st = state.gameState;
  const hint = st.tutorial.hint;
  state.onTileClick(hint.from);
  assert.equal(st.tutorial.resolved, 'done');
  state.victory();
  state.skipDraft();
  state.startBattle({ type: 'battle' });
  assert.equal(state.gameState.tutorial, null, 'в последующих боях подсказки нет');
  state.init();
  assert.equal(state.gameState.tutorial, null, 'повторный вход обучение не повторяет');
});
