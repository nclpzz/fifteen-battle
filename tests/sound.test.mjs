// P1.4: звук зарядки цепочки ↑+ и акцент крита.
// Прерванная цепочка не доигрывает запоздалые звуки (и в CSS-пути без GSAP тоже),
// одна завершённая цепочка даёт один финальный аккорд, крит звучит вместе с числом,
// выключенный звук и prefers-reduced-motion молчат.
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
    this.attributes = {};
    this.listeners = {};
    this.offsetLeft = 0; this.offsetTop = 0; this.offsetWidth = 0;
    this._html = ''; this._text = '';
    this._rect = { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 };
    this.removed = false; this.parent = null;
  }
  set innerHTML(v) { this._html = String(v); }
  get innerHTML() { return this._html; }
  set textContent(v) { this._text = String(v); }
  get textContent() { return this._text; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  remove() { this.removed = true; if (this.parent) this.parent.children = this.parent.children.filter(x => x !== this); }
  insertAdjacentHTML() {}
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  setAttribute(k, v) { this.attributes[k] = v; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  getBoundingClientRect() { return this._rect; }
  focus() {}
  click() {}
}

function makeFakeAudio() {
  const calls = [];
  class FakeCtx {
    constructor() {
      this.currentTime = 5; this.state = 'running'; this.sampleRate = 44100; this.destination = {};
    }
    async decodeAudioData(bytes) { return { size: bytes.byteLength, duration: 76 }; }
    createGain() {
      return {
        gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} },
        connect() {},
      };
    }
    createBufferSource() {
      return {
        context: this, playbackRate: { value: 1 }, connect() {},
        stop() { this.stopped = true; },
        start(t, offset, duration) {
          calls.push({ source: this, at: +(t - 5).toFixed(3), offset, duration });
        },
      };
    }
  }
  return { FakeCtx, calls };
}

function setupDom({ reduceMotion = false, audio = null } = {}) {
  const listeners = {};
  const elements = new Map();
  const timers = [];
  let nextTimer = 1;
  globalThis.document = {
    documentElement: { style: { setProperty() {} } },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new El('div'));
      return elements.get(id);
    },
    createElement(tag) { return new El(tag); },
    querySelectorAll() { return { forEach() {} }; },
    addEventListener(type, fn) { listeners[type] = fn; },
    body: new El('body'),
  };
  globalThis.window = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    matchMedia: () => ({ matches: reduceMotion }),
    addEventListener() {},
    AudioContext: audio ? audio.FakeCtx : undefined,
  };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.setTimeout = (fn, ms) => { const id = nextTimer++; timers.push({ id, fn, ms, done: false }); return id; };
  globalThis.clearTimeout = id => { const t = timers.find(x => x.id === id); if (t) t.done = true; };
  const flushTimers = () => {
    let guard = 0;
    while (timers.some(x => !x.done) && guard++ < 80) {
      const entry = timers.find(x => !x.done);
      if (!entry) break;
      entry.done = true;
      entry.fn();
    }
  };
  return { elements, timers, flushTimers, listeners };
}

function makeBoard() {
  const board = new El('div');
  for (let i = 0; i < 16; i++) {
    const el = new El('div');
    el.offsetLeft = (i % 4) * 64;
    el.offsetTop = Math.floor(i / 4) * 64;
    el._rect = {
      left: 100 + (i % 4) * 64, top: 280 + Math.floor(i / 4) * 64,
      right: 164 + (i % 4) * 64, bottom: 344 + Math.floor(i / 4) * 64, width: 64, height: 64,
    };
    board.appendChild(el);
  }
  return board;
}

let tagSeq = 0;
async function loadAnim(tag) {
  return import(new URL(`../src/ui/animations.js?${tag}${++tagSeq}`, import.meta.url).href);
}
async function loadRender(tag) {
  return import(new URL(`../src/ui/render.js?${tag}${++tagSeq}`, import.meta.url).href);
}

test('зарядка цепочки: новая цепочка отменяет звуки прерванной, финальный аккорд один', async () => {
  const dom = setupDom();
  const anim = await loadAnim('snd');
  const board = makeBoard();
  dom.elements.set('board', board);
  const a = [], b = [];
  anim.boostCharge({ col: 2, chain: [6, 10], startIdx: 10, total: 5, onHop: s => a.push(s), onDone: () => a.push('done') });
  assert.ok(dom.timers.some(t => !t.done), 'цепочка A запланировала шаги');
  // смена цепи: новая зарядка сбивает прерванную
  anim.boostCharge({ col: 1, chain: [5], startIdx: 5, total: 2, onHop: s => b.push(s), onDone: () => b.push('done') });
  dom.flushTimers();
  assert.deepEqual(a, [], 'прерванная цепочка не доигрывает запоздалые звуки');
  assert.deepEqual(b, [0, 'done'], 'одна завершённая цепочка — один финальный аккорд');
});

