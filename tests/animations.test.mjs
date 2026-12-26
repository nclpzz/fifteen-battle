// Анимации боя (src/ui/animations.js): скольжение плиток без пружины, синхронный обмен,
// разные эффекты урона/крита/блока/промаха/оглушения/отражения, HP-ghost и reduced-motion.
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
    toArray() { return [...set]; },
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
    this.offsetLeft = 0;
    this.offsetTop = 0;
    this.offsetWidth = 0;
    this._html = '';
    this._text = '';
    this._rect = { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 };
    this._query = new Map();
    this._queryAll = new Map();
    this.removed = false;
    this.parent = null;
  }
  set innerHTML(v) { this._html = String(v); }
  get innerHTML() { return this._html; }
  set textContent(v) { this._text = String(v); }
  get textContent() { return this._text; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  insertBefore(c, ref) { c.parent = this; const i = this.children.indexOf(ref); if (i >= 0) this.children.splice(i, 0, c); else this.children.push(c); return c; }
  remove() { this.removed = true; if (this.parent) this.parent.children = this.parent.children.filter(x => x !== this); }
  insertAdjacentHTML() {}
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  setAttribute(k, v) { this.attributes[k] = v; }
  querySelector(sel) { return this._query.get(sel) || null; }
  querySelectorAll(sel) { return this._queryAll.get(sel) || []; }
  getBoundingClientRect() { return this._rect; }
  focus() {}
  click() {}
}

function setupDom({ reduceMotion = false } = {}) {
  const elements = new Map();
  const timers = [];
  const rafs = [];
  let nextTimer = 1;

  globalThis.document = {
    documentElement: { style: { setProperty() {} } },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new El('div'));
      return elements.get(id);
    },
    createElement(tag) { return new El(tag); },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
  globalThis.window = {
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    matchMedia: () => ({ matches: reduceMotion }),
    addEventListener() {},
  };
  globalThis.requestAnimationFrame = cb => { rafs.push(cb); return rafs.length; };
  globalThis.setTimeout = (fn, ms) => { const id = nextTimer++; timers.push({ id, fn, ms, done: false }); return id; };
  globalThis.clearTimeout = id => {
    const t = timers.find(x => x.id === id);
    if (t) t.done = true;
  };

  const flushRaf = () => { while (rafs.length) { const cb = rafs.shift(); cb(); } };
  const flushTimers = () => {
    let guard = 0;
    while (timers.some(t => !t.done) && guard++ < 50) {
      const t = timers.find(x => !x.done);
      if (!t) break;
      t.done = true;
      t.fn();
    }
  };
  const resetPanels = () => {
    const playerPanel = new El('section');
    const enemyPanel = new El('section');
    const playerArt = new El('div');
    const enemyArt = new El('div');
    playerPanel._query.set('.fighter-art', playerArt);
    enemyPanel._query.set('.fighter-art', enemyArt);
    playerPanel._rect = { left: 40, top: 120, right: 280, bottom: 400, width: 240, height: 280 };
    enemyPanel._rect = { left: 900, top: 120, right: 1140, bottom: 400, width: 240, height: 280 };
    playerArt._rect = { left: 80, top: 150, right: 240, bottom: 360, width: 160, height: 210 };
    enemyArt._rect = { left: 940, top: 150, right: 1100, bottom: 360, width: 160, height: 210 };
    elements.set('playerPanel', playerPanel);
    elements.set('enemyPanel', enemyPanel);
    return { playerPanel, enemyPanel, playerArt, enemyArt };
  };
  return { elements, timers, rafs, flushRaf, flushTimers, resetPanels };
}

function makeBoard() {
  const board = new El('div');
  for (let i = 0; i < 16; i++) {
    const el = new El('div');
    el.offsetLeft = (i % 4) * 64;
    el.offsetTop = Math.floor(i / 4) * 64;
    el._rect = { left: 100 + (i % 4) * 64, top: 280 + Math.floor(i / 4) * 64, right: 164 + (i % 4) * 64, bottom: 344 + Math.floor(i / 4) * 64, width: 64, height: 64 };
    board.appendChild(el);
  }
  board.offsetWidth = 300;
  return board;
}

