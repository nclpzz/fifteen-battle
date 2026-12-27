/* Анимации боя на GSAP 3 (vendor/gsap.min.js + EasePack + CustomEase).
   Только визуал: модуль не читает и не меняет игровое состояние.
   События вызывают render.js (обёртки) и state.js в момент игрового события.

   Два пути отрисовки:
   - GSAP-путь (браузер): таймлайны с замахом, хит-стопом, elastic-возвратом,
     вспышками панелей/спрайтов, кольцами-шоквейвами, зум-панчем камеры,
     DOM-флоатерами чисел и тряской экрана — «сочно» и читаемо.
   - CSS-путь (без window.gsap — тестовая заглушка Node): прежние классы
     и keyframes из styles.css, чтобы тесты и симуляции работали без GSAP.

   Частицы по-прежнему canvas-FX из render.js (ограничение количества на стороне FX). */

const SLIDE_MS = 160;        // обычный сдвиг: 140–190 мс
const SWAP_MS = 200;         // обмен двух плиток чуть дольше
const SLIDE_EASING = 'cubic-bezier(0.22, 0.72, 0.28, 1)'; // без перехлёста-пружины
const BOLT_MS = 120;         // полёт снаряда от верхней плитки к врагу
let deps = { fx: null };
export function configureAnimations(next) {
  if (!next) return;
  deps = { ...deps, ...next };
}

