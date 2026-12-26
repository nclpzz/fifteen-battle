// Регрессия canvas-FX (render.js): цикл requestAnimationFrame не крутится вхолостую,
// rect'ы факелов кэшируются, всплывающие числа запускают цикл по требованию.
import test from 'node:test';
import assert from 'node:assert/strict';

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
    this._ctx = null;
    this._html = '';
  }
  set innerHTML(v) { this._html = String(v); }
  get innerHTML() { return this._html; }
  appendChild(c) { this.children.push(c); return c; }
  insertAdjacentHTML() {}
  addEventListener() {}
  setAttribute() {}
  querySelectorAll() { return []; }
  getContext() { return this._ctx; }
  getBoundingClientRect() { return { left: 10, top: 20, right: 110, bottom: 60, width: 100, height: 40 }; }
}

function setupDom({ reduceMotion, torchCount }) {
  const calls = { clearRect: 0, fillRect: 0, fillText: 0, strokeText: 0, torchRects: 0 };
  const raf = [];
  const elements = new Map();
  let torches = [];
  const fakeCtx = {
    globalAlpha: 1, fillStyle: '', font: '', textAlign: '', textBaseline: '',
    lineWidth: 0, strokeStyle: '', imageSmoothingEnabled: true,
    clearRect() { calls.clearRect++; },
    fillRect() { calls.fillRect++; },
    fillText() { calls.fillText++; },
    strokeText() { calls.strokeText++; },
    setTransform() {}, save() {}, restore() {}, translate() {}, scale() {},
  };

  globalThis.document = {
    documentElement: { style: { setProperty() {} } },
    getElementById(id) {
      if (!elements.has(id)) {
        const el = new El('div');
        if (id === 'fxCanvas') el._ctx = fakeCtx;
        elements.set(id, el);
      }
      return elements.get(id);
    },
    createElement(tag) { return new El(tag); },
    querySelectorAll(sel) {
      if (sel === '.torch') return torches;
      return { forEach() {} };
    },
    addEventListener() {},
  };
  if (torchCount > 0) {
    torches = Array.from({ length: torchCount }, () => ({
      getBoundingClientRect() {
        calls.torchRects++;
        return { left: 40, top: 50, right: 86, bottom: 122, width: 46, height: 72 };
      },
    }));
  }
  globalThis.window = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    matchMedia: () => ({ matches: reduceMotion }),
    addEventListener() {},
  };
  globalThis.requestAnimationFrame = cb => { raf.push(cb); return raf.length; };
  globalThis.setTimeout = (fn) => { fn(); return 0; };
  return { calls, raf };
}

function runFrames(raf, { max = 120, dt = 50 } = {}) {
  let ts = 0;
  let frames = 0;
  while (raf.length && frames < max) {
    const cb = raf.shift();
    ts += dt;
    cb(ts);
    frames++;
  }
  return frames;
}

async function loadRender(tag) {
  return import(new URL(`../src/ui/render.js?${tag}`, import.meta.url).href);
}

test('canvas-FX: при prefers-reduced-motion цикл запускается по требованию и засыпает', async () => {
  const { calls, raf } = setupDom({ reduceMotion: true, torchCount: 0 });
  const render = await loadRender('fxidle');
  render.configureRender({ state: {}, meta: { sound: false }, run: { wins: 0 } });
  assert.equal(raf.length, 0, 'без искр и анимаций цикл не запущен');
  render.floater('playerPanel', '+5', 'fl-heal');
  assert.ok(raf.length > 0, 'всплывающее число будит цикл');
  const frames = runFrames(raf, { max: 120, dt: 50 });
  assert.ok(frames > 0 && frames < 120, 'цикл завершился сам');
  assert.equal(raf.length, 0, 'очередь кадров пуста — цикл остановлен');
  assert.ok(calls.clearRect > 0 && calls.fillText > 0, 'число нарисовано');
  assert.equal(calls.torchRects, 0);
});

test('canvas-FX: без факелов в обычном режиме холостой цикл не крутится', async () => {
  const { raf } = setupDom({ reduceMotion: false, torchCount: 0 });
  const render = await loadRender('fxnotorch');
  render.configureRender({ state: {}, meta: { sound: false }, run: { wins: 0 } });
  assert.equal(raf.length, 0, 'нет факелов — нет фонового цикла');
  render.floater('enemyPanel', '−3', 'fl-dmg');
  assert.ok(raf.length > 0, 'всплывающее число запускает цикл');
  const frames = runFrames(raf, { max: 120, dt: 50 });
  assert.ok(frames > 0 && frames < 120, 'цикл завершился сам');
  assert.equal(raf.length, 0);
});

test('canvas-FX: с факелами цикл идёт, но rect факелов считается один раз', async () => {
  const { calls, raf } = setupDom({ reduceMotion: false, torchCount: 2 });
  await loadRender('fxtorch');
  assert.equal(raf.length, 1, 'цикл искр запущен сразу');
  assert.equal(calls.torchRects, 2, 'rect факелов посчитан один раз при старте');
  let ts = 0;
  for (let i = 0; i < 10; i++) {
    assert.equal(raf.length, 1, 'кадр запланирован');
    const cb = raf.shift();
    ts += 16;
    cb(ts);
  }
  assert.equal(raf.length, 1, 'цикл продолжается, пока нужны искры');
  assert.equal(calls.torchRects, 2, 'на каждый кадр rect факелов не пересчитывается');
  assert.ok(calls.fillRect > 0, 'искры рисуются');
});
