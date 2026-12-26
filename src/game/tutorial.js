/* ===== Обучение: подсказка первого хода (P0.1) =====
   Чистые правила без DOM и без импорта state.js. Две задачи:
     1) findTutorialMove(grid, ctx) — найти в текущей раскладке позицию, где обычное оружие
        в верхнем ряду сдвигается ПО ГОРИЗОНТАЛИ в пустоту, стоящую над ↑+ (тогда сила
        оружия вырастет на сумму цепочки). Если такой пары нет — подсказать разрешённый
        сдвиг БЕЗ обещания усиления.
     2) arrangeTutorialStart(grid, ctx) — если пары нет, но подходящие экземпляры в сетке
        есть, устроить позицию ПЕРЕСТАНОВКОЙ уже созданных плиток (ссылки меняются местами,
        состав колоды, характеристики и заточки не трогаются; генератор колоды не вызывается).
   Тексты подсказок — тоже здесь, чтобы их проверяли тесты без DOM. */
import { colBoostInfo, colCurse, compassDeltas, effectivePower, tileBasePower } from './combat.js';

// «Обычное оружие» — простые атакующие плитки (меч, кинжал, топор). Особые механики
// (Хаос, Бомба, Арбалет, Молот, Огонь, Жало, Эхо, Берсерк, Метеор) сюда не входят.
export const PLAIN_WEAPON_IDS = ['sword', 'dagger', 'axe'];

const DIRECTION_BY_STEP = {
  right: 'вправо',
  left: 'влево',
  up: 'вверх',
  down: 'вниз',
};

export function isPlainWeapon(tile) {
  return !!tile && tile.type === 'attack' && PLAIN_WEAPON_IDS.includes(tile.id);
}

// Направление сдвига плитки из from в to (соседние клетки) — для текста подсказки.
export function stepDirection(from, to) {
  if (to === from + 1 && Math.floor(from / 4) === Math.floor(to / 4)) return 'right';
  if (to === from - 1 && Math.floor(from / 4) === Math.floor(to / 4)) return 'left';
  if (to === from + 4) return 'down';
  if (to === from - 4) return 'up';
  return null;
}

export function directionWord(dir) {
  return DIRECTION_BY_STEP[dir] || '';
}

// Сетка после сдвига плитки from → to (копия массива: исходная сетка не меняется).
export function gridAfterShift(grid, from, to) {
  const next = grid.slice();
  next[to] = next[from];
  next[from] = null;
  return next;
}

// Сила плитки в верхнем ряду после сдвига — по общим правилам боя (tileBasePower + ↑+ − проклятие).
export function moveOutcome(grid, from, to, ctx = {}) {
  const next = gridAfterShift(grid, from, to);
  const col = to % 4;
  const tile = next[to];
  const boostInfo = colBoostInfo(next, col);
  const compass = compassDeltas(next, ctx.meta || {})[col] || 0;
  const boost = boostInfo.boost + compass;
  const penalty = colCurse(next, col, ctx.meta || {});
  const base = tileBasePower(next, col, tile, ctx.playerHp || 0, ctx.playerMaxHp || 0);
  return {
    grid: next, col, tile, base, boost, amplified: boostInfo.amplified, penalty,
    effective: effectivePower(base, boost, penalty),
  };
}

function insideGrid(i) {
  return Number.isInteger(i) && i >= 0 && i < 16;
}

// Текст подсказки по позиции: «Сдвинь кинжал вправо на ↑+2».
export function hintText(hint) {
  if (!hint) return '';
  const name = String(hint.tileName || 'плитку').toLowerCase();
  const dir = directionWord(hint.dir);
  if (hint.kind === 'boost') {
    const amp = hint.amplified ? ' ×2' : '';
    return `Сдвинь ${name} ${dir} на ↑+${hint.boost}${amp}`;
  }
  return `Сдвинь ${name} ${dir}`;
}

// Расчёт после верного сдвига: сила ДО крита из общих правил и разрешение завершить ход.
export function hintResultText(hint) {
  if (!hint) return '';
  const parts = [`${hint.tileName} ${hint.base}`];
  if (hint.boost) parts.push(`+ ${hint.boost}↑${hint.amplified ? ' ×2' : ''}`);
  if (hint.penalty) parts.push(`− ${hint.penalty}💀`);
  return `${parts.join(' ')} = ${hint.effective} до крита. Можно завершить ход.`;
}

function makeHint(grid, from, to, ctx, kind) {
  if (!insideGrid(from) || !insideGrid(to)) return null;
  const tile = grid[from];
  if (!tile) return null;
  const dir = stepDirection(from, to);
  if (!dir) return null;
  const out = moveOutcome(grid, from, to, ctx);
  return {
    kind,
    from, to, dir,
    col: out.col,
    tileId: tile.id,
    tileName: tile.name,
    base: out.base,
    boost: out.boost,
    amplified: out.amplified,
    penalty: out.penalty,
    effective: out.effective,
    promise: kind === 'boost',
  };
}