function spyFx() {
  return {
    calls: { bolt: [], burst: [], dustRect: [], dust: [] },
    bolt(x0, y0, x1, y1, opts) { this.calls.bolt.push({ x0, y0, x1, y1, ...opts }); },
    burst(x, y, colors, count, speed) { this.calls.burst.push({ x, y, colors, count, speed }); },
    dustRect(r, count) { this.calls.dustRect.push({ r, count }); },
    dust() {},
  };
}

async function loadAnim(tag) {
  return import(new URL(`../src/ui/animations.js?${tag}`, import.meta.url).href);
}

function transitionMs(style) {
  const m = /transform (\d+)ms/.exec(style.transition || '');
  return m ? Number(m[1]) : null;
}
function cubicBezier(style) {
  const m = /cubic-bezier\(([^)]+)\)/.exec(style.transition || '');
  return m ? m[1].split(',').map(x => Number(x.trim())) : null;
}

test('плитка: сдвиг 160 мс без пружины, один reflow, пыль и очистка инлайна', async () => {
  const dom = setupDom();
  const anim = await loadAnim('slide');
  const fx = spyFx();
  anim.configureAnimations({ fx });
  const board = makeBoard();
  dom.elements.set('board', board);

  const started = anim.slideTiles(board, { from: 5, to: 6 });
  assert.equal(started, true);
  assert.ok(board.classList.contains('is-animating'), 'поле не кликается во время полёта');
  const moved = board.children[6];
  assert.ok(moved.classList.contains('tile-sliding'));
  assert.equal(moved.style.transition, 'none', 'до кадра — без перехода, чтобы не было рывка');
  assert.equal(moved.style.transform, 'translate(-64px, 0px)');
  assert.equal(moved.style.zIndex, '4');
  assert.equal(dom.rafs.length, 1, 'старт анимации одним кадром');

  dom.flushRaf();
  const ms = transitionMs(moved.style);
  assert.ok(ms >= 140 && ms <= 190, `длительность сдвига ${ms} мс в диапазоне 140–190`);
  const bez = cubicBezier(moved.style);
  assert.ok(bez && bez[1] <= 1 && bez[3] <= 1, 'кривая без перехлёста-пружины');
  assert.equal(moved.style.transform, 'translate(0, 0)');
  assert.equal(fx.calls.dustRect.length, 2, 'пыль в точке прибытия и ухода');
  assert.ok(anim.ANIMATION_LIMITS.SLIDE_MS >= 140 && anim.ANIMATION_LIMITS.SLIDE_MS <= 190);
  assert.equal(anim.ANIMATION_LIMITS.SLIDE_MS, 160);
  assert.equal(anim.ANIMATION_LIMITS.SWAP_MS, 200);

  dom.flushTimers();
  assert.equal(moved.style.transform, '', 'инлайн-transform очищен');
  assert.equal(moved.style.transition, '');
  assert.equal(moved.style.zIndex, '');
  assert.ok(!moved.classList.contains('tile-sliding'));
  assert.ok(!board.classList.contains('is-animating'), 'поле снова кликается');
});

