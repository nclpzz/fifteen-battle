// Сквозной smoke-тест игрового цикла без браузера: минимальная DOM-заглушка + state.js.
// Запуск: node tests/smoke.dom.mjs   (не входит в node --test: это ручная проверка цикла)
import assert from 'node:assert/strict';

// ===== Минимальная DOM-заглушка (только то, что нужно render.js) =====
function makeClassList() {
  const set = new Set();
  return {
    add(...c) { c.forEach(x => set.add(x)); },
    remove(...c) { c.forEach(x => set.delete(x)); },
    toggle(c, force) {
      if (force === undefined) { if (set.has(c)) set.delete(c); else set.add(c); }
      else if (force) set.add(c); else set.delete(c);
      return set.has(c);
    },
    contains(c) { return set.has(c); },
  };
}
class El {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.classList = makeClassList();
    this.style = {};
    this.dataset = {};
    this.attributes = {};
    this.listeners = {};
    this._html = '';
    this._text = '';
    this.disabled = false;
    this.inert = false;
    this.title = '';
    this.tabIndex = -1;
    this.scrollLeft = 0;
    this.scrollTop = 0;
    this.scrollWidth = 0;
    this.scrollHeight = 0;
    this.offsetLeft = 0;
    this.offsetTop = 0;
    this.offsetWidth = 0;
  }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); if (v === '') this.children = []; }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); }
  appendChild(c) { this.children.push(c); return c; }
  insertAdjacentHTML() {}
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  setAttribute(k, v) { this.attributes[k] = v; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 }; }
  focus() {}
  click() {}
  querySelectorAll() { return []; }
  closest() { return null; }
}
const elements = new Map();
globalThis.document = {
  documentElement: { style: { setProperty() {} } },
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, new El('div'));
    return elements.get(id);
  },
  createElement(tag) { return new El(tag); },
  querySelectorAll() { return { forEach() {} }; },
  addEventListener() {},
};
globalThis.window = {
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  matchMedia: () => ({ matches: false }),
  addEventListener() {},
};
globalThis.requestAnimationFrame = () => 0;
// Анимационные паузы endTurn не нужны: выполняем колбэки сразу
globalThis.setTimeout = (fn) => { fn(); return 0; };

const state = await import('../src/game/state.js');
const { makeTile, deckRoleOf } = await import('../src/game/board.js');

const TILE_CTX = { upgrades: {}, meta: { rareBought: {} } };
const counts = (grid) => {
  const c = {};
  for (const t of grid) if (t) { const r = deckRoleOf(t.id) || 'curse'; c[r] = (c[r] || 0) + 1; }
  return c;
};
const checkGrid = (label) => {
  const g = state.gameState.grid;
  assert.equal(g.length, 16, `${label}: 16 клеток`);
  assert.equal(g.filter(t => t === null).length, 1, `${label}: одна пустая клетка`);
  assert.equal(g.filter(t => t).length, 15, `${label}: 15 плиток`);
  return counts(g);
};

// 1. init: первый враг — гоблин, колода по составу
state.init();
assert.equal(state.gameState.enemy.id, 'goblin', 'первый бой — гоблин');
assert.equal(state.gameState.enemy.hp, 96);
assert.equal(state.gameState.enemyHp, 96);
let r = checkGrid('init');
assert.ok(!r.curse, 'в стартовой колоде нет проклятий');
assert.ok(r.attack >= 5 && r.boost >= 3 && r.sustain >= 2 && r.defense >= 2, 'состав категорий в сетке');
console.log('1. init: гоблин 96 HP, состав колоды:', JSON.stringify(r));