export function prefersReducedMotion() {
  try {
    return !!(typeof window !== 'undefined' && window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) {
    return false;
  }
}

/* ===== 1. Подключение GSAP (оффлайн-копия в vendor/, index.html) ===== */
function loadGsap() {
  if (typeof window === 'undefined' || !window) return null;
  try {
    const g = window.gsap;
    if (!g || typeof g.timeline !== 'function') return null;
    const plugins = [];
    if (window.RoughEase) plugins.push(window.RoughEase);
    if (window.SlowMo) plugins.push(window.SlowMo);
    if (window.ExpoScaleEase) plugins.push(window.ExpoScaleEase);
    if (window.CustomEase) plugins.push(window.CustomEase);
    if (plugins.length) { try { g.registerPlugin(...plugins); } catch (e) {} }
    return g;
  } catch (e) {
    return null;
  }
}
const G = loadGsap();
/* Доступен ли «сочный» GSAP-путь (и не включён ли reduced-motion) */
const juicy = () => !!G && !prefersReducedMotion();
const rand = (a, b) => a + Math.random() * (b - a);

/* ===== 2. Утилиты DOM (без падений в тестовой заглушке) ===== */
function byId(id) {
  if (typeof document === 'undefined' || !document || typeof document.getElementById !== 'function') return null;
  return document.getElementById(id);
}
function rectOf(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return null;
  try {
    const r = el.getBoundingClientRect();
    if (r && typeof r.left === 'number' && typeof r.top === 'number') return r;
  } catch (e) {}
  return null;
}
function artOf(panel) {
  if (!panel || typeof panel.querySelector !== 'function') return null;
  try { return panel.querySelector('.fighter-art'); } catch (e) { return null; }
}
function anchorPoint(el) {
  const r = rectOf(el);
  if (!r) return null;
  return { x: r.left + r.width / 2, y: r.top + r.height * 0.55 };
}
function spawnIn(layer, el) {
  if (layer && typeof layer.appendChild === 'function') layer.appendChild(el);
}

/* Таймеры классов: перезапуск CSS-анимации без накопления таймеров (фолбэк-путь) */
const timers = new Map();
function clearTimerFor(el, cls) {
  const m = timers.get(el);
  if (m && m.has(cls)) {
    clearTimeout(m.get(cls));
    m.delete(cls);
    if (!m.size) timers.delete(el);
  }
}
function scheduleRemove(el, cls, ms) {
  const m = timers.get(el) || new Map();
  timers.set(el, m);
  const id = setTimeout(() => {
    if (el && el.classList) el.classList.remove(cls);
    const cur = timers.get(el);
    if (cur) { cur.delete(cls); if (!cur.size) timers.delete(el); }
  }, ms);
  m.set(cls, id);
}
function restartClass(el, cls, ms) {
  if (!el || !el.classList || !cls) return;
  clearTimerFor(el, cls);
  el.classList.remove(cls);
  void el.offsetWidth; // перезапуск CSS-анимации
  el.classList.add(cls);
  if (ms > 0) scheduleRemove(el, cls, ms);
}
function removeClass(el, cls) {
  if (!el || !el.classList || !cls) return;
  clearTimerFor(el, cls);
  el.classList.remove(cls);
}

/* ===== 3. Стихии: цвета снаряда и частиц ===== */
const ELEMENT_PALETTE = {
  fire:   { colors: ['#ff8a3a', '#ffb347', '#ffe08a'], core: '#fff0b8', size: 5 },
  ice:    { colors: ['#8fe9f5', '#d6fbff', '#5a86c9'], core: '#eaffff', size: 4 },
  poison: { colors: ['#c9ff4f', '#86b52a', '#d4ff7a'], core: '#f2ffc0', size: 4 },
  blood:  { colors: ['#ff7a8a', '#d63c4e', '#ffd0d8'], core: '#ffe8ee', size: 4 },
  steel:  { colors: ['#e8eef7', '#9aa2ad', '#ffd166'], core: '#ffffff', size: 4 },
  arrow:  { colors: ['#e8eef7', '#b8c0c9', '#ffd166'], core: '#ffffff', size: 3 },
  hammer: { colors: ['#cdd5df', '#9aa2ad', '#ffb347'], core: '#ffffff', size: 5 },
  bomb:   { colors: ['#ff8a3a', '#ffd166', '#7a4f2b'], core: '#fff0b8', size: 5 },
  thorns: { colors: ['#9cff8a', '#5fae4a', '#d7ffcc'], core: '#efffec', size: 4 },
  reflect:{ colors: ['#b9b0ff', '#8fe9f5', '#e3ddff'], core: '#ffffff', size: 4 },
  heal:   { colors: ['#7dffb8', '#b9ffd9', '#2fbf6b'], core: '#eafff3', size: 4 },
  block:  { colors: ['#9fc8ff', '#d6e9ff', '#5a86c9'], core: '#f0f8ff', size: 4 },
  gold:   { colors: ['#ffd166', '#ffb030', '#fff0b8'], core: '#fff6d8', size: 4 },
  miss:   { colors: ['#cfc8b8', '#8a8478'], core: '#ece6d8', size: 3 },
  stun:   { colors: ['#ece6d8', '#8fe9f5', '#b9b6a4'], core: '#ffffff', size: 3 },
};

export function tileElement(tile) {
  if (!tile) return 'steel';
  if (tile.id === 'fire' || tile.id === 'meteor') return 'fire';
  if (tile.id === 'ice' || tile.type === 'debuff') return 'ice';
  if (tile.id === 'poison' || tile.id === 'plague' || tile.id === 'sting') return 'poison';
  if (tile.type === 'vampire') return 'blood';
  if (tile.id === 'xbow') return 'arrow';
  if (tile.id === 'hammer') return 'hammer';
  if (tile.id === 'bomb') return 'bomb';
  if (tile.type === 'thorns') return 'thorns';
  if (tile.type === 'reflect') return 'reflect';
  if (tile.type === 'heal' || tile.type === 'cleanse') return 'heal';
  if (tile.type === 'block') return 'block';
  if (tile.type === 'gold' || tile.type === 'trade') return 'gold';
  if (tile.type === 'stun') return 'stun';
  return 'steel';
}
function paletteFor(opts = {}) {
  if (opts.element && ELEMENT_PALETTE[opts.element]) return ELEMENT_PALETTE[opts.element];
  if (opts.tile) return ELEMENT_PALETTE[tileElement(opts.tile)];
  return ELEMENT_PALETTE.steel;
}

/* ===== 4. GSAP-примитивы: вспышки, кольца, камера ===== */

/* Цветная вспышка на весь экран (крит, скилл, смерть врага) */
function screenFlash(color, peak, dur) {
  const f = byId('fxFlash');
  if (!f || !G) return;
  try {
    G.killTweensOf(f);
    f.style.background = color;
    G.timeline()
      .fromTo(f, { opacity: 0 }, { opacity: peak, duration: 0.05, ease: 'power1.out' })
      .to(f, { opacity: 0, duration: dur, ease: 'power2.out' });
  } catch (e) {}
}

/* Вспышка панели бойца: цвет фона + ореол, к завершению — clearProps (возврат к CSS) */
function panelFlash(el, bg, glow) {
  if (!el || !G) return;
  try {
    G.killTweensOf(el, 'backgroundColor,boxShadow');
    G.fromTo(el,
      { backgroundColor: bg, boxShadow: glow },
      { backgroundColor: 'rgba(0,0,0,0)', boxShadow: '0 6px 0 rgba(0,0,0,0.42), 0 10px 24px rgba(0,0,0,0.45)',
        duration: 0.42, ease: 'power2.out', clearProps: 'backgroundColor,boxShadow' });
  } catch (e) {}
}

/* Белая пересветка спрайта: filter brightness/saturate — «impact frame» удара */
function artFlash(art, strength) {
  if (!art || !G) return;
  try {
    G.killTweensOf(art, 'filter');
    G.fromTo(art, { filter: `brightness(${strength}) saturate(1.9)` },
      { filter: 'brightness(1) saturate(1)', duration: 0.32, ease: 'power2.out', clearProps: 'filter' });
  } catch (e) {}
}

/* Расходящееся кольцо-шоквейв (DOM, поверх всего) */
function ring(x, y, colorCls, big) {
  const layer = byId('flLayer');
  if (!layer || !G || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
  try {
    const el = document.createElement('div');
    el.className = 'fx-ring' + (colorCls ? ' ' + colorCls : '');
    el.style.left = Math.round(x) + 'px';
    el.style.top = Math.round(y) + 'px';
    spawnIn(layer, el);
    G.fromTo(el, { scale: 0.22, opacity: 0.95 },
      { scale: big ? 3.4 : 2.2, opacity: 0, duration: 0.5, ease: 'power2.out',
        onComplete: () => { if (el && typeof el.remove === 'function') el.remove(); } });
  } catch (e) {}
}

/* Камера: тряска экрана + зум-панч на критах (одна трансформация #app, без конфликтов) */
function impactCamera(power, zoomScale) {
  if (!G) return false;
  const app = byId('app');
  if (!app) return false;
  try {
    G.killTweensOf(app, 'x,y,scale');
    const amp = power >= 2 ? 11 : 5.5;
    const steps = power >= 2 ? 9 : 6;
    // Прерывание сильного удара обычным не должно оставлять увеличенную сцену.
    if (!zoomScale) G.set(app, { scale: 1 });
    const tl = G.timeline();
    if (zoomScale) {
      tl.fromTo(app, { scale: zoomScale },
        { scale: 1, duration: 0.42, ease: 'power2.out', transformOrigin: '50% 46%' }, 0);
    }
    for (let i = 0; i < steps; i++) {
      tl.to(app, { x: rand(-amp, amp), y: rand(-amp * 0.55, amp * 0.55), duration: 0.04, ease: 'none' }, i * 0.04);
    }
    tl.to(app, { x: 0, y: 0, duration: 0.12, ease: 'power1.out' }, steps * 0.04);
    return true;
  } catch (e) {
    return false;
  }
}
export function screenShake(power) {
  if (!juicy()) return false;
  return impactCamera(power, 0);
}

/* Тряска поля (доски) при сильном ударе */
export function boardShake(power) {
  if (!juicy()) return false;
  const b = byId('board');
  if (!b || !b.children) return false;
  try {
    G.killTweensOf(b, 'x,y');
    const amp = power >= 2 ? 7 : 4;
    const tl = G.timeline();
    for (let i = 0; i < 6; i++) {
      tl.to(b, { x: rand(-amp, amp), y: rand(-amp * 0.6, amp * 0.6), duration: 0.038, ease: 'none' }, i * 0.038);
    }
    tl.to(b, { x: 0, y: 0, duration: 0.1, ease: 'power1.out' }, 6 * 0.038);
    return true;
  } catch (e) {
    return false;
  }
}

/* Отскок спрайта с хит-стопом: замах-пик-замирание-elastic-возврат */
function knockback(art, dx, crit, squash) {
  if (!art || !G) return;
  try {
    G.killTweensOf(art, 'x,y,scale,rotation');
    const tl = G.timeline();
    tl.to(art, {
      x: dx, scaleX: squash ? 0.86 : 0.9, scaleY: squash ? 1.08 : 1.05,
      rotation: dx > 0 ? (crit ? -5 : -2) : (crit ? 5 : 2),
      duration: 0.09, ease: 'power3.out',
    }, 0)
      .to(art, { x: dx * 0.92, duration: crit ? 0.1 : 0.05, ease: 'none' }, 0.09) // хит-стоп на пике
      .to(art, {
        x: 0, scaleX: 1, scaleY: 1, rotation: 0,
        duration: crit ? 0.62 : 0.45, ease: 'elastic.out(1, 0.5)',
      }, crit ? 0.19 : 0.14);
  } catch (e) {}
}

/* ===== 5. Движение плиток ===== */
let boardTimer = null;
export function slideTiles(board, slide) {
  if (!board || !slide || prefersReducedMotion()) return false;
  if (G) return gsapSlideTiles(board, slide);
  return cssSlideTiles(board, slide);
}

/* GSAP-путь: power3.out на сдвиг, лёгкий back.out на обмен (плитки «доезжают» с щелчком) */
function gsapSlideTiles(board, slide) {
  const moves = Array.isArray(slide) ? slide : [slide];
  if (!moves.length) return false;
  const kids = board.children;
  const c0 = kids && kids[0], c1 = kids && kids[1], c4 = kids && kids[4];
  if (!c0 || !c1 || !c4) return false;
  const stepX = c1.offsetLeft - c0.offsetLeft;
  const stepY = c4.offsetTop - c0.offsetTop;
  const isSwap = moves.length > 1;
  const duration = (isSwap ? SWAP_MS : SLIDE_MS) / 1000;

  const items = [];
  moves.forEach(m => {
    if (!m || m.from === m.to) return;
    const el = kids[m.to];
    if (!el || !el.style) return;
    const dx = ((m.from % 4) - (m.to % 4)) * stepX;
    const dy = (Math.floor(m.from / 4) - Math.floor(m.to / 4)) * stepY;
    if (!dx && !dy) return;
    items.push({ el, dx, dy });
  });
  if (!items.length) return false;

  if (board.classList) board.classList.add('is-animating');
  const fx = deps.fx;
  items.forEach(({ el, dx, dy }) => {
    if (el.classList) el.classList.add('tile-sliding');
    el.style.zIndex = isSwap ? '5' : '4';
    try {
      G.killTweensOf(el, 'x,y');
      G.fromTo(el, { x: dx, y: dy },
        { x: 0, y: 0, duration, ease: isSwap ? 'back.out(1.6)' : 'power3.out',
          clearProps: 'transform',
          onComplete: () => {
            el.style.zIndex = '';
            if (el.classList) el.classList.remove('tile-sliding');
          } });
    } catch (e) {
      el.style.transform = '';
      el.style.zIndex = '';
      if (el.classList) el.classList.remove('tile-sliding');
    }
    if (fx && typeof fx.dustRect === 'function') {
      const r = rectOf(el);
      if (r) {
        fx.dustRect(r, 5);
        fx.dustRect({ left: r.left - dx, top: r.top - dy, width: r.width, height: r.height }, 3);
      }
    }
  });
  if (boardTimer !== null) clearTimeout(boardTimer);
  boardTimer = setTimeout(() => {
    if (board.classList) board.classList.remove('is-animating');
    boardTimer = null;
  }, duration * 1000 + 60);
  return true;
}

/* CSS-путь (без GSAP) — прежнее поведение, тесты в Node проходят по нему */
function cssSlideTiles(board, slide) {
  const moves = Array.isArray(slide) ? slide : [slide];
  if (!moves.length) return false;
  const kids = board.children;
  const c0 = kids && kids[0], c1 = kids && kids[1], c4 = kids && kids[4];
  if (!c0 || !c1 || !c4) return false;
  const stepX = c1.offsetLeft - c0.offsetLeft;
  const stepY = c4.offsetTop - c0.offsetTop;
  const isSwap = moves.length > 1;
  const duration = isSwap ? SWAP_MS : SLIDE_MS;

  const items = [];
  moves.forEach(m => {
    if (!m || m.from === m.to) return;
    const el = kids[m.to];
    if (!el || !el.style) return;
    const dx = ((m.from % 4) - (m.to % 4)) * stepX;
    const dy = (Math.floor(m.from / 4) - Math.floor(m.to / 4)) * stepY;
    if (!dx && !dy) return;
    if (el.classList) el.classList.add('tile-sliding');
    el.style.transition = 'none';
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    el.style.zIndex = isSwap ? '5' : '4';
    el.style.willChange = 'transform';
    items.push({ el, dx, dy });
  });
  if (!items.length) return false;

  if (board.classList) board.classList.add('is-animating');
  void board.offsetWidth; // один reflow на все плитки — старт синхронный

  const start = () => {
    items.forEach(({ el }) => {
      el.style.transition = `transform ${duration}ms ${SLIDE_EASING}`;
      el.style.transform = 'translate(0, 0)';
    });
    const fx = deps.fx;
    if (fx && typeof fx.dustRect === 'function') {
      items.forEach(({ el, dx, dy }) => {
        const r = rectOf(el);
        if (!r) return;
        fx.dustRect(r, 5); // пыль в точке прибытия
        fx.dustRect({ left: r.left - dx, top: r.top - dy, width: r.width, height: r.height }, 3); // и откуда ушла
      });
    }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(start);
  else start();

  const cleanupMs = duration + 40;
  items.forEach(({ el }) => {
    clearTimerFor(el, '__slide');
    const m = timers.get(el) || new Map();
    timers.set(el, m);
    const id = setTimeout(() => {
      el.style.transition = '';
      el.style.transform = '';
      el.style.zIndex = '';
      el.style.willChange = '';
      if (el.classList) el.classList.remove('tile-sliding');
      const cur = timers.get(el);
      if (cur) { cur.delete('__slide'); if (!cur.size) timers.delete(el); }
    }, cleanupMs);
    m.set('__slide', id);
  });
  if (boardTimer !== null) clearTimeout(boardTimer);
  boardTimer = setTimeout(() => {
    if (board.classList) board.classList.remove('is-animating');
    boardTimer = null;
  }, cleanupMs + 20);
  return true;
}

/* ===== 6. Атака игрока ===== */
export function heroStrike(opts = {}) {
  if (prefersReducedMotion()) return;
  const hero = byId('playerPanel');
  const enemy = byId('enemyPanel');
  const heroArt = artOf(hero);

  /* Выпад героя: замах назад → рывок к врагу со сплющиванием → хит-стоп → elastic-возврат */
  if (G && heroArt) {
    try {
      G.killTweensOf(heroArt, 'x,y,scale,rotation');
      G.timeline()
        .to(heroArt, { x: -10, scaleX: 0.93, scaleY: 1.06, duration: 0.1, ease: 'power2.in' })
        .to(heroArt, { x: 30, scaleX: 1.12, scaleY: 0.9, duration: 0.11, ease: 'power3.in' })
        .to(heroArt, { x: 26, duration: 0.06, ease: 'none' }) // хит-стоп у цели
        .to(heroArt, { x: 0, scaleX: 1, scaleY: 1, duration: 0.52, ease: 'elastic.out(1, 0.4)' });
    } catch (e) {}
  } else if (heroArt) {
    restartClass(heroArt, 'anim-lunge-hero', 280);
  }

  const board = byId('board');
  const srcEl = board && board.children && typeof opts.col === 'number' ? board.children[opts.col] : hero;
  const from = rectOf(srcEl) || rectOf(hero);
  const to = rectOf(artOf(enemy) || enemy);
  if (!from || !to) return;
  const palette = paletteFor(opts);
  const x0 = from.left + from.width / 2, y0 = from.top + from.height / 2;
  const x1 = to.left + to.width / 2, y1 = to.top + to.height * 0.55;
  const fx = deps.fx;
  if (fx && typeof fx.bolt === 'function') {
    fx.bolt(x0, y0, x1, y1, {
      duration: BOLT_MS, color: palette.colors[0], color2: palette.core, size: palette.size,
      impact: () => {
        if (fx && typeof fx.burst === 'function') fx.burst(x1, y1, palette.colors, 6, 130);
      },
    });
  } else if (fx && typeof fx.burst === 'function') {
    fx.burst(x1, y1, palette.colors, 6, 130);
  }
}

/* ===== 7. Реакции врага ===== */
export function enemyLunge() {
  if (prefersReducedMotion()) return;
  const enemy = byId('enemyPanel');
  const art = artOf(enemy);
  if (G && art) {
    try {
      G.killTweensOf(art, 'x,y,scale,rotation');
      G.timeline()
        .to(art, { x: 8, scaleY: 0.93, duration: 0.12, ease: 'power2.in' })           // приседание-замах
        .to(art, { x: -46, scaleX: 1.13, scaleY: 0.94, rotation: -3, duration: 0.16, ease: 'power3.in' }) // рывок к герою
        .to(art, { x: -42, duration: 0.09, ease: 'none' })                              // хит-стоп
        .to(art, { x: 0, scaleX: 1, scaleY: 1, rotation: 0, duration: 0.55, ease: 'elastic.out(1, 0.45)' });
    } catch (e) {}
  } else if (art) {
    restartClass(art, 'anim-lunge-enemy', 380);
  }
}

export function enemyHit(opts = {}) {
  const enemy = byId('enemyPanel');
  if (!enemy) return;
  const reduce = prefersReducedMotion();
  const crit = !!opts.crit;
  const reflect = opts.element === 'reflect';

  if (G && !reduce) {
    const art = artOf(enemy);
    const point = anchorPoint(art || enemy);
    /* Вспышка панели: крит — золотая, отражение — сиреневая, обычный удар — красная */
    panelFlash(enemy,
      reflect ? '#231a3d' : (crit ? '#5a3a12' : '#4a1a1e'),
      reflect ? '0 0 0 3px rgba(190,170,255,0.95), 0 0 34px rgba(150,220,255,0.85)'
        : crit ? '0 0 0 4px rgba(255,224,102,1), 0 0 42px rgba(255,190,60,0.95)'
          : '0 0 0 3px rgba(255,80,80,0.9), 0 0 30px rgba(255,60,60,0.8)');
    if (art) {
      knockback(art, crit ? 40 : 20, crit && !reflect, true);
      artFlash(art, crit ? 3 : 1.9); // «impact frame»: спрайт пересвечивается белым
    }
    const fx = deps.fx;
    if (point && fx && typeof fx.burst === 'function') {
      const palette = paletteFor(opts);
      fx.burst(point.x, point.y, palette.colors, crit ? 16 : 7, crit ? 210 : 140);
    }
    if (point) {
      if (crit && !reflect) {
        ring(point.x, point.y, crit ? '' : 'ring-red', true); // золотое кольцо крита
        impactCamera(2, 1.035);                                // зум-панч + жёсткая тряска
        screenFlash('#fff3c4', 0.2, 0.3);
      } else if (!reflect) {
        ring(point.x, point.y, 'ring-red', false);
      }
    }
    return;
  }

  /* CSS-фолбэк (тесты/нет GSAP) */
  const flashCls = reflect ? 'anim-reflect-hit' : (crit ? 'anim-crit-hit' : 'anim-hit');
  restartClass(enemy, flashCls, reflect ? 500 : (crit ? 620 : 520));
  const art = artOf(enemy);
  if (!reduce && art) {
    const knockCls = crit && !reflect ? 'anim-knockback-crit' : 'anim-knockback';
    restartClass(art, knockCls, crit ? 560 : 440);
  }
  const fx = deps.fx;
  const point = anchorPoint(art || enemy);
  if (!reduce && fx && typeof fx.burst === 'function' && point) {
    const palette = paletteFor(opts);
    fx.burst(point.x, point.y, palette.colors, crit ? 16 : 7, crit ? 210 : 140);
  }
}

export function enemyBlock(opts = {}) {
  const enemy = byId('enemyPanel');
  if (!enemy) return;
  const reduce = prefersReducedMotion();
  const point = anchorPoint(artOf(enemy) || enemy);

  if (G && !reduce) {
    /* Полное поглощение — купол: синяя вспышка, кольцо, герой-арт не дёргается */
    if (!opts.partial) {
      panelFlash(enemy, '#12243f', '0 0 0 3px rgba(120,190,255,0.95), 0 0 32px rgba(80,150,255,0.85)');
      if (point) ring(point.x, point.y, 'ring-blue', false);
    }
    const fx = deps.fx;
    if (point && fx && typeof fx.burst === 'function') {
      fx.burst(point.x, point.y, ELEMENT_PALETTE.block.colors, opts.partial ? 5 : 10, 120);
    }
    return;
  }
  // При частичном поглощении (щит + урон по HP) синюю вспышку панели не ставим,
  // чтобы не конфликтовать с красной вспышкой попадания — остаются синие искры.
  if (!opts.partial) restartClass(enemy, 'anim-block', 520);
  const fx = deps.fx;
  if (!reduce && fx && typeof fx.burst === 'function' && point) {
    fx.burst(point.x, point.y, ELEMENT_PALETTE.block.colors, opts.partial ? 5 : 10, 120);
  }
}

export function enemyDodge() {
  const enemy = byId('enemyPanel');
  if (!enemy) return;
  const reduce = prefersReducedMotion();
  const art = artOf(enemy);
  const point = anchorPoint(art || enemy);

  if (G && !reduce && art) {
    try {
      G.killTweensOf(art, 'x,y,scale,rotation,opacity');
      G.timeline()
        .to(art, { y: -14, scale: 0.9, opacity: 0.3, duration: 0.14, ease: 'power2.out' })
        .to(art, { y: 3, scale: 1.02, opacity: 0.85, duration: 0.16, ease: 'power1.in' })
        .to(art, { y: 0, scale: 1, opacity: 1, duration: 0.4, ease: 'elastic.out(1, 0.5)' });
    } catch (e) {}
    const fx = deps.fx;
    if (point && fx && typeof fx.burst === 'function') {
      fx.burst(point.x, point.y, ELEMENT_PALETTE.miss.colors, 4, 60);
    }
    return;
  }
  if (!reduce && art) restartClass(art, 'anim-dodge', 340);
  const fx = deps.fx;
  if (!reduce && fx && typeof fx.burst === 'function' && point) {
    fx.burst(point.x, point.y, ELEMENT_PALETTE.miss.colors, 4, 60);
  }
}


export function enemyStunned() {
  const enemy = byId('enemyPanel');
  if (!enemy) return;
  const reduce = prefersReducedMotion();
  const art = artOf(enemy);
  const point = anchorPoint(art || enemy);

  if (G && !reduce) {
    restartClass(enemy, 'anim-stun', 540);
    if (art) {
      try {
        G.killTweensOf(art, 'x,y,rotation');
        G.timeline()
          .to(art, { rotation: -6, x: -3, duration: 0.09, ease: 'power1.inOut' })
          .to(art, { rotation: 6, x: 3, duration: 0.13, ease: 'sine.inOut' })
          .to(art, { rotation: -4, x: -2, duration: 0.12, ease: 'sine.inOut' })
          .to(art, { rotation: 3, x: 2, duration: 0.11, ease: 'sine.inOut' })
          .to(art, { rotation: 0, x: 0, duration: 0.14, ease: 'power1.out' });
      } catch (e) {}
    }
    const fx = deps.fx;
    if (point && fx && typeof fx.burst === 'function') {
      fx.burst(point.x, point.y, ELEMENT_PALETTE.stun.colors, 5, 55);
    }
    return;
  }
  restartClass(enemy, 'anim-stun', 540);
  if (!reduce && art) restartClass(art, 'anim-stunned', 560);
  const fx = deps.fx;
  if (!reduce && fx && typeof fx.burst === 'function' && point) {
    fx.burst(point.x, point.y, ELEMENT_PALETTE.stun.colors, 5, 55);
  }
}

/* Враг промахнулся / удар ослаблен до нуля: бледный «свист» у героя,
   без красной вспышки урона и без синей вспышки блока. */
export function enemyMiss() {
  const player = byId('playerPanel');
  if (!player) return;
  const reduce = prefersReducedMotion();
  const art = artOf(player);
  const point = anchorPoint(art || player);

  if (G && !reduce) {
    panelFlash(player, 'rgba(60,58,54,0.6)', '0 0 0 2px rgba(230,225,210,0.55), 0 0 20px rgba(200,195,180,0.35)');
    if (art) {
      try {
        G.killTweensOf(art, 'rotation,x');
        G.timeline()
          .to(art, { rotation: 5, x: 4, duration: 0.1, ease: 'power2.out' })
          .to(art, { rotation: 0, x: 0, duration: 0.34, ease: 'elastic.out(1, 0.6)' });
      } catch (e) {}
    }
    const fx = deps.fx;
    if (point && fx && typeof fx.burst === 'function') {
      fx.burst(point.x, point.y, ELEMENT_PALETTE.miss.colors, 4, 70);
    }
    return;
  }
  restartClass(player, 'anim-miss', 380);
  const fx = deps.fx;
  if (!reduce && fx && typeof fx.burst === 'function' && point) {
    fx.burst(point.x, point.y, ELEMENT_PALETTE.miss.colors, 4, 70);
  }
}

/* ===== 8. Реакции героя ===== */
export function playerHit(opts = {}) {
  const player = byId('playerPanel');
  if (!player) return;
  const reduce = prefersReducedMotion();
  const crit = !!opts.crit;
  const art = artOf(player);
  const point = anchorPoint(art || player);

  if (G && !reduce) {
    panelFlash(player, crit ? '#5a2418' : '#4a1a1e',
      crit ? '0 0 0 4px rgba(255,90,70,0.95), 0 0 38px rgba(255,120,60,0.85)'
        : '0 0 0 3px rgba(255,80,80,0.9), 0 0 28px rgba(255,60,60,0.8)');
    if (art) {
      knockback(art, crit ? -34 : -16, crit, true);
      artFlash(art, crit ? 2.6 : 1.7);
    }
    const fx = deps.fx;
    if (point && fx && typeof fx.burst === 'function') {
      if ((opts.blocked || 0) > 0) fx.burst(point.x, point.y, ELEMENT_PALETTE.block.colors, 5, 90);
      fx.burst(point.x, point.y, ['#ff7a6a', '#ffb0a0'], 4, 110);
    }
    if (point && crit) {
      ring(point.x, point.y, 'ring-red', true);
      impactCamera(2, 1.03);
      screenFlash('#ffd9c4', 0.16, 0.26);
    }
    return;
  }

  restartClass(player, crit ? 'anim-crit-hit' : 'anim-hit', crit ? 560 : 460);
  if (!reduce && art) restartClass(art, 'anim-knockback-left', crit ? 440 : 360);
  const fx = deps.fx;
  if (!reduce && fx && typeof fx.burst === 'function' && point) {
    if ((opts.blocked || 0) > 0) fx.burst(point.x, point.y, ELEMENT_PALETTE.block.colors, 5, 90);
    fx.burst(point.x, point.y, ['#ff7a6a', '#ffb0a0'], 4, 110);
  }
}

/* Удар полностью поглощён блоком: только синяя защитная вспышка, без урона/отскока */
export function playerBlock(opts = {}) {
  const player = byId('playerPanel');
  if (!player) return;
  const reduce = prefersReducedMotion();
  const art = artOf(player);
  const point = anchorPoint(art || player);

  if (G && !reduce) {
    panelFlash(player, '#12243f', '0 0 0 3px rgba(120,190,255,0.95), 0 0 30px rgba(80,150,255,0.85)');
    if (point) ring(point.x, point.y, 'ring-blue', false);
    if (art) {
      try {
        G.killTweensOf(art, 'x,y,scale');
        G.timeline()
          .to(art, { scaleX: 0.94, scaleY: 1.04, duration: 0.09, ease: 'power2.out' })
          .to(art, { scaleX: 1, scaleY: 1, duration: 0.34, ease: 'elastic.out(1, 0.55)' });
      } catch (e) {}
    }
    const fx = deps.fx;
    if (point && fx && typeof fx.burst === 'function') {
      fx.burst(point.x, point.y, ELEMENT_PALETTE.block.colors, 9, 110);
    }
    return;
  }
  restartClass(player, 'anim-block', 460);
  if (!reduce && art) restartClass(art, 'anim-guard', 320);
  const fx = deps.fx;
  if (!reduce && fx && typeof fx.burst === 'function' && point) {
    fx.burst(point.x, point.y, ELEMENT_PALETTE.block.colors, 9, 110);
  }
}

/* Отражение: щит героя вспыхивает и отправляет удар обратно врагу */
export function reflectStrike() {
  const player = byId('playerPanel');
  const enemy = byId('enemyPanel');
  if (!player) return;
  const reduce = prefersReducedMotion();
  const playerArt = artOf(player);
  const point = anchorPoint(playerArt || player);

  if (G && !reduce) {
    panelFlash(player, '#231a3d', '0 0 0 3px rgba(190,170,255,0.95), 0 0 36px rgba(140,220,255,0.9)');
    if (point) ring(point.x, point.y, '', false);
    if (playerArt) {
      try {
        G.killTweensOf(playerArt, 'x,y,scale');
        G.timeline()
          .to(playerArt, { scaleX: 0.93, scaleY: 1.05, duration: 0.08, ease: 'power2.out' })
          .to(playerArt, { scaleX: 1, scaleY: 1, duration: 0.32, ease: 'elastic.out(1, 0.55)' });
      } catch (e) {}
    }
    screenFlash('#dcd4ff', 0.1, 0.24);
  } else {
    restartClass(player, 'anim-reflect', 480);
    if (!reduce && playerArt) restartClass(playerArt, 'anim-guard', 320);
  }

  const fx = deps.fx;
  const from = rectOf(playerArt || player);
  const to = rectOf(artOf(enemy) || enemy);
  if (!from || !to) return;
  const x0 = from.left + from.width / 2, y0 = from.top + from.height * 0.55;
  const x1 = to.left + to.width / 2, y1 = to.top + to.height * 0.55;
  if (reduce) return;
  if (fx && typeof fx.bolt === 'function') {
    fx.bolt(x0, y0, x1, y1, {
      duration: BOLT_MS, color: ELEMENT_PALETTE.reflect.colors[0],
      color2: ELEMENT_PALETTE.reflect.core, size: ELEMENT_PALETTE.reflect.size,
      impact: () => {
        if (fx && typeof fx.burst === 'function') fx.burst(x1, y1, ELEMENT_PALETTE.reflect.colors, 8, 130);
        if (G) {
          const p = { x: x1, y: y1 };
          ring(p.x, p.y, '', false);
        }
      },
    });
  } else if (fx && typeof fx.burst === 'function') {
    fx.burst(x1, y1, ELEMENT_PALETTE.reflect.colors, 8, 130);
  }
}

export function playerBuff(kind) {
  const player = byId('playerPanel');
  if (!player) return;
  const reduce = prefersReducedMotion();
  const art = artOf(player);
  const point = anchorPoint(art || player);

  const PALETTE_BY_KIND = {
    block: ELEMENT_PALETTE.block, gold: ELEMENT_PALETTE.gold,
    reflect: ELEMENT_PALETTE.reflect, heal: ELEMENT_PALETTE.heal,
  };
  const palette = PALETTE_BY_KIND[kind] || ELEMENT_PALETTE.heal;
  const FLASH_BY_KIND = {
    block: ['#12243f', '0 0 0 3px rgba(120,190,255,0.95), 0 0 28px rgba(80,150,255,0.85)'],
    gold: ['#3d2f12', '0 0 0 3px rgba(255,220,120,0.9), 0 0 28px rgba(255,190,70,0.75)'],
    reflect: ['#231a3d', '0 0 0 3px rgba(190,170,255,0.95), 0 0 30px rgba(140,220,255,0.85)'],
    heal: ['#12351f', '0 0 0 3px rgba(120,255,180,0.85), 0 0 28px rgba(70,230,140,0.7)'],
  };
  const RING_BY_KIND = { block: 'ring-blue', gold: '', reflect: '', heal: 'ring-green' };

  if (G && !reduce) {
    const flash = FLASH_BY_KIND[kind] || FLASH_BY_KIND.heal;
    panelFlash(player, flash[0], flash[1]);
    if (point) {
      ring(point.x, point.y, RING_BY_KIND[kind] || 'ring-green', kind === 'gold');
      const fx = deps.fx;
      if (fx && typeof fx.burst === 'function') {
        fx.burst(point.x, point.y, palette.colors, 6, 70);
      }
    }
    if (art) {
      try {
        G.killTweensOf(art, 'x,y,scale');
        G.timeline()
          .to(art, { scaleY: 1.06, scaleX: 0.96, duration: 0.09, ease: 'power2.out' })
          .to(art, { scaleY: 1, scaleX: 1, duration: 0.42, ease: 'elastic.out(1, 0.5)' });
      } catch (e) {}
    }
    if (kind === 'heal' || kind === 'gold') screenFlash(kind === 'heal' ? '#b9ffd9' : '#ffe9a8', 0.08, 0.22);
    return;
  }

  const cls = kind === 'block' ? 'anim-block'
    : kind === 'gold' ? 'anim-gold'
      : kind === 'reflect' ? 'anim-reflect'
        : 'anim-heal';
  restartClass(player, cls, 480);
  if (prefersReducedMotion()) return;
  const fx = deps.fx;
  if (fx && typeof fx.burst === 'function' && point) {
    fx.burst(point.x, point.y, palette.colors, 6, 70);
  }
}

/* ===== 9. HP-полоска: полоса «потерянного» здоровья отстаёт и тает ===== */
export function animateHpLoss(fillEl, prevPct, nextPct, side) {
  if (!fillEl || prefersReducedMotion()) return false;
  const bar = typeof fillEl.closest === 'function' ? fillEl.closest('.hp-bar') : (fillEl.parentElement || null);
  if (!bar || !bar.classList) return false;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
  if (typeof bar.insertBefore !== 'function') return false;
  const old = typeof bar.querySelectorAll === 'function' ? bar.querySelectorAll('.hp-ghost') : null;
  if (old && typeof old.forEach === 'function') {
    old.forEach(g => { if (g && typeof g.remove === 'function') g.remove(); });
  }
  const ghost = document.createElement('span');
  ghost.className = 'hp-ghost' + (side === 'player' ? ' player' : '');
  ghost.style.width = Math.max(0, prevPct) + '%';
  try { bar.insertBefore(ghost, fillEl); } catch (e) { return false; }
  restartClass(bar, 'hp-loss', 360);

  /* GSAP: призрак догоняет основную полосу с задержкой и тает — читаемая потеря HP */
  if (G) {
    try {
      G.killTweensOf(ghost, 'width,opacity');
      G.timeline()
        .fromTo(ghost, { width: Math.max(0, prevPct) + '%', opacity: 1 },
          { width: Math.max(0, nextPct) + '%', opacity: 0.3, duration: 0.62, ease: 'power2.out' }, 0.14)
        .to(ghost, { opacity: 0, duration: 0.22, ease: 'power1.in' }, 0.72);
      G.delayedCall(0.98, () => { if (ghost && typeof ghost.remove === 'function') ghost.remove(); });
    } catch (e) {
      setTimeout(() => { if (ghost && typeof ghost.remove === 'function') ghost.remove(); }, 760);
    }
    return true;
  }

  const run = () => {
    ghost.style.transition = 'width 460ms cubic-bezier(0.2, 0.75, 0.3, 1) 130ms';
    ghost.style.width = Math.max(0, nextPct) + '%';
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  else run();
  setTimeout(() => { if (ghost && typeof ghost.remove === 'function') ghost.remove(); }, 760);
  return true;
}

/* ===== 10. Всплывающие числа урона: DOM-флоатер на GSAP (чётче канваса) ===== */
/* Цвета вспышек у чисел — зеркало FLOAT_STYLE из render.js */
const FL_BURST = {
  'fl-dmg': ['#ff7a6a', '#ffb0a0', '#ffd166'],
  'fl-crit': ['#ffe066', '#ffb030', '#fff0b8', '#ff7a3a'],
  'fl-heal': ['#6bffb0', '#b9ffd9', '#2fbf6b'],
  'fl-miss': [],
  'fl-poison': ['#c9ff4f', '#86b52a'],
  'fl-gold': ['#ffd166', '#ffb030', '#fff0b8'],
  'fl-block': ['#9fc8ff', '#d6e9ff', '#5a86c9'],
  'fl-ice': ['#8fe9f5', '#d6fbff'],
  'fl-stun': ['#ffe08a', '#fff2bd', '#e0a83a'],
  'fl-reflect': ['#c9b3ff', '#e8dcff'],
  'fl-debuff': ['#b06aff', '#d9b6ff'],
  'fl-forge': ['#ffd166', '#ffb030', '#fff0b8'],
};

export function floatNumber(panelId, label, cls) {
  if (!G || prefersReducedMotion()) return false;
  const layer = byId('flLayer');
  const panel = byId(panelId);
  if (!layer || !panel || typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
  const r = rectOf(panel);
  if (!r) return false;

  const crit = cls === 'fl-crit';
  const x = r.left + r.width * (0.36 + Math.random() * 0.28);
  const y = r.top + r.height * 0.3;

  const el = document.createElement('div');
  el.className = 'fl ' + cls;
  if (typeof el.textContent === 'string' || el.textContent === '') el.textContent = label;
  else el.innerHTML = label;
  el.style.left = Math.round(x) + 'px';
  el.style.top = Math.round(y) + 'px';
  spawnIn(layer, el);
  if (layer.children && layer.children.length > 18) {
    const first = layer.children[0];
    if (first && typeof first.remove === 'function') first.remove();
  }

  const drift = rand(-26, 26);
  try {
    G.set(el, { xPercent: -50, yPercent: -50 });
    const tl = G.timeline({ onComplete: () => { if (typeof el.remove === 'function') el.remove(); } });
    if (crit) {
      /* Крит: число влетает с перебором, «висит» и уходит вверх с дрожью */
      tl.fromTo(el, { scale: 0.2, opacity: 0 },
        { scale: 1.4, opacity: 1, duration: 0.16, ease: 'back.out(2.6)' }, 0)
        .to(el, { scale: 1.06, duration: 0.14, ease: 'power2.out' }, 0.16)
        .to(el, { y: -76, x: '+=' + drift, duration: 1.05, ease: 'power1.out' }, 0.14)
        .to(el, { opacity: 0, duration: 0.34, ease: 'power1.in' }, 0.8);
    } else {
      tl.fromTo(el, { scale: 0.35, opacity: 0 },
        { scale: 1.14, opacity: 1, duration: 0.14, ease: 'back.out(2.2)' }, 0)
        .to(el, { scale: 1, duration: 0.12, ease: 'power2.out' }, 0.14)
        .to(el, { y: -54, x: '+=' + drift, duration: 0.85, ease: 'power1.out' }, 0.1)
        .to(el, { opacity: 0, duration: 0.3, ease: 'power1.in' }, 0.6);
    }
  } catch (e) {
    if (typeof el.remove === 'function') el.remove();
    return false;
  }

  /* Частицы и тряска — как у прежнего canvas-флоатера */
  const fx = deps.fx;
  const burstColors = FL_BURST[cls] || FL_BURST['fl-dmg'];
  if (fx && typeof fx.burst === 'function' && burstColors && burstColors.length) {
    fx.burst(x, y + 6, burstColors, crit ? 26 : 10, crit ? 210 : 120);
  }
  const num = parseInt(String(label).replace(/[^0-9]/g, ''), 10) || 0;
  if (crit) {
    screenShake(2);
    ring(x, y, '', false);
  } else if ((cls === 'fl-dmg' || cls === 'fl-poison') && num >= 8) {
    screenShake(1);
  }
  return true;
}

/* ===== 11. Анимация применения навыка ===== */
const SKILL_FX = {
  surge:    { aura: 'skill-gold',   flash: '#ffe9a8', ring: '',          burst: ELEMENT_PALETTE.gold.colors,   n: 12 },
  mend:     { aura: 'skill-green',  flash: '#b9ffd9', ring: 'ring-green', burst: ELEMENT_PALETTE.heal.colors,  n: 14 },
  ward:     { aura: 'skill-blue',   flash: '#d6e9ff', ring: 'ring-blue',  burst: ELEMENT_PALETTE.block.colors, n: 12 },
  barrier:  { aura: 'skill-blue',   flash: '#d6e9ff', ring: 'ring-blue',  burst: ELEMENT_PALETTE.block.colors, n: 18, big: true },
  shuffle:  { aura: 'skill-violet', flash: '#e8dcff', ring: '',          burst: ELEMENT_PALETTE.reflect.colors, n: 10, rumble: true },
  aim:      { aura: 'skill-gold',   flash: '#fff0b8', ring: '',          burst: ELEMENT_PALETTE.steel.colors,  n: 10, topRow: true },
  swap:     { aura: 'skill-violet', flash: '#e8dcff', ring: '',          burst: ELEMENT_PALETTE.reflect.colors, n: 10 },
};

export function skillCast(skillId) {
  if (!G || prefersReducedMotion()) return;
  const def = SKILL_FX[skillId] || SKILL_FX.surge;
  const hero = byId('playerPanel');
  const heroArt = artOf(hero);
  const point = anchorPoint(heroArt || hero);
  const fx = deps.fx;

  /* Аура навыка над героем: пульс расширяющегося купола */
  if (point && typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const layer = byId('flLayer');
    if (layer) {
      try {
        const aura = document.createElement('div');
        aura.className = 'fx-skill ' + def.aura;
        aura.style.left = Math.round(point.x) + 'px';
        aura.style.top = Math.round(point.y) + 'px';
        spawnIn(layer, aura);
        G.fromTo(aura, { scale: 0.35, opacity: 0.9 },
          { scale: def.big ? 2.1 : 1.55, opacity: 0, duration: 0.6, ease: 'power2.out',
            onComplete: () => { if (typeof aura.remove === 'function') aura.remove(); } });
      } catch (e) {}
    }
    if (def.ring && typeof def.ring === 'string') ring(point.x, point.y, def.ring, !!def.big);
    if (fx && typeof fx.burst === 'function') {
      fx.burst(point.x, point.y, def.burst, def.n, 110);
    }
  }
  screenFlash(def.flash, def.big ? 0.16 : 0.1, 0.26);

  /* Герой «заряжается»: приседание и упругий подскок */
  if (heroArt) {
    try {
      G.killTweensOf(heroArt, 'x,y,scale');
      G.timeline()
        .to(heroArt, { scaleY: 0.9, scaleX: 1.05, duration: 0.08, ease: 'power2.in' })
        .to(heroArt, { scaleY: 1.08, scaleX: 0.97, duration: 0.1, ease: 'power2.out' })
        .to(heroArt, { scaleY: 1, scaleX: 1, duration: 0.44, ease: 'elastic.out(1, 0.5)' });
    } catch (e) {}
  }

  /* «Перемешивание»: поле вздрагивает и плитки подпрыгивают вразнобой */
  if (def.rumble) {
    const board = byId('board');
    if (board && board.children && board.children.length) {
      try {
        const tiles = Array.prototype.filter.call(board.children, el => el && el.classList && !el.classList.contains('empty'));
        if (tiles.length) {
          G.killTweensOf(tiles, 'y');
          G.timeline()
            .to(tiles, { y: () => rand(-9, 9), duration: 0.07, ease: 'none', stagger: { each: 0.01, from: 'random' } })
            .to(tiles, { y: 0, duration: 0.4, ease: 'elastic.out(1, 0.6)', stagger: { each: 0.008, from: 'random' } });
        }
        boardShake(2);
      } catch (e) {}
    }
  }

  /* «Прицел»: верхний ряд мигает золотыми рамками */
  if (def.topRow) {
    const board = byId('board');
    if (board && board.children && board.children.length >= 4) {
      try {
        const top = [board.children[0], board.children[1], board.children[2], board.children[3]].filter(Boolean);
        G.killTweensOf(top, 'boxShadow');
        G.fromTo(top, { boxShadow: '0 0 0 2px rgba(255,224,130,0.9), 0 0 18px rgba(255,190,60,0.55)' },
          { boxShadow: 'none', duration: 0.65, ease: 'power2.out', stagger: 0.06, clearProps: 'boxShadow' });
      } catch (e) {}
    }
  }
}

/* ===== 11½. Зарядка цепочки ↑+ (бафф плиток) =====
   Под верхней плиткой встала ↑+ (или верхняя плитка села на готовую цепочку):
   заряд-орб вылетает от новой плитки, прыгает вверх по звеньям цепочки
   (каждое вспыхивает золотом), врезается в верхнюю плитку — панч, кольцо,
   луч-связь «плитки теперь одно целое» и всплывающее «+N».
   Быстро (~0.2 с до панча на короткой цепочке), ввод игрока не блокируется.
   opts: { col, chain, startIdx, total, amplified, onHop(step), onDone() }. */
const BOOST_HOP_MS = 85;     // прыжок орба на одно звено
const BOOST_DELAY_MS = 170;  // старт — когда скользящая плитка приземлилась
const BOOST_GOLD = ['#ffd166', '#ffb030', '#fff0b8'];

let boostPrev = null; // активная зарядка (GSAP): { tl, els } — новая сбивает старую
// Таймеры CSS-пути (без GSAP): их тоже обязательно отменять при новой цепочке и сбросе боя,
// иначе прерванная цепочка доигрывала бы запоздалые звуки и «+N» (P1.4).
let boostCssTimers = [];
function clearBoostCssTimers() {
  boostCssTimers.forEach(id => { try { clearTimeout(id); } catch (e) {} });
  boostCssTimers = [];
}
function killBoostPrev() {
  clearBoostCssTimers();
  if (!boostPrev) return;
  try { if (boostPrev.tl) boostPrev.tl.kill(); } catch (e) {}
  if (G) {
    (boostPrev.els || []).forEach(el => {
      try { if (el) G.killTweensOf(el); } catch (e) {}
    });
  }
  (boostPrev.els || []).forEach(el => {
    try { if (el && typeof el.remove === 'function') el.remove(); } catch (e) {}
  });
  boostPrev = null;
}

export function boostCharge(opts = {}) {
  if (prefersReducedMotion()) return false;
  if (!opts || !Array.isArray(opts.chain) || !opts.chain.length) return false;
  const board = byId('board');
  if (!board || !board.children || !board.children.length) return false;
  if (G) return gsapBoostCharge(board, opts);
  return cssBoostCharge(board, opts);
}

/* Путь орба: стартовая плитка → звенья цепочки выше → верхняя плитка (снизу вверх) */
function boostPath(board, opts) {
  const kids = board.children;
  const col = opts.col;
  if (!Number.isInteger(col) || col < 0 || col > 3) return null;
  const top = kids[col];
  if (!top) return null;
  const chain = opts.chain.filter(i => kids[i]);
  if (!chain.length) return null;
  const startIdx = Number.isInteger(opts.startIdx) && kids[opts.startIdx] ? opts.startIdx : chain[chain.length - 1];
  const startRow = Math.floor(startIdx / 4);
  const path = [];
  for (let r = startRow; r >= 1; r--) {
    const idx = 4 * r + col;
    if (chain.includes(idx)) path.push(idx);
  }
  path.push(col);
  return path.length >= 2 ? { kids, col, top, path, startIdx } : null;
}

/* GSAP-путь: таймлайн с задержкой на приземление сдвига, орб с канвас-шлейфом fx.bolt,
   вспышки звеньев, панч и «+N» наверху, луч-связь столбца. */
function gsapBoostCharge(board, opts) {
  const ctx = boostPath(board, opts);
  if (!ctx) return false;
  const layer = byId('flLayer');
  if (!layer || typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
  const { kids, col, top, path, startIdx } = ctx;
  const fx = deps.fx;
  const HOP = BOOST_HOP_MS / 1000;
  const hops = path.length - 1;

  killBoostPrev();

  const orb = document.createElement('div');
  orb.className = 'fx-boost-orb';
  const beam = document.createElement('div');
  beam.className = 'fx-boost-beam';
  const fl = document.createElement('div');
  fl.className = 'fl fl-boost';
  if (typeof fl.textContent === 'string' || fl.textContent === '') fl.textContent = '+' + (opts.total || 0) + (opts.amplified ? ' ×2' : '');
  spawnIn(layer, orb); spawnIn(layer, beam); spawnIn(layer, fl);
  const els = [orb, beam, fl];
  boostPrev = { tl: null, els };

  /* центры плиток читаем в момент старта/прыжка — сдвиг уже приземлился */
  const center = i => {
    const r = rectOf(kids[i]);
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  };

  const tl = G.timeline({
    delay: BOOST_DELAY_MS / 1000,
    onComplete: () => {
      if (G) {
        els.forEach(el => {
          try { if (el) G.killTweensOf(el); } catch (e) {} // в т.ч. бесконечный пульс орба
        });
      }
      els.forEach(el => { if (el && typeof el.remove === 'function') el.remove(); });
      if (boostPrev && boostPrev.els === els) boostPrev = null;
    },
  });
  boostPrev.tl = tl;

  /* стартовая точка орба, флоатер и геометрия луча — при первом кадре таймлайна */
  tl.call(() => {
    const p0 = center(startIdx);
    if (p0) G.set(orb, { x: p0.x, y: p0.y, opacity: 1 });
    const pTop = center(col);
    if (pTop) {
      G.set(fl, { x: pTop.x, y: pTop.y - 24, xPercent: -50, yPercent: -50, opacity: 0 });
      const pStart = p0 || center(chainDeep(opts, startIdx));
      if (pStart) {
        beam.style.height = Math.max(8, Math.round(pStart.y - pTop.y)) + 'px';
        G.set(beam, { x: pTop.x, y: pTop.y, opacity: 0 });
      }
    }
    /* источник заряда вспыхивает и «отдаёт» заряд */
    if (p0) {
      if (fx && typeof fx.burst === 'function') fx.burst(p0.x, p0.y, BOOST_GOLD, 5, 90);
      tileBoostFlash(kids[startIdx]);
    }
    if (opts.onHop) opts.onHop(0);
  });

  /* прыжки орба вверх по звеньям; координаты — функциональные, читаются на старте твина */
  for (let i = 1; i < path.length; i++) {
    const idx = path[i];
    const last = i === path.length - 1;
    tl.to(orb, {
      x: () => { const p = center(idx); return p ? p.x : 0; },
      y: () => { const p = center(idx); return p ? p.y : 0; },
      duration: HOP,
      ease: last ? 'power2.in' : 'power1.inOut',
    }, (i - 1) * HOP);
    /* пиксельный канвас-шлейф под орбом на каждом прыжке */
    tl.call(() => {
      if (!fx || typeof fx.bolt !== 'function') return;
      const a = center(path[i - 1]), b = center(idx);
      if (a && b) fx.bolt(a.x, a.y, b.x, b.y, { duration: BOOST_HOP_MS, color: BOOST_GOLD[0], color2: BOOST_GOLD[2], size: 5 });
    }, null, (i - 1) * HOP);
    /* прибытие: звено/верхняя плитка вспыхивают, звук растёт по ступенькам */
    tl.call(() => {
      const p = center(idx);
      if (!p) return;
      if (fx && typeof fx.burst === 'function') fx.burst(p.x, p.y, BOOST_GOLD, last ? 12 : 5, last ? 160 : 90);
      if (last) {
        tileBoostFlash(kids[idx]);
        tileBoostPunch(kids[idx]);
        popBoostNote(kids[idx]);
        ring(p.x, p.y, '', false);
        screenFlash('#ffe9a8', 0.09, 0.22);
        if (opts.onDone) opts.onDone();
      } else {
        tileBoostFlash(kids[idx]);
        if (opts.onHop) opts.onHop(i);
      }
    }, null, i * HOP);
  }

  const T = hops * HOP;
  /* луч-связь: столбец «замыкается» в одно целое при прибытии заряда */
  tl.fromTo(beam, { opacity: 0, scaleY: 0.25 },
    { opacity: 0.85, scaleY: 1, duration: 0.08, ease: 'power2.out' }, T)
    .to(beam, { opacity: 0, duration: 0.26, ease: 'power1.in' }, T + 0.1);
  /* «+N» над верхней плиткой: панч с перебором и подъём */
  tl.fromTo(fl, { opacity: 0, scale: 0.25 },
    { opacity: 1, scale: 1.3, duration: 0.15, ease: 'back.out(2.6)' }, T)
    .to(fl, { scale: 1.04, duration: 0.12, ease: 'power2.out' }, T + 0.15)
    .to(fl, { y: '-=44', opacity: 0, duration: 0.5, ease: 'power1.out' }, T + 0.22);

  /* орб пульсирует, пока летит */
  try {
    G.to(orb, { scale: 1.3, duration: 0.11, yoyo: true, repeat: -1, ease: 'sine.inOut' });
  } catch (e) {}
  return true;
}

/* сама глубокая плитка цепочки (для длины луча, если стартовая не нашлась) */
function chainDeep(opts, startIdx) {
  const chain = opts.chain || [];
  return chain.length ? chain[chain.length - 1] : startIdx;
}

/* золотая вспышка плитки цепочки: box-shadow без transform — не спорит со скольжением */
function tileBoostFlash(el) {
  if (!el || !G) return;
  try {
    G.killTweensOf(el, 'boxShadow');
    G.fromTo(el,
      { boxShadow: '0 0 0 2px rgba(255,214,130,0.95), 0 0 24px rgba(255,190,60,0.95), inset 0 0 16px rgba(255,190,60,0.55)' },
      { boxShadow: '0 0 0 0 rgba(255,214,130,0), 0 0 0 rgba(255,190,60,0), inset 0 0 0 rgba(255,190,60,0)',
        duration: 0.36, ease: 'power2.out', clearProps: 'boxShadow' });
  } catch (e) {}
}

/* панч верхней плитки: масштаб с elastic-возвратом; CSS-переход transform выключен на время */
function tileBoostPunch(el) {
  if (!el || !G || !el.style) return;
  try {
    G.killTweensOf(el, 'scale');
    el.style.transition = 'none';
    G.fromTo(el, { scale: 1.14 },
      { scale: 1, duration: 0.46, ease: 'elastic.out(1, 0.45)', clearProps: 'scale',
        onComplete: () => { el.style.transition = ''; } });
  } catch (e) {
    try { el.style.transition = ''; } catch (e2) {}
  }
}

/* «+N» на заметке буста верхней плитки: панч с перебором */
function popBoostNote(top) {
  if (!top || typeof top.querySelector !== 'function' || !G) return;
  const note = top.querySelector('.boost-note.received');
  if (!note) return;
  try {
    G.killTweensOf(note, 'scale');
    G.fromTo(note, { scale: 0.1 },
      { scale: 1.32, duration: 0.14, ease: 'back.out(2.8)',
        onComplete: () => {
          try {
            G.to(note, { scale: 1, duration: 0.34, ease: 'elastic.out(1, 0.5)' });
          } catch (e) {}
        } });
  } catch (e) {}
}

/* CSS-путь (без GSAP — Node-тесты): звенья и верхняя плитка вспыхивают классами,
   «+N» — пиксельный флоатер внутри плитки, звуки — колбэками по таймерам. */
function cssBoostCharge(board, opts) {
  const ctx = boostPath(board, opts);
  if (!ctx) return false;
  killBoostPrev(); // новая цепочка сбивает прерванную: её таймеры и звуки отменяются
  const { kids, path } = ctx;
  const fx = deps.fx;
  path.forEach((idx, k) => {
    const el = kids[idx];
    const last = k === path.length - 1;
    const timer = setTimeout(() => {
      if (el && el.classList) restartClass(el, last ? 'boost-glow-top' : 'boost-glow', last ? 620 : 460);
      if (fx && typeof fx.burst === 'function') {
        const r = rectOf(el);
        if (r) fx.burst(r.left + r.width / 2, r.top + r.height / 2, BOOST_GOLD, last ? 12 : 5, last ? 150 : 90);
      }
      if (last) {
        if (typeof document !== 'undefined' && typeof document.createElement === 'function' &&
          el && typeof el.appendChild === 'function') {
          const fl = document.createElement('div');
          fl.className = 'floater fl-gold fl-boost';
          if (typeof fl.textContent === 'string' || fl.textContent === '') {
            fl.textContent = '+' + (opts.total || 0) + (opts.amplified ? ' ×2' : '');
          }
          try { el.appendChild(fl); } catch (e) {}
          const flTimer = setTimeout(() => { if (fl && typeof fl.remove === 'function') fl.remove(); }, 1100);
          boostCssTimers.push(flTimer);
        }
        if (opts.onDone) opts.onDone();
      } else if (opts.onHop) {
        opts.onHop(k);
      }
    }, BOOST_DELAY_MS + k * BOOST_HOP_MS);
    boostCssTimers.push(timer);
  });
  return true;
}

/* ===== 12. Смерть врага, победа, смерть героя, вход нового врага ===== */
export function enemyDeathAnim() {
  if (!G || prefersReducedMotion()) return;
  const enemy = byId('enemyPanel');
  if (!enemy) return;
  const art = artOf(enemy);
  const point = anchorPoint(art || enemy);
  const fx = deps.fx;

  if (art) {
    try {
      G.killTweensOf(art, 'x,y,scale,rotation,opacity');
      G.timeline()
        .to(art, { x: 5, scale: 1.08, duration: 0.08, ease: 'power1.in' })           // короткий замах внутрь
        .to(art, { x: 0, scale: 1.3, rotation: 5, duration: 0.12, ease: 'power2.in' }) // разбухание
        .to(art, { scale: 0.06, rotation: 16, opacity: 0, duration: 0.3, ease: 'power3.in' }); // «схлопывание»
    } catch (e) {}
    artFlash(art, 3.2);
  }
  panelFlash(enemy, '#3d2412', '0 0 0 4px rgba(255,224,102,0.95), 0 0 46px rgba(255,190,60,0.9)');
  if (point) {
    ring(point.x, point.y, '', true);        // большой золотой шоквейв
    ring(point.x, point.y, 'ring-red', false);
    if (fx && typeof fx.burst === 'function') {
      fx.burst(point.x, point.y, ['#ffd166', '#ffb030', '#fff0b8', '#ff8a3a'], 26, 240);
    }
  }
  screenFlash('#fff3c4', 0.24, 0.34);
  impactCamera(2, 1.045);
}

export function victoryBurst() {
  if (!G || prefersReducedMotion()) return;
  const enemy = byId('enemyPanel');
  const point = anchorPoint(artOf(enemy) || enemy);
  if (!point) return;
  const fx = deps.fx;
  /* Золотой фейерверк: три волны искр из точки гибели врага */
  [0, 130, 260].forEach((delay, i) => {
    if (G) G.delayedCall(delay / 1000, () => {
      const p = point;
      if (fx && typeof fx.burst === 'function') {
        fx.burst(p.x + rand(-34, 34), p.y + rand(-14, 10),
          ELEMENT_PALETTE.gold.colors, 12 + i * 3, 170 + i * 30);
      }
    });
  });
  screenFlash('#ffd166', 0.12, 0.4);
}

export function heroDeathAnim() {
  if (!G || prefersReducedMotion()) return;
  const player = byId('playerPanel');
  const art = artOf(player);
  const point = anchorPoint(art || player);
  const fx = deps.fx;
  if (art) {
    try {
      G.killTweensOf(art, 'x,y,rotation,opacity');
      G.timeline()
        .to(art, { rotation: -12, x: -6, duration: 0.16, ease: 'power2.out' })   // шатание
        .to(art, { rotation: -84, y: 12, opacity: 0.2, duration: 0.5, ease: 'power2.in' }); // падение
    } catch (e) {}
    artFlash(art, 2);
  }
  panelFlash(player, '#4a1016', '0 0 0 4px rgba(255,60,60,0.9), 0 0 42px rgba(200,20,30,0.8)');
  if (point && fx && typeof fx.burst === 'function') {
    fx.burst(point.x, point.y, ['#ff7a8a', '#d63c4e', '#ffd0d8'], 16, 190);
  }
  const v = byId('fxVignette');
  if (v) {
    try {
      G.killTweensOf(v, 'opacity');
      G.fromTo(v, { opacity: 0 }, { opacity: 0.92, duration: 0.55, ease: 'power2.out' });
    } catch (e) {}
  }
  screenFlash('#2a0508', 0.3, 0.6);
  impactCamera(2, 0.985); // лёгкий «отъезд» камеры — мир отдаляется
}

export function enemyEntranceAnim() {
  if (!G || prefersReducedMotion()) return;
  const enemy = byId('enemyPanel');
  if (!enemy) return;
  const art = artOf(enemy);
  const fx = deps.fx;
  try {
    if (art) {
      G.killTweensOf(art, 'x,y,scale,rotation,opacity');
      G.fromTo(art, { x: 44, opacity: 0, scale: 0.9 },
        { x: 0, opacity: 1, scale: 1, duration: 0.42, ease: 'power3.out' });
    }
    G.killTweensOf(enemy, 'x,opacity');
    G.fromTo(enemy, { x: 26, opacity: 0.35 },
      { x: 0, opacity: 1, duration: 0.38, ease: 'power2.out', clearProps: 'x,opacity' });
    const point = anchorPoint(art || enemy);
    if (point && fx && typeof fx.dust === 'function') fx.dust(point.x, point.y + 30, 10);
    if (point && fx && typeof fx.burst === 'function') {
      fx.burst(point.x, point.y, ['#e8eef7', '#9aa2ad'], 6, 90);
    }
  } catch (e) {}
}

/* ===== 13. Сброс перед новым боем/забегом ===== */
const ANIM_CLASSES = [
  'anim-lunge-hero', 'anim-lunge-enemy', 'anim-knockback', 'anim-knockback-crit', 'anim-knockback-left',
  'anim-dodge', 'anim-stunned', 'anim-guard', 'anim-hit', 'anim-crit-hit', 'anim-block',
  'anim-reflect', 'anim-reflect-hit', 'anim-stun', 'anim-miss', 'anim-heal', 'anim-gold', 'hp-loss',
];
export function resetCombatAnimations() {
  killBoostPrev(); // зависший заряд ↑+ и его орб/флоатер не переживают новый бой
  ['playerPanel', 'enemyPanel'].forEach(id => {
    const el = byId(id);
    if (!el) return;
    ANIM_CLASSES.forEach(c => removeClass(el, c));
    const art = artOf(el);
    if (art) ANIM_CLASSES.forEach(c => removeClass(art, c));
    /* GSAP: снять незавершённые таймлайны и инлайн-стили (transform/filter/фон) */
    if (G) {
      try {
        G.killTweensOf(el);
        G.killTweensOf(art);
        G.set(el, { clearProps: 'transform,filter,backgroundColor,boxShadow,opacity' });
        if (art) G.set(art, { clearProps: 'transform,filter,opacity' });
      } catch (e) {}
    }
  });
  /* Камера и виньетка — в исходное состояние */
  if (G) {
    const app = byId('app');
    if (app) {
      try {
        G.killTweensOf(app);
        G.set(app, { clearProps: 'transform,transformOrigin' });
      } catch (e) {}
    }
    const flash = byId('fxFlash');
    if (flash) { try { G.killTweensOf(flash); flash.style.opacity = 0; } catch (e) {} }
    const v = byId('fxVignette');
    if (v) {
      try {
        G.killTweensOf(v, 'opacity');
        G.to(v, { opacity: 0, duration: 0.3, ease: 'power1.out' });
      } catch (e) { v.style.opacity = 0; }
    }
    const board = byId('board');
    if (board) { try { G.killTweensOf(board); G.set(board, { clearProps: 'transform' }); } catch (e) {} }
  }
  const board = byId('board');
  if (board && board.classList) board.classList.remove('is-animating');
  if (boardTimer !== null) { clearTimeout(boardTimer); boardTimer = null; }
  // Полосы HP: снять вспышку и недотаявшие «призраки» прошлого боя
  ['playerHp', 'enemyHp'].forEach(id => {
    const fill = byId(id);
    const bar = fill && typeof fill.closest === 'function' ? fill.closest('.hp-bar') : null;
    if (!bar) return;
    removeClass(bar, 'hp-loss');
    if (G && bar.classList) bar.classList.remove('hp-low');
    const ghosts = typeof bar.querySelectorAll === 'function' ? bar.querySelectorAll('.hp-ghost') : null;
    if (ghosts && typeof ghosts.forEach === 'function') {
      ghosts.forEach(g => { if (g && typeof g.remove === 'function') g.remove(); });
    }
  });
}

export const ANIMATION_LIMITS = { SLIDE_MS, SWAP_MS, BOLT_MS, SLIDE_EASING, BOOST_HOP_MS, BOOST_DELAY_MS };