test('плитка: обмен анимирует обе плитки синхронно и дольше обычного сдвига', async () => {
  const dom = setupDom();
  const anim = await loadAnim('swap');
  anim.configureAnimations({ fx: spyFx() });
  const board = makeBoard();

  const started = anim.slideTiles(board, [{ from: 0, to: 3 }, { from: 3, to: 0 }]);
  assert.equal(started, true);
  const a = board.children[3]; // плитка пришла из 0 (слева направо)
  const b = board.children[0]; // плитка пришла из 3 (справа налево)
  assert.equal(a.style.transform, 'translate(-192px, 0px)');
  assert.equal(b.style.transform, 'translate(192px, 0px)');
  assert.equal(a.style.zIndex, '5');
  assert.equal(b.style.zIndex, '5');
  assert.ok(a.classList.contains('tile-sliding') && b.classList.contains('tile-sliding'));

  dom.flushRaf();
  const msA = transitionMs(a.style), msB = transitionMs(b.style);
  assert.equal(msA, 200);
  assert.equal(msB, 200, 'обе плитки стартуют с одной длительностью — движение синхронное');
  assert.ok(msA > anim.ANIMATION_LIMITS.SLIDE_MS, 'обмен чуть дольше обычного сдвига');
  assert.equal(a.style.transition, b.style.transition);

  dom.flushTimers();
  assert.equal(a.style.transform, '');
  assert.equal(b.style.transform, '');
  assert.ok(!board.classList.contains('is-animating'));
});

test('плитка: prefers-reduced-motion отключает скольжение и пыль', async () => {
  const dom = setupDom({ reduceMotion: true });
  const anim = await loadAnim('slide-reduce');
  const fx = spyFx();
  anim.configureAnimations({ fx });
  const board = makeBoard();
  const moved = board.children[6];

  assert.equal(anim.prefersReducedMotion(), true);
  assert.equal(anim.slideTiles(board, { from: 5, to: 6 }), false);
  assert.equal(moved.style.transform, undefined);
  assert.equal(dom.rafs.length, 0);
  assert.equal(fx.calls.dustRect.length, 0);
  assert.ok(!board.classList.contains('is-animating'));
});


test('атака героя: выпад и снаряд от плитки к врагу, цвет по стихии', async () => {
  const dom = setupDom();
  const anim = await loadAnim('strike');
  const fx = spyFx();
  anim.configureAnimations({ fx });
  const { playerArt, enemyArt } = dom.resetPanels();
  const board = makeBoard();
  dom.elements.set('board', board);

  anim.heroStrike({ tile: { id: 'fire', type: 'attack' }, col: 2 });
  assert.ok(playerArt.classList.contains('anim-lunge-hero'), 'герой делает выпад');
  assert.equal(fx.calls.bolt.length, 1, 'снаряд от верхней плитки к врагу');
  const fire = fx.calls.bolt[0];
  assert.equal(fire.color, '#ff8a3a', 'огонь — оранжевый');
  assert.ok(fire.duration >= 70 && fire.duration <= 160, 'короткий полёт снаряда');
  assert.ok(fire.x0 < fire.x1, 'снаряд летит слева направо (герой → враг)');
  assert.equal(typeof fire.impact, 'function');
  fire.impact();
  assert.equal(fx.calls.burst.length, 1, 'вспышка/частицы по прибытии');
  assert.ok(fx.calls.burst[0].count <= 26, 'количество частиц ограничено');

  // Другие стихии дают другие цвета снаряда
  anim.heroStrike({ tile: { id: 'ice', type: 'debuff' }, col: 0 });
  anim.heroStrike({ tile: { id: 'poison', type: 'poison' }, col: 1 });
  const colors = fx.calls.bolt.map(b => b.color);
  assert.equal(colors[1], '#8fe9f5', 'лёд — голубой');
  assert.equal(colors[2], '#c9ff4f', 'яд — зелёный');
  assert.equal(new Set(colors).size, 3, 'цвета стихий различаются');
  assert.ok(enemyArt, 'цель — арт врага');
});