test('зарядка цепочки: сброс боя отменяет запланированные звуки', async () => {
  const dom = setupDom();
  const anim = await loadAnim('snd-reset');
  const board = makeBoard();
  dom.elements.set('board', board);
  const done = [];
  anim.boostCharge({ col: 2, chain: [6, 10], startIdx: 10, total: 5, onHop: () => {}, onDone: () => done.push(1) });
  anim.resetCombatAnimations();
  dom.flushTimers();
  assert.equal(done.length, 0, 'после сброса боя аккорда нет');
});

test('зарядка цепочки: reduced-motion — без анимации, звуков и таймеров', async () => {
  const dom = setupDom({ reduceMotion: true });
  const anim = await loadAnim('snd-reduce');
  const board = makeBoard();
  dom.elements.set('board', board);
  const done = [];
  assert.equal(anim.boostCharge({ col: 1, chain: [5], startIdx: 5, total: 2, onHop: () => {}, onDone: () => done.push(1) }), false);
  dom.flushTimers();
  assert.equal(done.length, 0);
  assert.equal(dom.timers.length, 0, 'таймеры не планируются');
});

test('акцент крита идёт вместе с числом: задержка звука и молчание при выключенном звуке', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array(8)));
  const audio = makeFakeAudio();
  setupDom({ audio });
  const render = await loadRender('snd-crit');
  render.configureRender({ meta: { sound: true }, state: {}, run: {} });
  await render.sfx('hit');
  const hitCalls = audio.calls.filter(c => !c.source.loop);
  assert.ok(hitCalls.length > 0, 'обычный удар звучит сразу');
  assert.ok(Math.min(...hitCalls.map(c => c.at)) === 0, 'обычный удар начинается в момент звука');
  assert.ok(hitCalls.every(c => c.at < 0.05), 'у обычного удара нет задержки акцента');

  audio.calls.length = 0;
  await render.sfx('crit', { delay: 0.1 });
  assert.ok(audio.calls.length > 0, 'крит звучит');
  assert.ok(audio.calls.every(c => c.at >= 0.1 - 1e-9), 'акцент крита сдвинут на момент появления числа');
  assert.ok(audio.calls.some(c => Math.abs(c.at - 0.1) < 1e-9), 'основной акцент на 0.1 с');

  audio.calls.length = 0;
  render.configureRender({ meta: { sound: false }, state: {}, run: {} });
  await render.sfx('crit', { delay: 0.1 });
  await render.sfx('boost-done');
  await render.sfx('boost-charge', { step: 2 });
  assert.equal(audio.calls.length, 0, 'при выключенном звуке ничего не планируется');
});
test('один фоновый цикл, смена записей и остановка всех звуков при скрытии и выключении', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(new Uint8Array(8)));
  const audio = makeFakeAudio();
  const { listeners } = setupDom({ audio });
  const render = await loadRender('snd-loop');
  const meta = { sound: true };
  render.configureRender({ meta });
  render.bindSound();
  assert.equal(audio.calls.length, 0);
  listeners.pointerdown();
  listeners.keydown();
  for (let i = 0; i < 3; i++) await render.sfx('move');
  const loops = () => audio.calls.filter(c => c.source.loop && !c.source.stopped);
  assert.equal(loops().length, 1);
  assert.equal(new Set(audio.calls.filter(c => !c.source.loop).map(c => c.offset)).size, 3);
  await render.sfx('crit', { delay: 0.1 });
  loops()[0].source.context.currentTime += 81;
  document.hidden = true;
  listeners.visibilitychange();
  assert.ok(audio.calls.every(c => c.source.stopped), 'включая отложенный крит');
  const before = audio.calls.length;
  await render.sfx('move');
  assert.equal(audio.calls.length, before);
  document.hidden = false;
  listeners.visibilitychange();
  await render.sfx('hit');
  assert.equal(loops().length, 1);
  assert.equal(loops()[0].offset, 5, 'музыка продолжается с учётом уже сыгранного цикла');
  meta.sound = false;
  render.renderSoundBtn();
  assert.ok(audio.calls.every(c => c.source.stopped));
  assert.equal(fetch.mock.callCount(), 2, 'эффекты и фон загружаются по одному разу');
});