/* Подсказка первого хода.
   1) Идеальная позиция: пустота в верхнем ряду, рядом с ней обычное оружие, а под
      пустотой — цепочка ↑+ (после сдвига оружие встанет в столбец с усилением).
      Обе стороны равноправны: выбирается вариант с большей силой после сдвига.
   2) Если усиления нет — разрешённый сдвиг без обещания: сначала обычное оружие в
      верхний ряд, иначе любая соседняя с пустотой плитка.
   Возвращает объект подсказки (см. makeHint) либо null (сдвигов нет вовсе). */
export function findTutorialMove(grid, ctx = {}) {
  if (!Array.isArray(grid) || grid.length !== 16) return null;
  const emptyIdx = grid.indexOf(null);
  if (emptyIdx < 0) return null;

  const candidates = [];
  if (emptyIdx < 4) {
    for (const from of [emptyIdx - 1, emptyIdx + 1]) {
      if (from < 0 || from > 3) continue;
      if (!isPlainWeapon(grid[from])) continue;
      const hint = makeHint(grid, from, emptyIdx, ctx, 'boost');
      if (hint && hint.boost > 0) candidates.push(hint);
    }
  }
  if (candidates.length) {
    candidates.sort((a, b) => (b.effective - a.effective) || (b.boost - a.boost) || (a.from - b.from));
    return candidates[0];
  }

  // Усиления нет — подсказываем разрешённый сдвиг без обещания усиления.
  const neighbours = [emptyIdx - 4, emptyIdx + 4, emptyIdx - 1, emptyIdx + 1]
    .filter(i => insideGrid(i) && grid[i] && stepDirection(i, emptyIdx));
  if (!neighbours.length) return null;
  const weapons = neighbours.filter(i => isPlainWeapon(grid[i]));
  const attacks = neighbours.filter(i => grid[i].type === 'attack' || grid[i].type === 'vampire');
  const pick = weapons[0] ?? attacks[0] ?? neighbours[0];
  const kind = weapons.length || attacks.length ? 'plain' : 'move';
  return makeHint(grid, pick, emptyIdx, ctx, kind);
}

/* Перестановка УЖЕ СОЗДАННЫХ экземпляров: если в сетке есть хотя бы одно обычное оружие
   и хотя бы одна ↑+-плитка, ставим пустоту в верхний ряд, оружие — по горизонтали рядом
   с ней, а ↑+ — прямо под пустотой. Никакие плитки не создаются и не изменяются:
   меняются только ссылки местами, поэтому 15 экземпляров, один null, силы и заточки
   копий сохраняются. Возвращает подсказку для устроенной позиции (или null, если пары
   в сетке нет вовсе — тогда работает обычная подсказка без обещания усиления). */
export function arrangeTutorialStart(grid, ctx = {}) {
  if (!Array.isArray(grid) || grid.length !== 16) return null;
  const existing = findTutorialMove(grid, ctx);
  if (existing && existing.kind === 'boost') return existing;

  const weaponIdx = grid.findIndex(t => isPlainWeapon(t));
  const boostIdx = grid.findIndex(t => t && t.type === 'boost' && (t.boost || 0) > 0);
  if (weaponIdx < 0 || boostIdx < 0) return null;

  const swap = (a, b) => {
    if (a === b || !insideGrid(a) || !insideGrid(b)) return;
    const tmp = grid[a]; grid[a] = grid[b]; grid[b] = tmp;
  };

  // Столбец с ↑+: если усилитель уже во втором ряду — берём его столбец, иначе первый.
  const col = boostIdx >= 4 && boostIdx <= 7 ? boostIdx - 4 : 0;
  const boostSlot = 4 + col;
  const weaponTile = grid[weaponIdx];
  const boostTile = grid[boostIdx];
  if (grid[boostSlot] !== boostTile) swap(grid.indexOf(boostTile), boostSlot);
  // Пустота — в верхний ряд над усилителем.
  const emptyNow = grid.indexOf(null);
  if (emptyNow !== col) swap(emptyNow, col);
  // Оружие — по горизонтали рядом с пустотой (справа, если есть место).
  const side = col < 3 ? col + 1 : col - 1;
  const weaponNow = grid.indexOf(weaponTile);
  if (weaponNow !== side) swap(weaponNow, side);

  const arranged = findTutorialMove(grid, ctx);
  return arranged && arranged.kind === 'boost' ? arranged : null;
}

// Совпал ли фактический сдвиг с подсказкой (плитка ушла из from в to).
export function isHintMove(hint, from, to) {
  return !!hint && hint.from === from && hint.to === to;
}
