// Регрессия: сдвиг плитки кликом больше не перерисовывает поле целиком повторно —
// вспышка снимается точечно через clearTileFlash().
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, loadStateModule } from './dom-stub.mjs';

installDomStub();
const state = await loadStateModule('clickflash');

test('onTileClick: сдвиг тратит ход, вспышка снимается без второй полной перерисовки', () => {
  state.init();
  const st = state.gameState;
  const empty = st.grid.indexOf(null);
  const candidates = [
    empty - 4, empty + 4,
    empty % 4 > 0 ? empty - 1 : -1,
    empty % 4 < 3 ? empty + 1 : -1,
  ].filter(i => i >= 0 && i < 16 && st.grid[i]);
  assert.ok(candidates.length > 0, 'у пустой клетки есть соседняя плитка');
  const from = candidates[0];
  const movedId = st.grid[from].id;
  const movesBefore = st.movesLeft;

  state.onTileClick(from);

  assert.equal(st.movesLeft, movesBefore - 1, 'сдвиг потратил один ход');
  assert.equal(st.grid[empty].id, movedId, 'плитка встала в пустую клетку');
  assert.equal(st.grid[from], null, 'старая клетка стала пустой');
  assert.equal(st.lastMoved, null, 'setTimeout в заглушке сработал сразу');
  const board = document.getElementById('board');
  assert.equal(board.children.length, 16, 'поле отрисовано один раз');
  const flashed = board.children.filter(el => el.classList.contains('flash'));
  assert.equal(flashed.length, 0, 'класс flash снят точечно');
});

test('onTileClick: клик по не-соседней плитке не тратит ход', () => {
  const st = state.gameState;
  const empty = st.grid.indexOf(null);
  const far = [...Array(16).keys()].find(i => i !== empty && st.grid[i] && Math.abs((i >> 2) - (empty >> 2)) + Math.abs((i % 4) - (empty % 4)) > 1);
  assert.ok(far !== undefined);
  const movesBefore = st.movesLeft;
  state.onTileClick(far);
  assert.equal(st.movesLeft, movesBefore, 'ход не потрачен');
});