test('реакции врага: урон, крит, блок, уклонение, оглушение и отражение различаются', async () => {
  const dom = setupDom();
  const anim = await loadAnim('enemy-reactions');
  const fx = spyFx();
  anim.configureAnimations({ fx });

  {
    const { enemyPanel, enemyArt } = dom.resetPanels();
    anim.enemyHit({ crit: false, tile: { id: 'sword', type: 'attack' } });
    assert.ok(enemyPanel.classList.contains('anim-hit'));
    assert.ok(!enemyPanel.classList.contains('anim-crit-hit'));
    assert.ok(enemyArt.classList.contains('anim-knockback'), 'отскок врага от удара');
    assert.equal(fx.calls.burst.at(-1).count, 7);
  }
  {
    const { enemyPanel, enemyArt } = dom.resetPanels();
    const before = fx.calls.burst.length;
    anim.enemyHit({ crit: true, tile: { id: 'sword', type: 'attack' } });
    assert.ok(enemyPanel.classList.contains('anim-crit-hit'), 'крит — отдельная золотая вспышка');
    assert.ok(!enemyPanel.classList.contains('anim-hit'));
    assert.ok(enemyArt.classList.contains('anim-knockback-crit'), 'крит — более сильный отскок/hit-stop');
    const critBurst = fx.calls.burst[before].count;
    assert.ok(critBurst > 7, 'крит заметнее обычного удара');
  }
  {
    const { enemyPanel, enemyArt } = dom.resetPanels();
    anim.enemyBlock({ partial: false, amount: 4 });
    assert.ok(enemyPanel.classList.contains('anim-block'), 'поглощение щитом — синяя защитная вспышка');
    assert.ok(!enemyPanel.classList.contains('anim-hit'), 'без вспышки урона');
    assert.ok(!enemyArt.classList.contains('anim-knockback'), 'без отскока урона');
    const blockBurst = fx.calls.burst.at(-1);
    assert.deepEqual(blockBurst.colors, ['#9fc8ff', '#d6e9ff', '#5a86c9']);
  }
  {
    const { enemyPanel } = dom.resetPanels();
    anim.enemyBlock({ partial: true, amount: 2 });
    assert.ok(!enemyPanel.classList.contains('anim-block'), 'частичное поглощение не конфликтует с уроном');
  }
  {
    const { enemyPanel, enemyArt } = dom.resetPanels();
    anim.enemyDodge();
    assert.ok(enemyArt.classList.contains('anim-dodge'), 'уклонение — отдельный эффект');
    assert.ok(!enemyPanel.classList.contains('anim-hit'));
  }
  {
    const { enemyPanel, enemyArt } = dom.resetPanels();
    anim.enemyStunned();
    assert.ok(enemyPanel.classList.contains('anim-stun'));
    assert.ok(enemyArt.classList.contains('anim-stunned'), 'оглушение — покачивание');
    assert.ok(!enemyArt.classList.contains('anim-knockback'));
  }
  {
    const { enemyPanel, enemyArt } = dom.resetPanels();
    anim.enemyHit({ element: 'reflect' });
    assert.ok(enemyPanel.classList.contains('anim-reflect-hit'), 'отражение — фиолетовая вспышка');
    assert.ok(!enemyPanel.classList.contains('anim-hit'));
    assert.ok(enemyArt.classList.contains('anim-knockback'));
  }
});


test('реакции героя: урон, блок, промах и отражение визуально различны', async () => {
  const dom = setupDom();
  const anim = await loadAnim('player-reactions');
  const fx = spyFx();
  anim.configureAnimations({ fx });

  {
    const { playerPanel, playerArt } = dom.resetPanels();
    anim.playerHit({ amount: 5 });
    assert.ok(playerPanel.classList.contains('anim-hit'));
    assert.ok(playerArt.classList.contains('anim-knockback-left'), 'герой отскакивает от удара');
    const burst = fx.calls.burst.at(-1);
    assert.deepEqual(burst.colors, ['#ff7a6a', '#ffb0a0']);
  }
  {
    const { playerPanel, playerArt } = dom.resetPanels();
    anim.playerBlock({ amount: 8 });
    assert.ok(playerPanel.classList.contains('anim-block'), 'полный блок — синяя вспышка');
    assert.ok(!playerPanel.classList.contains('anim-hit'), 'анимации потери HP нет');
    assert.ok(playerArt.classList.contains('anim-guard'), 'герой прикрывается');
    const burst = fx.calls.burst.at(-1);
    assert.deepEqual(burst.colors, ['#9fc8ff', '#d6e9ff', '#5a86c9']);
  }
  {
    const { playerPanel } = dom.resetPanels();
    anim.enemyMiss();
    assert.ok(playerPanel.classList.contains('anim-miss'), 'промах — отдельный бледный эффект');
    assert.ok(!playerPanel.classList.contains('anim-block'));
    assert.ok(!playerPanel.classList.contains('anim-hit'));
  }
  {
    const { playerPanel, playerArt } = dom.resetPanels();
    anim.reflectStrike();
    assert.ok(playerPanel.classList.contains('anim-reflect'));
    assert.ok(!playerPanel.classList.contains('anim-hit'), 'герой не получает урон');
    assert.ok(playerArt.classList.contains('anim-guard'));
    const bolt = fx.calls.bolt.at(-1);
    assert.ok(bolt && bolt.color === '#b9b0ff', 'отражённый снаряд — фиолетовый');
    assert.ok(bolt.x0 < bolt.x1, 'летит от героя к врагу');
  }
});