// 2. Победа: верхний ряд бьёт, враг с 1 HP; после победы открывается трофей, дрейфа плиток нет
{
  const st = state.gameState;
  st.grid[0] = makeTile('sword', TILE_CTX);
  st.enemyHp = 1;
  const before = st.grid.filter(t => t).map(t => t.id).sort().join(',');
  await state.endTurn();
  assert.equal(st.enemyHp, 0);
  assert.equal(st.gameOver, true, 'после победы бой окончен');
  assert.equal(st.phase, 'draft', 'открыт выбор трофея');
  assert.equal(st.draft.offers.length, 3, 'три предложения');
  assert.equal(state.runStats.wins, 1, 'победа в забеге');
  assert.equal(state.meta.wins, 1, 'общий счётчик побед');
  const after = st.grid.filter(t => t).map(t => t.id).sort().join(',');
  assert.equal(after, before, 'состав плиток после хода не изменился (дрейф отключён)');
  state.skipDraft();
  assert.equal(st.phase, 'map', 'после трофея — карта');
  console.log('2. victory: трофей открыт, золото:', state.meta.gold, '| состав плиток сохранён | карта открыта');
}

// 3. startBattle: следующий враг масштабируется по прогрессу забега (run.wins = 1 → зомби 84+7 HP)
state.startBattle({ type: 'battle' });
assert.equal(state.gameState.enemy.id, 'zombie', 'второй бой — зомби');
assert.equal(state.gameState.enemy.hp, 84 + 7 * state.runStats.wins, 'HP врага по прогрессу забега');
assert.equal(state.gameState.enemyAtk, 5);
assert.equal(state.gameState.gameOver, false);
checkGrid('startBattle');
// сетка — это постоянная колода (мультимножество id)
{
  const g = state.gameState.grid.filter(t => t).map(t => t.id).sort().join(',');
  const d = state.runStats.deck.slice().sort().join(',');
  assert.equal(g, d, 'сетка боя собрана из колоды забега');
}
console.log('3. startBattle: зомби', state.gameState.enemy.hp, 'HP, атака', state.gameState.enemyAtk, '| бой', state.runStats.wins + 1, '| сетка = колода');

// 4. Проклятие: некромант на 4-м ходу накладывает ровно одно проклятие за бой
{
  const st = state.gameState;
  st.enemy = { id: 'necro', name: 'Некромант', icon: '🧙', hp: 90, atk: 5, reward: 18, trait: 'hex', traitDesc: '', armor: 0 };
  st.enemyHp = 9999;
  st.enemyMaxHp = 9999;
  st.enemyAtk = 5;
  st.turn = 4;
  st.busy = false;
  st.gameOver = false;
  st.playerHp = 40;
  const sustainBefore = counts(st.grid).sustain;
  await state.endTurn();
  let c = checkGrid('necromancer-1');
  assert.equal(c.curse, 1, 'некромант накладывает одно проклятие');
  assert.ok(c.sustain >= sustainBefore, 'лечащие плитки не превращены в проклятие');
  assert.equal(st.movesLeft, st.maxMoves - 2, 'сглаз украл 2 сдвига');
  // ещё один сглаз (8-й ход): проклятие всё ещё одно
  st.turn = 8;
  st.enemyHp = 9999;
  st.busy = false;
  await state.endTurn();
  c = checkGrid('necromancer-2');
  assert.equal(c.curse, 1, 'второе проклятие не появляется');
  console.log('4. necromancer: проклятий в колоде:', c.curse, '| sustain:', c.sustain);
}

// 5. Поражение: сильный удар при 1 HP
{
  const st = state.gameState;
  st.turn = 1;
  st.busy = false;
  st.gameOver = false;
  st.playerHp = 1;
  st.enemyAtk = 50;
  st.enemyHp = 9999;
  st.enemyStun = false;
  st.reflectNext = false;
  st.block = 0;
  // убираем из верхнего ряда лечение/щит/зеркало/сеть, чтобы исход был однозначным
  for (let col = 0; col < 4; col++) {
    const t = st.grid[col];
    if (t && ['heal', 'cleanse', 'block', 'reflect', 'stun'].includes(t.type)) st.grid[col] = makeTile('sword', TILE_CTX);
  }
  await state.endTurn();
  assert.equal(st.gameOver, true, 'поражение при 0 HP');
  assert.equal(st.playerHp, 0);
  assert.ok(state.runStats.defeatReason.length > 0, 'причина поражения записана');
  console.log('5. defeat:', state.runStats.defeatReason, '| ходов:', state.runStats.turns);
}

console.log('SMOKE OK: полный цикл init → бой → победа → трофей → карта → следующий бой → проклятие → поражение');