test('prefers-reduced-motion: вспышки остаются, выпад/отскок/снаряд отключаются', async () => {
  const dom = setupDom({ reduceMotion: true });
  const anim = await loadAnim('reduce-combat');
  const fx = spyFx();
  anim.configureAnimations({ fx });
  const { playerPanel, playerArt, enemyPanel, enemyArt } = dom.resetPanels();
  const board = makeBoard();
  dom.elements.set('board', board);

  anim.heroStrike({ tile: { id: 'fire', type: 'attack' }, col: 0 });
  assert.ok(!playerArt.classList.contains('anim-lunge-hero'));
  assert.equal(fx.calls.bolt.length, 0, 'снаряд не летит');

  anim.enemyHit({ crit: true });
  assert.ok(enemyPanel.classList.contains('anim-crit-hit'), 'цветовая вспышка крита остаётся');
  assert.ok(!enemyArt.classList.contains('anim-knockback-crit'), 'отскок отключён');
  assert.equal(fx.calls.burst.length, 0, 'частицы не спавнятся');

  anim.playerHit({ amount: 4 });
  assert.ok(playerPanel.classList.contains('anim-hit'));
  assert.ok(!playerArt.classList.contains('anim-knockback-left'));

  anim.playerBlock({ amount: 5 });
  assert.ok(playerPanel.classList.contains('anim-block'));
  assert.ok(!playerArt.classList.contains('anim-guard'));

  anim.reflectStrike();
  assert.ok(playerPanel.classList.contains('anim-reflect'));
  assert.equal(fx.calls.bolt.length, 0);

  // Тряска экрана/доски в CSS отключена для reduced-motion
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const media = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(media, /\.fighter-art\[class\*="anim-"\]\s*\{\s*animation:\s*none/);
  assert.match(media, /#app\.shake-soft,\s*#app\.shake-hard,\s*\.board\.shake/);
});


test('HP-полоска: «призрак» потерянного здоровья тает с задержкой, reduced-motion отключает', async () => {
  const dom = setupDom();
  const anim = await loadAnim('hp-ghost');
  const bar = new El('div');
  const fill = new El('div');
  fill.closest = sel => (sel === '.hp-bar' ? bar : null);
  bar.appendChild(fill);
  let oldGhosts = [];
  bar.querySelectorAll = sel => (sel === '.hp-ghost' ? oldGhosts : []);

  assert.equal(anim.animateHpLoss(fill, 80, 50, 'player'), true);
  assert.ok(bar.classList.contains('hp-loss'), 'полоса коротко подсвечивается');
  const ghost = bar.children.find(c => String(c.className).includes('hp-ghost'));
  assert.ok(ghost, 'создан слой потерянного здоровья');
  assert.equal(ghost.className, 'hp-ghost player');
  assert.equal(ghost.style.width, '80%', 'призрак стоит на прежней ширине');
  assert.equal(bar.children.indexOf(ghost) < bar.children.indexOf(fill), true, 'призрак под основным заполнением');
  dom.flushRaf();
  assert.match(ghost.style.transition, /460ms/, 'призрак тает медленнее полосы');
  assert.match(ghost.style.transition, /130ms/, 'с задержкой, чтобы потеря HP читалась');
  assert.equal(ghost.style.width, '50%');
  dom.flushTimers();
  assert.equal(ghost.removed, true, 'призрак убран после анимации');

  // Повторный удар: старый призрак удаляется, новый создаётся
  const dom2 = setupDom();
  const anim2 = await loadAnim('hp-ghost-2');
  const bar2 = new El('div');
  const fill2 = new El('div');
  fill2.closest = sel => (sel === '.hp-bar' ? bar2 : null);
  bar2.appendChild(fill2);
  bar2.querySelectorAll = sel => (sel === '.hp-ghost' ? oldGhosts : []);
  assert.equal(anim2.animateHpLoss(fill2, 50, 30, 'enemy'), true);
  const oldG = bar2.children.find(c => String(c.className).includes('hp-ghost'));
  oldGhosts = [oldG];
  dom2.elements.clear();
  assert.equal(anim2.animateHpLoss(fill2, 30, 10, 'enemy'), true);
  assert.equal(oldG.removed, true, 'предыдущий призрак удалён перед новым');

  // reduced-motion: без ghost и вспышки полосы
  const domR = setupDom({ reduceMotion: true });
  void domR;
  const animR = await loadAnim('hp-ghost-reduce');
  assert.equal(animR.animateHpLoss(fill2, 30, 10, 'enemy'), false);
});

test('CSS анимаций: без конфликтов transform, без пружины, есть keyframes и reduced-motion', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../src/ui/animations.js', import.meta.url), 'utf8');

  // Ключевые keyframes на месте
  for (const name of ['heroLunge', 'enemyLunge', 'enemyKnock', 'enemyKnockCrit', 'heroKnock',
    'enemyDodge', 'enemyStunned', 'heroGuard', 'critFlash', 'blockFlash', 'reflectFlash', 'missFlash']) {
    assert.ok(css.includes(`@keyframes ${name}`), `есть @keyframes ${name}`);
  }
  // Вспышка плитки больше не двигает плитку (не спорит со скольжением)
  const tileFlash = css.slice(css.indexOf('@keyframes tileFlash'), css.indexOf('}', css.indexOf('@keyframes tileFlash')));
  assert.ok(!/transform\s*:/.test(tileFlash), 'tileFlash без transform');
  // Выпад/отскок — на .fighter-art, а не на панели с вспышкой
  assert.match(css, /\.fighter\.enemy \.fighter-art\.anim-knockback\s*\{/);
  assert.match(css, /\.fighter\.hero \.fighter-art\.anim-lunge-hero\s*\{/);
  assert.ok(!css.includes('.fighter.enemy.lunge'), 'старый lunge панели удалён');
  // Старая пружина с перехлёстом убрана
  assert.ok(!css.includes('cubic-bezier(0.28, 1.5'), 'нет пружины в CSS');
  assert.ok(!js.includes('cubic-bezier(0.28, 1.5'), 'нет пружины в animations.js');
  assert.ok(!css.includes('@keyframes popIn'), 'старый popIn с transform убран');
  // Скольжение: поле не кликается, reduced-motion отключает движение
  assert.match(css, /\.board\.is-animating\s*\{\s*pointer-events:\s*none;/);
  assert.match(css, /\.tile\.tile-sliding\s*\{\s*pointer-events:\s*none;/);
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));
  // HP-полоска
  assert.match(css, /\.hp-ghost\s*\{/);
  assert.match(css, /\.hp-fill\s*\{[^}]*transition:\s*width/);
});


test('частицы: в render.js есть лимит частиц/чисел и ограничение размера пачки', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/ui/render.js', import.meta.url), 'utf8');
  const partLimit = /const MAX_PARTS = (\d+)/.exec(src);
  const textLimit = /const MAX_TEXTS = (\d+)/.exec(src);
  assert.ok(partLimit && Number(partLimit[1]) > 0 && Number(partLimit[1]) <= 240, 'лимит частиц задан и разумно мал');
  assert.ok(textLimit && Number(textLimit[1]) > 0 && Number(textLimit[1]) <= 40, 'лимит всплывающих чисел задан');
  assert.match(src, /function pushPart\(p\)\s*\{\s*if \(parts\.length >= MAX_PARTS\)/, 'старые частицы вытесняются при переполнении');
  assert.match(src, /const n = Math\.min\(26,/, 'размер пачки искр ограничен');
  assert.match(src, /function bolt\(/, 'есть снаряд от плитки к цели');
  assert.match(src, /kind: 'bolt'/, 'снаряд летит по canvas-полотну');
  assert.match(src, /configureAnimations\(\{ fx \}\)/, 'animations.js получает canvas-FX');
  assert.match(src, /animateHpLoss\(fill, prev, pct, side\)/, 'HP-ghost вызывается при потере HP');
});



test('зарядка цепочки ↑+: событие при постановке плитки под верхнюю, росте цепочки и смене верхней', async () => {
  const { boostChargeEvents } = await import(new URL('../src/game/combat.js', import.meta.url).href);
  const sword = { id: 'sword', type: 'attack', power: 5 };
  const bow = { id: 'bow', type: 'attack', power: 3 };
  const arrow2 = { id: 'totem', type: 'boost', boost: 2, power: 0 };
  const crown5 = { id: 'crown', type: 'boost', boost: 5, power: 0 };
  const curse = { id: 'curse', type: 'curse', power: 0 };
  const grid = () => Array(16).fill(null);

  // 1) под меч (col 2) встала стрелка +2 — событие: заряд от +2 к мечу, на мече «+2»
  const before = grid(); before[2] = sword; before[8] = arrow2; // стрелка пока глубже
  const after = grid(); after[2] = sword; after[6] = arrow2;
  let ev = boostChargeEvents(before, after);
  assert.equal(ev.length, 1, 'постановка ↑+ под верхнюю плитку — событие есть');
  assert.equal(ev[0].col, 2);
  assert.deepEqual(ev[0].chain, [6]);
  assert.equal(ev[0].startIdx, 6, 'заряд стартует от новой плитки');
  assert.equal(ev[0].total, 2);
  assert.equal(ev[0].amplified, false);

  // 2) под стрелку +2 добавили корону +5: заряд летит от короны вверх к +2, затем к мечу
  const before2 = after;
  const after2 = grid(); after2[2] = sword; after2[6] = arrow2; after2[10] = crown5;
  ev = boostChargeEvents(before2, after2);
  assert.equal(ev.length, 1);
  assert.deepEqual(ev[0].chain, [6, 10], 'цепочка выросла до двух звеньев');
  assert.equal(ev[0].startIdx, 10, 'заряд стартует от самой глубокой новой плитки (короны)');
  assert.equal(ev[0].total, 7);

  // 3) сдвиг, не меняющий цепочку, — события нет
  ev = boostChargeEvents(after2, after2.slice());
  assert.equal(ev.length, 0);

  // 4) смена верхней плитки над готовой цепочкой — тоже событие (новая «склейка»)
  const before4 = grid(); before4[2] = bow; before4[6] = arrow2;
  const after4 = grid(); after4[2] = sword; after4[6] = arrow2;
  ev = boostChargeEvents(before4, after4);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].startIdx, 6, 'при смене верхней заряд идёт от низа цепочки');
  assert.equal(ev[0].total, 2);

  // 5) цепочка порвана (проклятие под верхней) — события нет
  const after5 = grid(); after5[2] = sword; after5[6] = curse;
  ev = boostChargeEvents(before, after5);
  assert.equal(ev.length, 0);

  // 6) без верхней плитки заряжать нечего
  const after6 = grid(); after6[6] = arrow2;
  ev = boostChargeEvents(grid(), after6);
  assert.equal(ev.length, 0);
});

test('зарядка цепочки ↑+: CSS-путь подсвечивает звенья и верхнюю, «+N», звуки по колбэкам', async () => {
  const dom = setupDom();
  const anim = await loadAnim('boost');
  const fx = spyFx();
  anim.configureAnimations({ fx });
  const board = makeBoard();
  dom.elements.set('board', board);

  const hops = [], done = [];
  const started = anim.boostCharge({
    col: 2, chain: [6, 10], startIdx: 10, total: 7,
    onHop: s => hops.push(s), onDone: () => done.push(1),
  });
  assert.equal(started, true);
  assert.ok(anim.ANIMATION_LIMITS.BOOST_HOP_MS > 0 && anim.ANIMATION_LIMITS.BOOST_HOP_MS <= 100, 'прыжок быстрый');

  // выполняем таймеры прибытия по одному: старт → +2 → верхняя
  const fireNext = () => {
    const t = dom.timers.find(x => !x.done);
    if (!t) return false;
    t.done = true; t.fn();
    return true;
  };
  assert.equal(fireNext(), true); // корона вспыхнула и отдала заряд
  assert.ok(board.children[10].classList.contains('boost-glow'), 'стартовая плитка вспыхнула');
  assert.equal(fireNext(), true); // заряд пришёл на +2
  assert.ok(board.children[6].classList.contains('boost-glow'), 'промежуточное звено вспыхнуло');
  assert.equal(fireNext(), true); // заряд врезался в меч
  assert.ok(board.children[2].classList.contains('boost-glow-top'), 'верхняя плитка получила панч');
  const fl = board.children[2].children.find(c => String(c.className).includes('fl-boost'));
  assert.ok(fl, 'флоатер «+N» в верхней плитке');
  assert.equal(fl.textContent, '+7');
  assert.deepEqual(hops, [0, 1], 'звук заряда растёт по звеньям: корона, затем +2');
  assert.equal(done.length, 1, 'финальный аккорд один');
  assert.equal(fx.calls.burst.length, 3, 'искры на каждом звене');
  assert.ok(fx.calls.burst[2].count > fx.calls.burst[0].count, 'финал заметнее звеньев');

  dom.flushTimers(); // снятие подсветки и флоатера
  assert.ok(!board.children[2].classList.contains('boost-glow-top'), 'подсветка снята');
  assert.equal(fl.removed, true, 'флоатер убран');
});

test('зарядка цепочки ↑+: prefers-reduced-motion — без анимации и звуков', async () => {
  const dom = setupDom({ reduceMotion: true });
  const anim = await loadAnim('boost-reduce');
  const fx = spyFx();
  anim.configureAnimations({ fx });
  const board = makeBoard();
  dom.elements.set('board', board);
  const hops = [], done = [];

  assert.equal(anim.boostCharge({
    col: 1, chain: [5], startIdx: 5, total: 2,
    onHop: s => hops.push(s), onDone: () => done.push(1),
  }), false);
  assert.equal(hops.length, 0);
  assert.equal(done.length, 0);
  assert.equal(fx.calls.burst.length, 0);
  assert.ok(!board.children[1].classList.contains('boost-glow-top'));
  assert.equal(dom.timers.length, 0, 'таймеры не планируются');
});

test('зарядка цепочки ↑+: стили на месте (CSS/AGENTS)', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.fx-boost-orb\s*\{/, 'орб заряда описан');
  assert.match(css, /\.fx-boost-beam\s*\{/, 'луч-связь описан');
  assert.match(css, /\.fl-boost\s*\{[^}]*color:\s*#ffd54a/, 'флоатер «+N» золотой');
  assert.match(css, /\.tile\.boost-glow-top\s*\{[^}]*animation:\s*boostTopPunch/, 'панч верхней плитки');
  assert.ok(css.includes('@keyframes boostTopPunch'));
  const media = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(media, /\.tile\.boost-glow-top\s*\{\s*animation:\s*none/, 'reduced-motion гасит панч');
});
