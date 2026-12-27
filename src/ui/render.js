import { isAdjacent, makeTile, tileDef, isUpgradable } from '../game/board.js';
import { inventoryDuration, goodGroup, firstShopSwapPromise } from '../game/shop.js';
import { ENEMIES } from '../data/enemies.js';
import { pinnedColumn, PIN_RESERVE, evolutionFor } from '../game/board.js';
import { RUNES, RUNE_STEPS, runePlan, colBoost as gridBoost, colBoostInfo as gridBoostInfo, colCurse as gridCurse, effectivePower, tileBasePower, forecastTurn, compassDeltas } from '../game/combat.js';
import { hintText as tutorialHintText } from '../game/tutorial.js';
import { NODE_TYPES, availableNodes } from '../game/map.js';
import {
  RUNE_LEVEL_GOLD, shopPrice, depthMarkup, smithPrice, rerollPrice, campfireHeal, CAMPFIRE_HEAL_RATIO, enemyRewardWithProgress,
  critChancePercent, ECHO_BONUS_BY_NEIGHBOR, HP_PER_REWARD_GOLD,
} from '../data/balance.js';
import { RARITIES } from '../data/tiles.js';
import { groupInfo } from '../data/shop-config.js';
import { skillById } from '../data/skills.js';
import { LORE_ORDER, LORE_MARKS, loreHas, loreCount, loreComplete, loreNextGoal } from '../game/lore.js';
import {
  MAX_SKILL_SLOTS, skillSlots, skillStatus, skillDesc, skillBlockedText, isValidSkillTarget, readySkillIds,
  skillAcquireState, skillBlockedBuyText,
} from '../game/skills.js';
import {
  configureAnimations, slideTiles, animateHpLoss, resetCombatAnimations,
  heroStrike, enemyLunge, enemyHit, enemyBlock, enemyDodge, enemyStunned, enemyMiss,
  playerHit, playerBlock, reflectStrike, playerBuff,
  floatNumber, skillCast, enemyDeathAnim, heroDeathAnim, victoryBurst,
  enemyEntranceAnim, screenShake, boardShake, boostCharge,
} from './animations.js';

let renderContext = null;
export function configureRender(context) { renderContext = context; }


/* ===== 1. Процедурные текстуры камня и пергамента через SVG feTurbulence ===== */
function installTextures() {
  const bricks = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="152" viewBox="0 0 256 152">
    <rect width="256" height="152" fill="#0e0b12"/>
    <rect x="0" y="0" width="124" height="34" rx="3" fill="#231c29"/><rect x="128" y="0" width="128" height="34" rx="3" fill="#1f1926"/>
    <rect x="-62" y="38" width="124" height="34" rx="3" fill="#1e1825"/><rect x="66" y="38" width="124" height="34" rx="3" fill="#261e2c"/><rect x="194" y="38" width="124" height="34" rx="3" fill="#1c1623"/>
    <rect x="0" y="76" width="124" height="34" rx="3" fill="#211a27"/><rect x="128" y="76" width="128" height="34" rx="3" fill="#1c1623"/>
    <rect x="-62" y="114" width="124" height="34" rx="3" fill="#251d2b"/><rect x="66" y="114" width="124" height="34" rx="3" fill="#1e1825"/><rect x="194" y="114" width="124" height="34" rx="3" fill="#221b28"/>
    <g fill="rgba(255,220,180,0.05)">
      <rect x="2" y="1" width="120" height="3"/><rect x="130" y="1" width="124" height="3"/>
      <rect x="68" y="39" width="120" height="3"/><rect x="0" y="77" width="120" height="3"/><rect x="130" y="77" width="124" height="3"/>
      <rect x="68" y="115" width="120" height="3"/>
    </g>
  </svg>`;
  const noise = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180">
    <filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>
    <rect width="180" height="180" filter="url(#n)" opacity="0.55"/>
  </svg>`;
  const paper = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160">
    <filter id="p"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 0.45  0 0 0 0 0.32  0 0 0 0 0.16  0 0 0 0.5 0"/></filter>
    <rect width="160" height="160" filter="url(#p)" opacity="0.5"/>
  </svg>`;
  const root = document.documentElement.style;
  root.setProperty('--tex-bricks', 'url("data:image/svg+xml,' + encodeURIComponent(bricks) + '")');
  root.setProperty('--tex-noise', 'url("data:image/svg+xml,' + encodeURIComponent(noise) + '")');
  root.setProperty('--tex-paper', 'url("data:image/svg+xml,' + encodeURIComponent(paper) + '")');
}

/* ===== 2. Значки плиток и факелов (SVG-символы строятся из матриц) ===== */
const jewelPalette = { w:'#f3ffff',d:'#6f91ad',b:'#43c6f4',k:'#3161e3',v:'#b865ff',g:'#f49f31',y:'#ffe579',l:'#c2ff72',p:'#2a1741',r:'#fc4650',x:'#121125' };
const PX_ART = {
  'tile-web': { w: 12, h: 12, pal: jewelPalette,
    rows: ["w....w.....w",".w..bwb...w.","..wwwdwwww..","..w.wdw..w..",".b.w.w.ww.b.","wwwdwwwwwwww",".b.w.w.ww.b.","..w.wdw..w..","..wwwdwwww..",".w..bwb...w.","w....w.....w",".....w......"] },
  'tile-sting': { w: 12, h: 12, pal: { ...jewelPalette, g:'#53c65f' },
    rows: ["..gggggg....",".glgglggg...","glggxgxggg..","glggggggpg..",".ggpxpppx...","...g..r.....","...gg..r..g.","....gg....lg",".gggggggggpg","gllgppppppg.",".pgggggggp..","..ppppppp..."] },
  'tile-prism': { w: 12, h: 12, pal: jewelPalette,
    rows: [".....ww.....","....wwwb....","...wwbbbk...","..wwbbbwkk..",".wwbbbbwkkk.","wwwwwwwwwwww",".bbbkbbkkkv.","..bbkbkkvv..","...bkkkvv...","....bkvv....",".....vv.....","............"] },
  'tile-scale': { w: 12, h: 12, pal: jewelPalette,
    rows: [".....yy.....","..yyyyyyyy..","yg...gg...gy",".g...gg...g.","g.g..gg..g.g","g.g..gg..g.g","yyyy.gg.yyyy",".gg..gg..gg.",".....gg.....","....gyyg....","...gggggg...","..yyyyyyyy.."] },
  'tile-plague': { w: 12, h: 12, pal: { ...jewelPalette, g:'#53c65f' },
    rows: ["..g..gl..g..","...gggggg...","..glggglgg..",".gggppggggg.","gggppppppglg",".ggprgprpgg.",".ggppppppgg.","glggpgpgpggg",".ggggggglgg.","..gggggggg..","...g.gl.g...","..g..g...g.."] },
  'tile-berserk': { w: 12, h: 12, pal: jewelPalette,
    rows: ["....rggr....",".r..ryyr..r.",".gr.ryyr.rg.",".gyyyyyyyyg.","..gggggggg..","...ryrryr...","..rwwrrwwr..","..rryyyyrr..","..grggggrg..","..g.grrg.g..","....grrg....",".....gg....."] },
  'tile-spikes': { w: 12, h: 12, pal: jewelPalette,
    rows: [".....w......","..w..wb..w..","..wb.wwb.wb.","w.wb.wddwwb.","wwbdwwddwbb.",".wbdddddddw.",".ddbbbbbbdbw","..bxxxxxxbb.",".bbdddddddb.",".dbbbbbbbbd.","..bxxxxxxb..","............"] },

  torch: { w: 12, h: 18,
    pal: { o:'#120c10', f:'#ff7a1a', F:'#ffb347', c:'#ffe9a0', m:'#6e6a78', M:'#a7a2b4',
           w:'#6b4426', W:'#8f5c33', y:'#ffd166' },
    rows: [
      '....f.......',
      '...fFf......',
      '..fFFcf.....',
      '..fFcccf....',
      '.fFFcccf....',
      '.fFFcccFf...',
      '.fFccccFf...',
      '.ffFccFFf...',
      '..ffFFFf....',
      '...ffff.....',
      '..omMMmo....',
      '..omMMmo....',
      '...ommo.....',
      '...oWWo.....',
      '...owwo.....',
      '...owwo.....',
      '...owwo.....',
      '..oowwoo....'
    ] },
  /* Пиксель-иконки плиток, у которых нет спрайта в тайлсетах и нет надёжного эмодзи:
     «Капкан» (🪤) и «Эхо» (🪃) — это Emoji 13.0, в старых шрифтах Windows их нет и вместо
     значка рисовался пустой квадратик. Ключ 'tile-<id>' → символ #sp-tile-<id>. */
  'tile-snare': { w: 12, h: 12,
    pal: { o:'#1a1210', M:'#cdd5df', m:'#8f98a4', d:'#4a5560' },
    rows: [
      '............',
      '..oo....oo..',
      '.oMMo..oMMo.',
      '.oMmo..omMo.',
      'ooMmooooMmoo',
      'oMMMmMMmMMMo',
      'oMmMmmmmMmMo',
      'oMMMmMMmMMMo',
      'ooMmooooMmoo',
      '.oMmo..omMo.',
      '.oMMo..oMMo.',
      '..oo....oo..'
    ] },
  'tile-echo': { w: 12, h: 12,
    pal: { o:'#2a1a08', M:'#ffd166', m:'#d9a13a' },
    rows: [
      '............',
      '.ooo........',
      'oMMMo.......',
      'oMMmmo......',
      '.oMmmmoo....',
      '..oMmmmMo...',
      '...ooMmmmo..',
      '.....oMmmmo.',
      '......oommo.',
      '........ooo.',
      '............',
      '............'
    ] },
  /* «Сундук» и «Травы» (P1.3): локальные пиксель-иконки 12×12 в общей рамке и масштабе оружия */
  'tile-chest': { w: 12, h: 12,
    pal: { o:'#2a1a0a', B:'#a06a2c', b:'#7a4a1c', k:'#f2b43a', K:'#fff0b8' },
    rows: [
      '............',
      '.oooooooooo.',
      'oBBBBBBBBBBo',
      'oBbbbbbbbbBo',
      'oBBBBkkBBBBo',
      'oooooooooooo',
      'oBbbbbbbbbBo',
      'oBbkkkkkkbBo',
      'oBbkkKkkkbBo',
      'oBbkkkkkkbBo',
      'oBBBBBBBBBBo',
      '.oooooooooo.'
    ] },
  'tile-herb': { w: 12, h: 12,
    pal: { g:'#1f5c2c', G:'#5fd46a', b:'#8a5c36' },
    rows: [
      '............',
      '.......gg...',
      '......gGGg..',
      '.....gGGGGg.',
      '....gGGGGGg.',
      '.....gGGGg..',
      '..gg..gGg...',
      '.gGGg.gGg...',
      'gGGGGggGg...',
      '.gGGGgGg....',
      '..gg.gGg....',
      '.....gb.....'
    ] }
};
/* Есть ли у плитки локальная пиксель-иконка (рисуется через tileGlyphHtml в общей рамке). */
function tileHasPxArt(id) { return !!PX_ART['tile-' + id]; }

/* Матрица символов -> SVG <symbol> (горизонтальные серии пикселей склеиваются в один path) */
function pxBuildSymbol(id, def) {
  const paths = {};
  def.rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === '.' || ch === ' ') { x++; continue; }
      let x2 = x;
      while (x2 < row.length && row[x2] === ch) x2++;
      (paths[ch] = paths[ch] || []).push('M' + x + ' ' + y + 'h' + (x2 - x) + 'v1h-' + (x2 - x) + 'z');
      x = x2;
    }
  });
  let inner = '';
  for (const ch in paths) inner += '<path fill="' + (def.pal[ch] || '#ff00ff') + '" d="' + paths[ch].join('') + '"/>';
  return '<symbol id="' + id + '" viewBox="0 0 ' + def.w + ' ' + def.h + '" shape-rendering="crispEdges">' + inner + '</symbol>';
}
function registerSprites() {
  const defs = document.getElementById('sp-defs');
  for (const id in PX_ART) defs.insertAdjacentHTML('beforeend', pxBuildSymbol('sp-' + id, PX_ART[id]));
}

/* Руны вокруг каменной рамы */
function fillRunes() {
  const seqTop = [0, 2, 4, 1, 5, 3, 0, 4, 2, 5];
  const seqBottom = [3, 5, 1, 4, 0, 2, 5, 1, 3, 0];
  const seqSide = [1, 4, 2, 5, 0];
  const mk = arr => arr.map(r =>
    '<svg class="rune" viewBox="0 0 16 16" aria-hidden="true"><use href="#rune-' + r + '"></use></svg>'
  ).join('');
  document.querySelectorAll('.rune-row.top').forEach(el => { el.innerHTML = mk(seqTop); });
  document.querySelectorAll('.rune-row.bottom').forEach(el => { el.innerHTML = mk(seqBottom); });
  document.querySelectorAll('.rune-col.left').forEach(el => { el.innerHTML = mk(seqSide); });
  document.querySelectorAll('.rune-col.right').forEach(el => { el.innerHTML = mk(seqSide.slice().reverse()); });
}

/* ===== 3. Тайлсеты плиток: единая конфигурация маппинга =====
   Каждый лист — сетка 4×4 ячеек по 60px со смещением 8px (последний ряд пустой).
   Чтобы поправить пути/координаты — меняйте только TILE_SHEETS и TILE_SPRITES:
     TILE_SPRITES[id] = [имя листа, колонка (0..3), строка (0..2)]                    */
const TILE_SHEETS = {
  tile:  { src: 'tile.png',  size: 256, cols: 4, rows: 3, ox: 8, oy: 8, cell: 60 }, // МЕЧ ТОПОР ОГОНЬ ЯД / КИНЖАЛ МЕТЕОР РУНЫ СИЛА / ТОТЕМ ХИЛ ЗЕЛЬЕ ЩИТ
  tile2: { src: 'tile2.png', size: 256, cols: 4, rows: 3, ox: 8, oy: 8, cell: 60 }, // БОМБА ЛЁД КЛЫК ХАОС / МЯСО ЗВЕЗДА МОЛОТ АРБАЛЕТ / ПРОКЛЯТ ЗЕРКАЛО КОРОНА ПУСТО
};
const TILE_SPRITES = {
  sword:  ['tile', 0, 0], axe:    ['tile', 1, 0], fire:   ['tile', 2, 0], poison: ['tile', 3, 0],
  dagger: ['tile', 0, 1], meteor: ['tile', 1, 1], runes:  ['tile', 2, 1], power:  ['tile', 3, 1],
  totem:  ['tile', 0, 2], heal:   ['tile', 1, 2], potion: ['tile', 2, 2], shield: ['tile', 3, 2],
  bomb:   ['tile2', 0, 0], ice:   ['tile2', 1, 0], fang:  ['tile2', 2, 0], chaos:  ['tile2', 3, 0],
  meat:   ['tile2', 0, 1], star:  ['tile2', 1, 1], hammer:['tile2', 2, 1], xbow:   ['tile2', 3, 1],
  curse:  ['tile2', 0, 2], mirror:['tile2', 1, 2], crown: ['tile2', 2, 2],
  __empty:['tile2', 3, 2] // ячейка «ПУСТО» для пустого слота
};
/* CSS-стиль фона для плитки: вычисляет background-size/position из координат ячейки */
function tileSpriteStyle(id) {
  const map = TILE_SPRITES[id];
  if (!map) return '';
  const sh = TILE_SHEETS[map[0]];
  if (!sh) return '';
  const cell = sh.cell || 60;
  const zoom = (sh.size / cell) * 100;         // размер листа в % от размера плитки
  const denom = sh.size - cell;
  const sx = (sh.ox || 0) + map[1] * cell;
  const sy = (sh.oy || 0) + map[2] * cell;
  const px = (sx * 100 / denom).toFixed(4);
  const py = (sy * 100 / denom).toFixed(4);
  return "background-image:url('" + sh.src + "');background-size:" + zoom.toFixed(4) + "% " + zoom.toFixed(4) + "%;background-position:" + px + "% " + py + "%";
}
/* Лицо плитки для тех, у кого нет спрайта в тайлсетах: пиксель-иконка (если есть —
   «Капкан», «Эхо»), иначе эмодзи-заглушка. Используется и на поле, и в мини-плитках,
   и в карточке трофея, чтобы значок везде выглядел одинаково. */
function tileGlyphHtml(id, def) {
  const px = PX_ART['tile-' + id];
  if (px) {
    return `<span class="tile-px"><svg viewBox="0 0 ${px.w} ${px.h}" shape-rendering="crispEdges" aria-hidden="true">` +
      `<use href="#sp-tile-${id}"></use></svg></span>`;
  }
  return `<span class="tile-emoji">${def && def.icon ? def.icon : '❔'}</span>`;
}

/* ===== 4. Иконки интерфейса вместо системных эмодзи ===== */
function ico(name) {
  return '<svg class="ico" aria-hidden="true"><use href="#ic-' + name + '"></use></svg>';
}
/* Карта «эмодзи из текстов/данных -> пиксельная иконка». Правится свободно. */
const EMOJI_ICON = [
  ['⚔️', 'sword'], ['🗡️', 'sword'], ['🗡', 'sword'], ['🛡️', 'shield'], ['🛡', 'shield'],
  ['❤️', 'heart'], ['❤', 'heart'], ['💚', 'heal'], ['☠️', 'skull'], ['☠', 'skull'], ['💀', 'skull'],
  ['❄️', 'snow'], ['❄', 'snow'], ['🔥', 'flame'], ['🪓', 'axe'], ['🔁', 'swap'], ['🔄', 'restart'],
  ['🔀', 'swap'], ['⏳', 'hourglass'], ['🎒', 'backpack'], ['🧪', 'potion'], ['⚗️', 'potion'], ['⚗', 'potion'],
  ['👑', 'crown'], ['⭐', 'star'], ['✨', 'star'], ['🎉', 'star'], ['🪞', 'mirror'], ['🧨', 'bomb'],
  ['💥', 'crit'], ['🍖', 'meat'], ['🎲', 'dice'], ['🩸', 'blood'], ['☄️', 'meteor'], ['☄', 'meteor'],
  ['🔮', 'gem'], ['💪', 'fist'], ['🗿', 'totem'], ['🏹', 'bow'], ['🔨', 'hammer'], ['🛠', 'hammer'],
  ['🍀', 'clover'], ['🧿', 'gem'], ['👹', 'skull'], ['🧟', 'skull'], ['🕷️', 'skull'], ['🕷', 'skull'],
  ['🦇', 'skull'], ['🧙', 'skull'], ['🐉', 'skull'], ['👻', 'skull'], ['🏆', 'trophy'],
  ['🪙', 'coin'], ['💰', 'coin'], ['🏪', 'bag'], ['🔊', 'sound-on'], ['🔇', 'sound-off'],
  ['⬜', 'empty'], ['🧤', 'swap'], ['🛒', 'coin'], ['😕', 'shrug'], ['🎮', 'swap'], ['👆', 'swap'],
  ['🎯', 'target'], ['🪖', 'helmet'], ['🪶', 'feather'], ['📣', 'share'], ['📤', 'share'],
  ['🐍', 'snake'], ['🕸️', 'web'], ['🕸', 'web'], ['🌿', 'leaf'], ['💡', 'star']
];
function svgify(html) {
  if (html == null) return '';
  let s = String(html);
  for (let i = 0; i < EMOJI_ICON.length; i++) {
    const em = EMOJI_ICON[i][0];
    if (s.indexOf(em) !== -1) s = s.split(em).join(ico(EMOJI_ICON[i][1]));
  }
  return s.replace(/\uFE0F/g, '');
}

/* ===== 5. Запуск визуального движка ===== */
installTextures();
registerSprites();
fillRunes();

function enemyIntro() {
  const { state, run } = renderContext;
  return `⚔️ Бой ${run.wins + 1}: ${state.enemy.icon} ${state.enemy.name} — HP ${state.enemy.hp}, атака ${state.enemy.atk}, награда ${state.enemy.reward}🪙` +
    (state.enemy.traitDesc ? ` (${state.enemy.traitDesc})` : '');
}

function addLog(msg, cls) {
  const log = document.getElementById('log');
  const div = document.createElement('div');
  if (cls) div.className = cls;
  div.innerHTML = svgify(msg); // эмодзи в журнале заменяются на пиксельные SVG-иконки
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

// ===== Звук (Web Audio API, без файлов): скрежет камня, звон металла, магия =====
let audioCtx = null;
let noiseBuf = null;
function audio() {
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
function tone(freq, dur, type, vol, slide, when) {
  const c = audio();
  const t0 = c.currentTime + (when || 0);
  const o = c.createOscillator(), g = c.createGain();
  o.type = type || 'square';
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(vol || 0.06, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(c.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
function noise(dur, vol, f0, f1, q, type, when) {
  const c = audio();
  const t0 = c.currentTime + (when || 0);
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 1.2), c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = c.createBufferSource(); src.buffer = noiseBuf;
  const flt = c.createBiquadFilter(); flt.type = type || 'bandpass'; flt.Q.value = q || 0.8;
  flt.frequency.setValueAtTime(f0, t0);
  if (f1 && f1 !== f0) flt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t0 + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(vol || 0.05, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(flt); flt.connect(g); g.connect(c.destination);
  src.start(t0); src.stop(t0 + dur + 0.02);
}
/* Металлический/магический звон: тон + негармонические обертоны */
function bell(freq, dur, vol, when) {
  [1, 2.76, 5.4, 8.93].forEach((k, i) => {
    tone(freq * k, dur * (1 - i * 0.16), 'sine', vol / (1 + i * 1.6), 0, (when || 0) + i * 0.004);
  });
}
function sfx(name, arg) {
  if (!renderContext.meta.sound) return;
  try {
    audio();
    // arg.delay — сдвиг звука в секундах (акцент крита идёт вместе с появлением числа)
    const critWhen = arg && typeof arg.delay === 'number' ? Math.max(0, arg.delay) : 0;
    switch (name) {
      case 'move': // глухой скрежет камня по камню
        noise(0.11, 0.09, 620, 180, 1.1, 'bandpass');
        tone(86, 0.09, 'sine', 0.07, -30);
        break;
      case 'swap': // два скрежета + звон
        noise(0.1, 0.08, 700, 220, 1.1, 'bandpass');
        noise(0.12, 0.09, 500, 160, 1.1, 'bandpass', 0.09);
        bell(660, 0.16, 0.05, 0.16);
        break;
      case 'hit': // тяжёлый удар + звон металла
        noise(0.16, 0.16, 900, 140, 0.7, 'lowpass');
        tone(130, 0.16, 'sawtooth', 0.08, -70);
        bell(520, 0.18, 0.05);
        break;
      case 'crit':
        // Акцент крита синхронизируется с числом: DOM-флоатер (GSAP) раскрывается ~0.1 с,
        // поэтому звук можно поставить на тот же момент; в CSS/canvas-пути задержки нет.
        noise(0.22, 0.2, 1400, 160, 0.6, 'lowpass', critWhen);
        tone(90, 0.24, 'sawtooth', 0.1, -40, critWhen);
        bell(880, 0.34, 0.09, critWhen);
        bell(1174, 0.26, 0.06, critWhen + 0.05);
        break;
      case 'miss':
        noise(0.18, 0.06, 400, 1400, 2, 'bandpass');
        break;
      case 'heal':
        tone(523.25, 0.16, 'sine', 0.06);
        tone(659.25, 0.16, 'sine', 0.055, 0, 0.07);
        tone(783.99, 0.22, 'sine', 0.055, 0, 0.14);
        break;
      case 'block':
        bell(300, 0.2, 0.07);
        noise(0.06, 0.06, 2400, 1200, 1.2, 'bandpass');
        break;
      case 'reflect':
        bell(988, 0.26, 0.06);
        bell(1319, 0.3, 0.05, 0.08);
        break;
      case 'poison':
        tone(190, 0.22, 'sine', 0.06, -70);
        tone(150, 0.16, 'sine', 0.05, -40, 0.1);
        break;
      case 'ice':
        noise(0.18, 0.05, 3200, 900, 1.4, 'bandpass');
        bell(1568, 0.24, 0.045);
        break;
      case 'coin':
        bell(1318, 0.14, 0.06);
        bell(1976, 0.18, 0.05, 0.07);
        break;
      case 'smith': // молот по наковальне: двойной металлический удар
        noise(0.07, 0.14, 2600, 700, 1.2, 'bandpass');
        bell(1180, 0.22, 0.055);
        bell(1570, 0.18, 0.04, 0.035);
        noise(0.05, 0.1, 2200, 600, 1.2, 'bandpass', 0.11);
        break;
      case 'win':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          tone(f, 0.22, 'square', 0.05, 0, i * 0.12);
          bell(f, 0.3, 0.04, i * 0.12);
        });
        break;
      case 'lose':
        [392, 311.1, 233.1, 155.6].forEach((f, i) => tone(f, 0.26, 'sawtooth', 0.055, -20, i * 0.16));
        noise(0.6, 0.05, 300, 80, 0.6, 'lowpass', 0.1);
        break;
      case 'enemy':
        noise(0.2, 0.1, 300, 120, 0.7, 'lowpass');
        tone(98, 0.22, 'sawtooth', 0.07, 24);
        break;
      case 'turnEnd': // магический звон в конце хода
        bell(523.25, 0.5, 0.05);
        bell(783.99, 0.45, 0.04, 0.07);
        noise(0.35, 0.03, 2400, 5200, 1.6, 'bandpass', 0.02);
        break;
      case 'boost-charge': { // подъём заряда по звену цепочки ↑+: восходящий блип, выше с каждым звеном
        const step = arg && typeof arg.step === 'number' ? Math.max(0, arg.step) : 0;
        tone(500 + step * 170, 0.09, 'square', 0.045, 150);
        break;
      }
      case 'boost-done': // «заряжено»: звон-аккорд + искра
        bell(880, 0.3, 0.06);
        bell(1174, 0.26, 0.05, 0.06);
        tone(1318, 0.16, 'triangle', 0.04, 0, 0.11);
        noise(0.16, 0.03, 2800, 5200, 1.6, 'bandpass', 0.02);
        break;
    }
  } catch (e) {}
}

// ===== Канвас-эффекты: искры факелов, пыль, всплывающие числа =====
const fx = (() => {
  const canvas = document.getElementById('fxCanvas');
  const ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  if (!ctx) return { text() {}, burst() {}, dust() {}, dustRect() {}, bolt() {}, resize() {} };
  const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  let W = 0, H = 0, DPR = 1, last = 0, emberTimer = 0;
  let running = false;
  let torches = []; // видимые факелы и их прямоугольники (кэш до resize)
  const parts = [], texts = [];
  // Ограничение частиц: эффекты не должны копить тысячи точек и тормозить кадр.
  const MAX_PARTS = 200;
  const MAX_TEXTS = 24;
  function pushPart(p) {
    if (parts.length >= MAX_PARTS) parts.shift();
    parts.push(p);
  }
  function pushText(t) {
    if (texts.length >= MAX_TEXTS) texts.shift();
    texts.push(t);
  }
  const rand = (a, b) => a + Math.random() * (b - a);

  // Прямоугольники факелов не пересчитываем на каждую искру: только при старте и resize.
  function refreshTorches() {
    torches = [];
    const list = document.querySelectorAll ? document.querySelectorAll('.torch') : null;
    if (!list || !list.forEach) return;
    list.forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.bottom > -20 && r.top < H + 20) torches.push(r);
    });
  }

  const canEmitEmbers = () => !reduce && torches.length > 0;
  const needsFrame = () => parts.length > 0 || texts.length > 0 || canEmitEmbers();

  function ensureRunning() {
    if (running) return;
    running = true;
    last = 0; // после простоя не считаем огромный dt
    requestAnimationFrame(tick);
  }

  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.imageSmoothingEnabled = false;
    refreshTorches();
    if (needsFrame()) ensureRunning();
  }
  window.addEventListener('resize', resize);

  function addEmber() {
    if (!torches.length) return;
    const r = torches[Math.floor(Math.random() * torches.length)];
    if (r.width === 0 || r.bottom < -20 || r.top > H + 20) return;
    pushPart({
      x: r.left + r.width * 0.5 + rand(-6, 6),
      y: r.top + r.height * 0.3 + rand(-6, 6),
      vx: rand(-9, 9), vy: rand(-26, -12), g: rand(-8, -3),
      life: 0, max: rand(1.6, 3.2), size: Math.random() < 0.3 ? 3 : 2,
      color: Math.random() < 0.5 ? '#ffb347' : (Math.random() < 0.5 ? '#ff7a1a' : '#ffe08a'),
      kind: 'ember'
    });
  }
  function burst(x, y, colors, count, speed) {
    const n = Math.min(26, Math.max(0, count || 0));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rand(speed * 0.3, speed);
      pushPart({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * 0.35,
        g: 220, life: 0, max: rand(0.35, 0.75), size: Math.random() < 0.4 ? 3 : 2,
        color: colors[Math.floor(Math.random() * colors.length)], kind: 'spark'
      });
    }
    ensureRunning();
  }
  function dust(x, y, count) {
    const n = Math.min(18, Math.max(0, count || 8));
    for (let i = 0; i < n; i++) {
      pushPart({
        x: x + rand(-14, 14), y: y + rand(-8, 8),
        vx: rand(-22, 22), vy: rand(-18, 3), g: 40,
        life: 0, max: rand(0.4, 0.8), size: Math.random() < 0.5 ? 3 : 2,
        color: Math.random() < 0.5 ? '#6b5c50' : '#8a7a66', kind: 'dust'
      });
    }
    ensureRunning();
  }
  function dustRect(r, count) { dust(r.left + r.width / 2, r.top + r.height - 4, count || 8); }
  /* Снаряд/удар от плитки к цели: летит по отрезку, оставляет пиксельный шлейф,
     по прибытии вызывает impact() (вспышка/частицы попадания). */
  function bolt(x0, y0, x1, y1, opts) {
    const o = opts || {};
    if (reduce) { if (typeof o.impact === 'function') o.impact(); return; }
    pushPart({
      kind: 'bolt', x: x0, y: y0, x0, y0, x1, y1,
      vx: 0, vy: 0, g: 0, life: 0, max: Math.max(40, o.duration || 110) / 1000,
      size: o.size || 4, color: o.color || '#ffd166', color2: o.color2 || o.color || '#fff0b8',
      impact: typeof o.impact === 'function' ? o.impact : null, trail: 0
    });
    ensureRunning();
  }
  function text(x, y, str, opts) {
    const o = opts || {};
    pushText({
      x: Math.max(42, Math.min(W - 42, x)), y: Math.max(34, y),
      text: String(str), color: o.color || '#ff8a8a', size: o.size || 20,
      life: 0, max: o.life || 1.05, vy: o.big ? -46 : -38, vx: rand(-8, 8)
    });
    ensureRunning();
  }
  function tick(ts) {
    if (!last) last = ts;
    const dt = Math.min(0.05, (ts - last) / 1000);
    last = ts;
    ctx.clearRect(0, 0, W, H);
    let drew = false;

    if (!reduce) {
      emberTimer -= dt;
      if (emberTimer <= 0) { emberTimer = rand(0.08, 0.22); addEmber(); }
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (p.kind === 'bolt') {
        // Снаряд от плитки к цели: пиксельный шлейф и вспышка по прибытии.
        p.life += dt;
        const k = Math.min(1, p.life / p.max);
        const t = 1 - Math.pow(1 - k, 2);
        const x = p.x0 + (p.x1 - p.x0) * t;
        const y = p.y0 + (p.y1 - p.y0) * t;
        for (let j = 3; j >= 0; j--) {
          const tt = Math.max(0, t - j * 0.07);
          const px = p.x0 + (p.x1 - p.x0) * tt;
          const py = p.y0 + (p.y1 - p.y0) * tt;
          const sz = Math.max(1, Math.round(p.size * (j === 0 ? 1 : 0.65 - j * 0.12)));
          ctx.globalAlpha = j === 0 ? 1 : Math.max(0.12, 0.55 - j * 0.12);
          ctx.fillStyle = j === 0 ? p.color : p.color2;
          ctx.fillRect(Math.round(px - sz / 2), Math.round(py - sz / 2), sz, sz);
        }
        ctx.globalAlpha = 1;
        drew = true;
        if (k >= 1) {
          parts.splice(i, 1);
          if (p.impact) p.impact();
        }
        continue;
      }
      p.life += dt;
      if (p.life >= p.max) { parts.splice(i, 1); continue; }
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'ember') p.x += Math.sin((p.life + p.y * 0.02) * 4) * 10 * dt;
      const k = 1 - p.life / p.max;
      ctx.globalAlpha = Math.max(0, Math.min(1, k * 1.4));
      ctx.fillStyle = p.color;
      const s = p.kind === 'ember' ? p.size : Math.max(1, Math.round(p.size * (0.5 + k * 0.5)));
      ctx.fillRect(Math.round(p.x), Math.round(p.y), s, s);
      drew = true;
    }
    ctx.globalAlpha = 1;

    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i];
      t.life += dt;
      if (t.life >= t.max) { texts.splice(i, 1); continue; }
      const k = t.life / t.max;
      t.y += t.vy * dt;
      t.x += t.vx * dt;
      const pop = k < 0.14 ? 0.6 + (k / 0.14) * 0.55 : 1.08 - Math.min(1, (k - 0.14) / 0.2) * 0.08;
      const alpha = k < 0.7 ? 1 : Math.max(0, 1 - (k - 0.7) / 0.3);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(Math.round(t.x), Math.round(t.y));
      ctx.scale(pop, pop);
      ctx.font = '400 ' + t.size + 'px "Press Start 2P", "Rubik", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(14, 9, 14, 0.92)';
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
      drew = true;
    }
    if (needsFrame()) { requestAnimationFrame(tick); return; }
    running = false; // нечего рисовать (и искры не нужны) — не крутим цикл вхолостую
    if (drew) ctx.clearRect(0, 0, W, H);
  }
  resize();
  if (needsFrame()) ensureRunning();
  return { text, burst, dust, dustRect, bolt, resize };
})();
// Анимации боя (src/ui/animations.js) получают canvas-FX для снарядов и частиц.
configureAnimations({ fx });

// ===== Всплывающие числа (canvas) и вспышки =====
const FLOAT_STYLE = {
  'fl-dmg':    { color: '#ff8c8c', size: 15, burst: ['#ff7a6a', '#ffb0a0', '#ffd166'] },
  'fl-crit':   { color: '#ffe066', size: 22, burst: ['#ffe066', '#ffb030', '#fff0b8', '#ff7a3a'], big: true },
  'fl-heal':   { color: '#7dffb8', size: 15, burst: ['#6bffb0', '#b9ffd9', '#2fbf6b'] },
  'fl-miss':   { color: '#cfc8b8', size: 13, burst: [] },
  'fl-poison': { color: '#d4ff7a', size: 15, burst: ['#c9ff4f', '#86b52a'] },
  'fl-gold':   { color: '#ffd166', size: 16, burst: ['#ffd166', '#ffb030', '#fff0b8'] },
  'fl-block':  { color: '#9fc8ff', size: 15, burst: ['#9fc8ff', '#d6e9ff', '#5a86c9'] },
  'fl-ice':    { color: '#8fe9f5', size: 15, burst: ['#8fe9f5', '#d6fbff'] },
  'fl-stun':   { color: '#ffe08a', size: 16, burst: ['#ffe08a', '#fff2bd', '#e0a83a'] }, // оглушение — жёлтый, как бирка «Оглушён»
  'fl-reflect': { color: '#c9b3ff', size: 15, burst: ['#c9b3ff', '#e8dcff'] },          // зеркало — сиреневое
  'fl-debuff': { color: '#b06aff', size: 15, burst: ['#b06aff', '#d9b6ff'] },           // сглаз/проклятие — фиолетовое
  'fl-forge':  { color: '#ffd166', size: 17, burst: ['#ffd166', '#ffb030', '#fff0b8'] } // заточка кузнеца
};
function floatText(text) {
  return String(text)
    .replace(/❤️|❤|💚/g, ' HP')
    .replace(/🪙/g, ' золота')
    .replace(/🛡️?/g, ' блока')
    .replace(/☠️?/g, 'ЯД')
    .replace(/❄️?/g, 'ЛЁД')
    .replace(/🪞/g, 'ОТРАЖЕНИЕ')
    .replace(/💀/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function floater(panelId, text, cls) {
  const el = document.getElementById(panelId);
  if (!el) return false;
  const st = FLOAT_STYLE[cls] || FLOAT_STYLE['fl-dmg'];
  const label = floatText(text);
  /* GSAP-путь: DOM-флоатер — чётче канваса, со своей вспышкой частиц/тряской */
  if (floatNumber(panelId, label, cls)) return true; // true — число рисует DOM-флоатер
  const r = el.getBoundingClientRect();
  const x = r.left + r.width * (0.35 + Math.random() * 0.3);
  const y = r.top + r.height * 0.32;
  fx.text(x, y, label, { color: st.color, size: st.size, big: st.big });
  if (st.burst && st.burst.length) fx.burst(x, y + 6, st.burst, cls === 'fl-crit' ? 26 : 10, cls === 'fl-crit' ? 210 : 120);
  const num = parseInt(label.replace(/[^0-9]/g, ''), 10) || 0;
  if (cls === 'fl-crit') shakeScreen(2);
  else if ((cls === 'fl-dmg' || cls === 'fl-poison') && num >= 8) shakeScreen(1);
  return false;
}
let shakeTimer = null;
function shakeScreen(power) {
  if (screenShake(power)) return; // GSAP-тряска экрана (вендоренный gsap.min.js)
  const app = document.getElementById('app');
  if (!app) return;
  app.classList.remove('shake-soft', 'shake-hard');
  void app.offsetWidth;
  app.classList.add(power >= 2 ? 'shake-hard' : 'shake-soft');
  clearTimeout(shakeTimer);
  shakeTimer = setTimeout(() => app.classList.remove('shake-soft', 'shake-hard'), 460);
}
function flash(panelId, cls) {
  const el = document.getElementById(panelId);
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), 500);
}

function shakeBoard() {
  if (boardShake(1)) { screenShake(1); return; } // GSAP-тряска поля, иначе CSS-класс .shake
  const b = document.getElementById('board');
  b.classList.remove('shake');
  void b.offsetWidth;
  b.classList.add('shake');
  shakeScreen(1); // тряска всего экрана при сильном ударе
}

function formatForecastNumber(value) {
  const rounded = Math.round(value * 10) / 10;
  return Math.abs(rounded - Math.round(rounded)) < 1e-9 ? String(Math.round(rounded)) : rounded.toFixed(1);
}

function formatDamageRange(metric) {
  if (metric.min === metric.max) return formatForecastNumber(metric.min);
  return `${formatForecastNumber(metric.min)}–${formatForecastNumber(metric.max)}`;
}

function formatExpectedMetric(metric) {
  const rounded = Math.round(metric.expected * 10) / 10;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-9) return String(Math.round(rounded));
  return `≈ ${rounded.toFixed(1)}`;
}

function formatChance(chance) {
  return Math.round(chance * 100) + '%';
}

// Русские формы множественного числа: plural(2, 'ход', 'хода', 'ходов') → 'хода'
function plural(n, one, few, many) {
  const abs = Math.abs(n) % 100, last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}
function turnsWord(n) { return plural(n, 'ход', 'хода', 'ходов'); }

/* ===== Дельта сводки: «было → стало» на 1,5 с после успешного действия (P0.2) =====
   Сравниваются только строки урона, лечения, блока и входящего урона — тем же смыслом
   величин и той же точностью, что и сама сводка (formatExpectedMetric / formatForecastNumber).
   Новый результат вытесняет предыдущий; старый таймер не стирает новый (токен). */
const DELTA_MS = 1500;
const DELTA_ROWS = [
  { id: 'deltaDmg', rowId: 'rowDmg', value: f => f.totals.damage.expected, fmt: v => formatExpectedMetric({ expected: v }) },
  { id: 'deltaHeal', rowId: 'rowHeal', value: f => f.totals.heal, fmt: formatForecastNumber },
  { id: 'deltaBlock', rowId: 'rowBlock', value: f => f.totals.block, fmt: formatForecastNumber },
  { id: 'deltaIncoming', rowId: 'rowIncoming', value: f => f.totals.incomingLoss, fmt: formatForecastNumber },
];
const deltaState = { token: 0, timer: null };
let lastForecastDelta = null; // последний показанный результат (для тестов и отладки)

function round10(v) { return Math.round((Number(v) || 0) * 10) / 10; } // округление до десятых (для справок)

// Лечение реально ограничено полным HP: лечащая плитка в верхнем ряду есть, но запас HP = 0.
function healCappedByFullHp(forecast) {
  if (!forecast || !Array.isArray(forecast.tiles)) return false;
  return forecast.tiles.some(tf => {
    const top = tf.tile;
    if (!top || (top.type !== 'heal' && top.type !== 'cleanse')) return false;
    const h = tf.heal;
    return !!h && h.effective > 1e-9 && h.actual <= 1e-9;
  });
}

function clearForecastDelta() {
  deltaState.token += 1;
  if (deltaState.timer !== null) {
    clearTimeout(deltaState.timer);
    deltaState.timer = null;
  }
  lastForecastDelta = null;
  DELTA_ROWS.forEach(row => {
    const el = document.getElementById(row.id);
    if (el) {
      el.textContent = '';
      if (el.classList) el.classList.remove('stat-delta-on');
    }
    const rowEl = document.getElementById(row.rowId);
    if (rowEl && rowEl.classList) rowEl.classList.remove('has-delta');
  });
}

function showForecastDelta(before, after) {
  if (!before || !after) return;
  clearForecastDelta(); // новый результат вытесняет предыдущий
  const token = deltaState.token;
  const shown = {};
  DELTA_ROWS.forEach(row => {
    const el = document.getElementById(row.id);
    const rowEl = document.getElementById(row.rowId);
    const prev = row.value(before);
    const next = row.value(after);
    const prevText = row.fmt(prev);
    const nextText = row.fmt(next);
    let text = '';
    // Сравниваем именно то, что видит игрок (отформатированные значения): если округление
    // совпало, «10.4 → 10.4» не показываем.
    if (prevText !== nextText) {
      text = `${prevText} → ${nextText}`;
    } else if (row.id === 'deltaHeal' && healCappedByFullHp(after)) {
      text = 'HP полны'; // лечение не изменилось, потому что здоровье уже полное
    } else if (row.id === 'deltaHeal' && healCappedByFullHp(before) && next <= 1e-9) {
      text = 'HP полны';
    }
    if (el) {
      el.textContent = text;
      if (el.classList) el.classList.toggle('stat-delta-on', !!text);
    }
    if (rowEl && rowEl.classList) rowEl.classList.toggle('has-delta', !!text);
    if (text) shown[row.id] = text;
  });
  lastForecastDelta = shown;
  if (!Object.keys(shown).length) return;
  deltaState.timer = setTimeout(() => {
    if (deltaState.token === token) clearForecastDelta(); // старый таймер не стирает новый
  }, DELTA_MS);
}

// Показать дельту сводки «вручную» (тесты/отладка) — без игрового действия.
function forecastDeltaSnapshot() { return lastForecastDelta ? { ...lastForecastDelta } : null; }

/* ===== Плашка обучения (P0.1): подсказка первого хода и её результат ===== */
function renderTutorial() {
  const el = document.getElementById('tutorialHint');
  if (!el) return;
  const { state } = renderContext;
  const boardEl = document.getElementById('board');
  const frameEl = boardEl && boardEl.parentElement ? boardEl.parentElement : null;
  const tut = state && state.tutorial;
  if (!tut || !state || state.phase !== 'battle' || state.gameOver || modalOpen()) {
    el.classList.add('hidden');
    if (frameEl && frameEl.classList) frameEl.classList.remove('has-tutorial');
    return;
  }
  let text = '';
  let skipBtn = '';
  if (!tut.resolved && tut.hint) {
    text = svgify(tutorialHintText(tut.hint));
    skipBtn = `<button type="button" id="tutorialSkip" class="tutorial-skip" title="Больше не показывать подсказку">Пропустить</button>`;
  } else if (tut.resolved === 'done' && tut.result) {
    text = svgify(tut.result);
  }
  if (!text) {
    el.classList.add('hidden');
    if (frameEl && frameEl.classList) frameEl.classList.remove('has-tutorial');
    return;
  }
  el.innerHTML = `<span class="tutorial-text">💡 ${text}</span>${skipBtn}`;
  el.classList.remove('hidden');
  // Пока плашка обучения на месте счётчиков хода, строка счётчиков временно скрыта:
  // плашка занимает её место и ничего не перекрывает (высота сцены не меняется).
  if (frameEl && frameEl.classList) frameEl.classList.add('has-tutorial');
  const btn = document.getElementById('tutorialSkip');
  if (btn && skipBtn) {
    btn.onclick = ev => {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      if (typeof renderContext.onTutorialSkip === 'function') renderContext.onTutorialSkip();
    };
  }
}


// Разбор прогноза хода: верхний ряд, тик яда, атака врага и статусы.
function previewTipHtml() {
  const { state, meta } = renderContext;
  const forecast = forecastTurn(state, meta);
  const dmg = [], heal = [], block = [], attack = [], statuses = [], other = [];

  for (const tileForecast of forecast.tiles) {
    const top = tileForecast.tile;
    const col = tileForecast.col;
    if (!top) { other.push(`⬜ столбец ${col + 1}: пусто`); continue; }
    const boost = tileForecast.boost, pen = tileForecast.penalty;
    const eff = tileForecast.effective;
    if (tileForecast.rune) other.push('◆ Руна +' + tileForecast.rune + ' к силе «' + top.name + '»');
    // Плитка может не сработать, если враг погибнет от предыдущих столбцов (реальный порядок боя)
    const execChance = typeof tileForecast.executedChance === 'number' ? tileForecast.executedChance : 1;
    const execNote = execChance < 1 - 1e-9
      ? (execChance <= 0
        ? ' — не сработает: враг погибнет раньше'
        : ` — сработает с шансом ${formatChance(execChance)} (враг может погибнуть раньше)`)
      : '';

    if (top.type === 'attack' || top.type === 'vampire') {
      const damage = tileForecast.damage;
      let line = `${top.icon} ${top.name}: `;
      line += top.id === 'chaos'
        ? `урон ${formatForecastNumber(damage.baseMin)}–${formatForecastNumber(damage.baseMax)}`
        : `сила ${eff}`;
      if (damage.pierce) line += '; сквозь броню';
      else if (damage.armor > 0) line += `; броня −${damage.armor}`;
      line += `; шанс крита ${formatChance(damage.critChance)} ${damage.critMax > 2 ? `×2–×${damage.critMax}` : '×2'}`;
      if (damage.dodgeChance > 0) line += `; уклон ${formatChance(damage.dodgeChance)}`;
      if (damage.hits > 1) line += `; ${damage.hits} удара`;
      if (tileForecast.amplified) line += '; ↑+ ×2 от Призмы';
      if (top.id === 'echo') {
        const adj = tileForecast.adjacency || 0;
        line += adj > 0 ? `; +${formatForecastNumber(adj)} от соседних боевых плиток` : '; соседних боевых плиток нет';
      }
      if (top.id === 'berserk' && tileForecast.berserkDouble) line += '; HP не больше половины — урон ×2';
      if (tileForecast.aimBonus > 0) line += `; +${formatForecastNumber(tileForecast.aimBonus)} от «Прицела»`;
      line += ` → ${formatDamageRange(damage)} (≈ ${formatForecastNumber(damage.expected)})`;
      dmg.push(line);
      if (top.type === 'vampire') {
        const h = tileForecast.heal;
        const range = h.max > h.min + 1e-9 ? `: ${formatForecastNumber(h.min)}–${formatForecastNumber(h.max)}` : '';
        let healLine = `${top.icon} ${top.name}: +${formatForecastNumber(h.actual)} HP (50% от урона${range})`;
        if (h.capped) healLine += `; лимит HP ${formatForecastNumber(h.hpAfter)}/${formatForecastNumber(forecast.totals.playerMaxHp)}`;
        heal.push(healLine);
      }
      if (tileForecast.selfDamage) other.push(`${top.icon} ${top.name}: −${formatForecastNumber(tileForecast.selfDamage)} HP тебе`);
      if (tileForecast.poison) other.push(`🐍 Жало: яд 2/ход на 2 хода`);
    } else if (top.type === 'heal' || top.type === 'cleanse') {
      const h = tileForecast.heal;
      let line = `${top.icon} ${top.name}: +${formatForecastNumber(h.actual)} HP`;
      if (h.capped) line += ` (сила ${formatForecastNumber(h.effective)}, лимит HP ${formatForecastNumber(h.hpAfter)}/${formatForecastNumber(forecast.totals.playerMaxHp)})`;
      if (tileForecast.cleansed) line += '; яд снят';
      else if (top.type === 'cleanse') line += '; яда нет';
      heal.push(line);
    } else if (top.type === 'block') {
      block.push(`${top.icon} ${top.name}: +${formatForecastNumber(tileForecast.block.amount)} блока (итого ${formatForecastNumber(tileForecast.block.after)}, сохраняется)`);
    } else if (top.type === 'poison') {
      other.push(`${top.icon} ${top.name}: яд ${tileForecast.poison.dmg}/ход на ${tileForecast.poison.turns} ${turnsWord(tileForecast.poison.turns)}${top.id === 'plague' ? ' (складывается с текущим ядом)' : ''}.`);
    } else if (top.type === 'debuff') {
      other.push(`${top.icon} ${top.name}: обморожение −${tileForecast.frost.amt} на ${tileForecast.frost.turns} ${turnsWord(tileForecast.frost.turns)}.`);
    } else if (top.type === 'trap') {
      const tr = tileForecast.trap;
      other.push(`🪤 ${top.name}: атака врага слабее на ${formatForecastNumber(tr.amount)} (итого −${formatForecastNumber(tr.total)})`);
    } else if (top.type === 'thorns') {
      const th = tileForecast.thorns;
      if (th.converted > 0) {
        const d = tileForecast.damage;
        let line = `${top.icon} ${top.name}: блок −${formatForecastNumber(th.converted)} → урон ${formatDamageRange(d)} (≈ ${formatForecastNumber(d.expected)})`;
        if (d.armor > 0) line += `; броня −${d.armor}`;
        if (d.dodgeChance > 0) line += `; уклон ${formatChance(d.dodgeChance)}`;
        dmg.push(line);
      } else {
        other.push(`${top.icon} ${top.name}: блока нет — урона не будет`);
      }
    } else if (top.type === 'stun') {
      other.push(`${top.icon} ${top.name}: шанс ${formatChance(tileForecast.chance || 0)} — оглушит врага, он пропустит атаку`);
    } else if (top.type === 'reflect') {
      const rb = tileForecast.reflectBonus || 0;
      other.push(`${top.icon} ${top.name}: шанс ${formatChance(tileForecast.chance || 0)} — вернёт врагу его же атаку${rb > 0 ? ` и добавит +${formatForecastNumber(rb)} от ↑+` : ''}`);
    } else if (top.type === 'gold') {
      other.push(`${top.icon} ${top.name}: +${formatForecastNumber(tileForecast.gold)} золота`);
    } else if (top.type === 'trade') {
      block.push(`${top.icon} ${top.name}: +${formatForecastNumber(tileForecast.block.amount)} блока (итого ${formatForecastNumber(tileForecast.block.after)}, сохраняется)`);
      other.push(`${top.icon} ${top.name}: +${formatForecastNumber(tileForecast.gold)} золота`);
    } else if (top.type === 'boost') {
      other.push(`${top.icon} ${top.name}: в верхнем ряду не работает (↑+ действует под верхней плиткой)`);
    } else if (top.type === 'amplify') {
      other.push(`${top.icon} ${top.name}: перемести под цепочку ↑+`);
    } else if (top.type === 'curse') {
      other.push(`${top.icon} ${top.name}: бесполезна в верхнем ряду`);
    }
    if (execNote) other.push(`${top.icon} ${top.name}${execNote}`);
  }

  if (forecast.poisonTick) {
    const tick = forecast.poisonTick;
    let line = `☠️ Яд врага: ${formatDamageRange(tick)} урона (≈ ${formatForecastNumber(tick.expected)})`;
    if (tick.armor > 0) line += `; броня −${tick.armor}`;
    if (tick.dodgeChance > 0) line += `; уклон ${formatChance(tick.dodgeChance)}`;
    if (typeof tick.chance === 'number' && tick.chance < 1 - 1e-9) line += `; шанс ${formatChance(tick.chance)} (враг может погибнуть раньше)`;
    dmg.push(line);
  }

  const ea = forecast.enemyAttack;
  const stunCh = ea.stunChance || 0;
  const reflectCh = ea.reflectChance || 0;
  const attackCh = ea.attackChance || 0;
  if (ea.reflect) {
    const rb = ea.reflectBonus || 0;
    const chanceStr = reflectCh > 0 && reflectCh < 1 - 1e-9 ? `шанс ${formatChance(reflectCh)}, ` : '';
    let line = `🪞 Зеркало: ${chanceStr}${rb > 0 ? `атака врага ${formatForecastNumber(ea.afterFrost)} + ↑+${formatForecastNumber(rb)} = ` : ''}${formatDamageRange(ea.reflect)} урона врагу (≈ ${formatForecastNumber(ea.reflect.expected)})`;
    if (ea.reflect.armor > 0) line += `; броня −${ea.reflect.armor}`;
    if (ea.reflect.dodgeChance > 0) line += `; уклон ${formatChance(ea.reflect.dodgeChance)}`;
    dmg.push(line);
  }

  let attackFormula = `Атака врага: ${ea.base}`;
  if (ea.rage) attackFormula += ` ×2 = ${ea.base * 2}`;
  if (ea.hunterBonus > 0) attackFormula += ` + охота ${ea.hunterBonus}`;
  if (ea.rage || ea.hunterBonus > 0) attackFormula += ` = ${ea.afterRage}`;
  if (ea.frostCut > 0) attackFormula += ` − обморожение ${ea.frostCut} = ${ea.afterFrost}`;
  if (ea.trapCut > 0) attackFormula += ` − капкан ${formatForecastNumber(ea.trapCut)} = ${formatForecastNumber(ea.afterTrap)}`;
  if (ea.talismanCut > 0) attackFormula += ` − талисман ${formatForecastNumber(ea.talismanCut)} = ${formatForecastNumber(ea.afterTalisman)}`;
  attack.push(attackFormula);
  if (ea.type === 'player-dead') {
    attack.push('Игрок погибает до атаки врага.');
  } else if (ea.type === 'dead') {
    attack.push('Враг погибает до атаки.');
  } else {
    if (stunCh > 0) {
      attack.push(stunCh >= 1 - 1e-9
        ? 'Сеть: атака пропущена, оглушение снято.'
        : `Сеть: шанс ${formatChance(stunCh)} — атака пропущена.`);
    }
    if (reflectCh > 0) {
      const rb = ea.reflectBonus || 0;
      const prefix = reflectCh >= 1 - 1e-9 ? 'Зеркало: ' : `Зеркало: шанс ${formatChance(reflectCh)} — `;
      attack.push(`${prefix}${rb > 0 ? `атака врага ${formatForecastNumber(ea.afterFrost)} + ↑+${formatForecastNumber(rb)}` : 'урон'} вернётся врагу; блок ${formatForecastNumber(ea.blockBefore)} сохранится.`);
    }
    if (attackCh > 0) {
      let line = attackCh >= 1 - 1e-9 ? 'Атака: ' : `Атака: шанс ${formatChance(attackCh)} — `;
      if (ea.blockBefore > 0) line += `блок ${formatForecastNumber(ea.blockBefore)} поглотит ${formatForecastNumber(ea.attackBlocked)}, `;
      line += `−${formatForecastNumber(ea.attackHpLoss)} HP`;
      if (ea.attackBlockAfter > 0) line += `; останется блок ${formatForecastNumber(ea.attackBlockAfter)}`;
      attack.push(line + '.');
      if (ea.drain) attack.push('Вампиризм: враг вылечится на 2 HP.');
      if (ea.venom) attack.push('Отравляет: яд 2/ход на 2 хода.');
      if (ea.steal) attack.push(`Грабёж: украдёт до ${ea.stealMax} 🪙 (ожидаемо ≈ ${formatForecastNumber(ea.stealGold)}).`);
    }
  }
  if (forecast.playerPoisonTick) {
    const pTick = forecast.playerPoisonTick;
    const tickChance = pTick.chance ?? 1;
    attack.push(`Яд игрока: −${formatForecastNumber(pTick.hpLoss)} HP${tickChance < 1 - 1e-9 ? ` (шанс ${formatChance(tickChance)})` : ''}${pTick.turnsAfter > 0 ? `, останется ${pTick.turnsAfter} ${turnsWord(pTick.turnsAfter)}` : ', яд снимется'}.`);
  }
  if (forecast.flags.mayDieBeforeAttack) attack.push('Враг ответит, если выживет.');
  if (ea.reflectMayKill) attack.push('Отражение может добить врага до конца хода.');
  if (ea.reflectKills) attack.push('Отражение добьёт врага. Бой закончится сразу.');
  attack.push(`Итог: −${formatForecastNumber(forecast.totals.incomingLoss)} HP; HP за ход: ${formatForecastNumber(forecast.totals.playerHpStart)} → ${formatForecastNumber(forecast.totals.playerHpAfter)}.`);

  const st = forecast.statuses;
  if (forecast.poisonTick || st.enemyPoison.turns > 0) {
    statuses.push(st.enemyPoison.turns > 0
      ? `☠️ Яд врага: ${st.enemyPoison.dmg}/ход × ${st.enemyPoison.turns} ${turnsWord(st.enemyPoison.turns)}.`
      : '☠️ Яд врага: снимется в конце хода.');
  }
  const hadFrost = state.enemyFrost.turns > 0 || forecast.tiles.some(x => x.frost);
  if (st.enemyFrost.turns > 0) statuses.push(`❄️ Обморожение: −${st.enemyFrost.amt} к атаке × ${st.enemyFrost.turns} ${turnsWord(st.enemyFrost.turns)}.`);
  else if (hadFrost) statuses.push('❄️ Обморожение: растает.');
  const cleansed = forecast.tiles.some(x => x.cleansed);
  if (cleansed) statuses.push('☠️ Яд игрока: снят травами.');
  else if (forecast.playerPoisonTick) statuses.push(`☠️ Яд игрока: −${formatForecastNumber(forecast.playerPoisonTick.dmg)}/ход × ${formatForecastNumber(st.playerPoison.turns)} ${turnsWord(Math.round(st.playerPoison.turns))}.`);
  else if (st.playerPoison.turns > 0) statuses.push(`☠️ Яд игрока: ${formatForecastNumber(st.playerPoison.dmg)}/ход × ${formatForecastNumber(st.playerPoison.turns)} ${turnsWord(Math.round(st.playerPoison.turns))}.`);
  const hadTrap = (state.enemyAtkCut || 0) > 0 || forecast.tiles.some(x => x.trap);
  if (hadTrap) statuses.push('🪤 Капкан: ослабляет атаку этого хода и расходуется.');
  const hadStun = state.enemyStun || forecast.tiles.some(x => x.stun);
  if (hadStun && stunCh > 0) statuses.push(stunCh >= 1 - 1e-9
    ? '🕸️ Оглушение: снимется после атаки.'
    : `🕸️ Сеть: шанс ${formatChance(stunCh)} оглушить врага.`);
  const hadReflect = state.reflectNext || forecast.tiles.some(x => x.reflect);
  if (hadReflect) {
    const rnChance = typeof st.reflectNextChance === 'number' ? st.reflectNextChance : 0;
    if (st.reflectNext) statuses.push('🪞 Зеркало: останется.');
    else if (rnChance > 1e-9 && rnChance < 1 - 1e-9) statuses.push(`🪞 Зеркало: останется с шансом ${formatChance(rnChance)} (если враг оглушён).`);
    else if (reflectCh >= 1 - 1e-9) statuses.push('🪞 Зеркало: израсходуется.');
    else if (reflectCh > 0) statuses.push(`🪞 Зеркало: шанс ${formatChance(reflectCh)} отразить атаку.`);
  }
  if (ea.hex) statuses.push('🧙 Сглаз: −2 сдвига на следующий ход.');
  if (ea.regen) statuses.push('🧟 Регенерация: +2 HP врагу в конце хода (если жив).');
  if ((state.enemy && state.enemy.trait === 'warden') || (state.enemyShield || 0) > 0 || st.enemyShield > 0) {
    statuses.push(`🛡 Щит стража: ${formatForecastNumber(state.enemyShield || 0)} → ${formatForecastNumber(st.enemyShield)} после хода${ea.wardenGain > 0 ? ` (+${formatForecastNumber(ea.wardenGain)})` : ''}.`);
  }

  // Навыки: применённые эффекты уже в прогнозе (плитки/блок/сдвиги), а неактивированные — нет;
  // это явно сказано в разборе, чтобы игрок не считал прогноз «с навыками».
  const readySkills = readySkillIds(state, meta);
  if (readySkills.length) {
    const names = readySkills.map(id => { const s = skillById(id); return s ? `${s.icon} ${s.name}` : id; });
    other.push(`✨ Навыки (${names.join(', ')}) не входят в прогноз. Примени их до залпа.`);
  }

  let html = '';
  const sec = (title, arr) => arr.length ? `<div class="t-sec">${title}</div>` + arr.map(x => `<div>${x}</div>`).join('') : '';
  html += sec('УРОН ВРАГУ', dmg) + sec('ЛЕЧЕНИЕ', heal) + sec('БЛОК', block) + sec('АТАКА ВРАГА', attack) + sec('СТАТУСЫ', statuses) + sec('ПРОЧЕЕ', other);
  return html || 'Верхний ряд пуст.';
}

// ===== Анимация расчёта хода =====
const banner = () => document.getElementById('calcBanner');

function bannerShow(html) {
  const b = banner();
  b.innerHTML = svgify(html);
  b.classList.remove('hidden');
}
function bannerHide() { banner().classList.add('hidden'); }

function totalsRow(t) {
  const parts = [`Урон: ${t.dmg}`];
  if (t.heal) parts.push(`Лечение: +${t.heal}`);
  if (t.block) parts.push(`Блок: ${t.block}`);
  if (t.poison) parts.push(`Яд: ${t.poison}/ход`);
  return parts.join(' · ');
}

// Гасим все неигровые плитки, подсвечиваем влияющие (золото) и проклятие (фиолет)
function setBoardFocus(col, contribIdx, curseIdx) {
  const board = document.getElementById('board');
  [...board.children].forEach((el, i) => {
    const row = Math.floor(i / 4);
    if (row === 0) return; // игровые плитки не гаснут
    if (curseIdx && curseIdx.includes(i)) el.classList.add('curse-contrib');
    else if (contribIdx.includes(i)) el.classList.add('contrib');
    else el.classList.add('faded');
  });
}

function clearBoardFocus() {
  const board = document.getElementById('board');
  [...board.children].forEach(el => el.classList.remove('faded', 'contrib', 'curse-contrib'));
}

/* Плитки рисуются спрайтами из тайлсетов (TILE_SPRITES).
   Классы/логика подсветки — как в прежней версии; добавлен только визуал:
   спрайт-лицо, пиксельный бейдж силы и упругое скольжение после сдвига. */
/* ===== Тултипы плиток и рюкзака (пергамент; fixed-слой, чтобы ничего не обрезалось) ===== */
/* Открыто ли модальное окно (лавка, карта, трофей, выбор плитки, костёр, колода, меню
   кампании, итоги). Пока оно на экране, элементы поля и рюкзак за ним не должны получать
   фокус с клавиатуры и показывать подсказки поверх окна. */
function modalOpen() {
  if (typeof document.querySelector !== 'function') return false;
  return !!document.querySelector('.saga-overlay:not(.hidden), #shopOverlay:not(.hidden), #resultOverlay:not(.hidden)');
}
function placeTooltip(tip, el) {
  const r = el.getBoundingClientRect();
  const tr = tip.getBoundingClientRect();
  let left = r.left + r.width / 2 - tr.width / 2;
  left = Math.max(8, Math.min(window.innerWidth - tr.width - 8, left));
  let top = r.top - tr.height - 10;
  if (top < 8) top = r.bottom + 10;
  if (top + tr.height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - tr.height - 8);
  tip.style.left = Math.round(left) + 'px';
  tip.style.top = Math.round(top) + 'px';
}
/* Модификаторы верхней плитки от цепочки ↑+ и проклятия снизу: "+2↑ = 5" */
function tileModInner(tile, row, col) {
  if (row !== 0) return '';
  const { state, meta } = renderContext;
  const rune = runePlan(state);
  const runePower = rune.col === col ? rune.power : 0;
  const boost = gridBoost(state.grid, col) + (compassDeltas(state.grid, meta)[col] || 0) + runePower;
  const pen = gridCurse(state.grid, col, meta);
  // Собственная сила плитки: «Эхо» (+2 за соседей), «Берсерк» (×2 при HP не больше половины)
  const base = tileBasePower(state.grid, col, tile, state.playerHp, state.playerMaxHp);
  if (base === tile.power && !boost && !pen) return '';
  const eff = effectivePower(base, boost, pen);
  const parts = [];
  if (base !== tile.power) parts.push('сила ' + base);
  if (boost > runePower) parts.push('+' + (boost - runePower) + '↑');
  if (runePower) parts.push('+' + runePower + '◆');
  if (pen) parts.push('−' + pen + '💀');
  return parts.join(' ') + ' = ' + eff;
}
// Сила конкретной копии. Старый снимок может содержать устаревший текст.
export function tileSummary(tile) {
  const desc = tileDef(tile.id)?.desc ?? tile.desc;
  return desc.replaceAll('{power}', tile.power).replaceAll('{boost}', tile.boost)
    .replaceAll('{low}', tile.power + 1).replaceAll('{high}', tile.power + 7);
}
function tileDescText(tile, row, col) {
  const text = [tileSummary(tile)];
  if (tile.type === 'attack' || tile.type === 'vampire') {
    const crit = critChancePercent(renderContext.meta.itemLv?.crit || 0);
    text.push('Шанс крита ' + crit + '%' + (tile.id === 'fire' ? '.' : ' (×2).'));
  }
  if (!['boost','curse','amplify','stun'].includes(tile.type)) {
    const inner = tileModInner(tile, row, col);
    if (inner) text.push((tile.id === 'chaos' ? 'Поправка к броску' : 'Сила') + ' ' + tile.power + ' (' + inner + ').');
  }
  return text.join(' ');
}
function tileTipHtml(tile, row, col) {
  return `<div class="tt-name">${tile.icon} ${tile.name}</div><div class="tt-desc">${svgify(tileDescText(tile, row, col))}</div>`;
}
const TILE_TIP_DELAY = 470;
let tileTipTimer = null;
function cancelTileTipTimer() {
  if (tileTipTimer !== null) {
    clearTimeout(tileTipTimer);
    tileTipTimer = null;
  }
}
function showTileTip(el, tile, row, col) {
  cancelTileTipTimer();
  const tip = document.getElementById('tileTip');
  if (!tip) return;
  tip.innerHTML = tileTipHtml(tile, row, col);
  tip.classList.remove('hidden');
  placeTooltip(tip, el);
}
function scheduleTileTip(el, tile, row, col) {
  cancelTileTipTimer();
  tileTipTimer = setTimeout(() => {
    tileTipTimer = null;
    showTileTip(el, tile, row, col);
  }, TILE_TIP_DELAY);
}
function hideTileTip() {
  cancelTileTipTimer();
  const tip = document.getElementById('tileTip');
  if (tip) tip.classList.add('hidden');
}
function showInvTip(el, it) {
  const tip = document.getElementById('invTip');
  if (!tip) return;
  // В подсказке рюкзака видно: что куплено, что даёт и как долго действует.
  const grp = it.group ? groupInfo(it.group) : null;
  const meta = [];
  if (grp) meta.push(`${grp.icon} ${grp.name}`);
  if (it.duration) meta.push(`⏳ ${it.duration}`);
  if (it.count > 1) meta.push(`×${it.count}`);
  tip.innerHTML = `<div class="tt-name">${svgify(it.name)}</div>` +
    `<div class="tt-desc">${svgify((it.effect || '').replace(' (до конца забега)', ''))}</div>` +
    (meta.length ? `<div class="tt-meta">${svgify(meta.join(' · '))}</div>` : '');
  tip.dataset.for = it.name;
  tip.classList.remove('hidden');
  placeTooltip(tip, el);
}
function hideInvTip() {
  const tip = document.getElementById('invTip');
  if (tip) { tip.classList.add('hidden'); tip.dataset.for = ''; }
}
/* Тултипы не должны «зависать» при прокрутке и ресайзе (автоскролл журнала не считается).
   Исключение — подсказка, открытая с клавиатуры: она привязана к сфокусированной плитке,
   поэтому при прокрутке её переставляем, а не прячем (иначе Tab+фокус терял тултип). */
window.addEventListener('scroll', ev => {
  if (ev.target && ev.target.id === 'log') return;
  const tip = document.getElementById('tileTip');
  const active = document.activeElement;
  if (tip && active && active.classList && active.classList.contains('tile') && !tip.classList.contains('hidden')) {
    placeTooltip(tip, active);
    return;
  }
  hideTileTip(); hideInvTip();
}, true);
window.addEventListener('resize', () => { hideTileTip(); hideInvTip(); });
document.addEventListener('pointerdown', ev => {
  if (!ev.target || !ev.target.closest || !ev.target.closest('.tile')) hideTileTip();
}, true);

/* Снять класс вспышки «только что сдвинутой» плитки без полной перерисовки поля */
function clearTileFlash() {
  const board = document.getElementById('board');
  if (!board) return;
  for (let i = 0; i < board.children.length; i++) {
    const el = board.children[i];
    if (el && el.classList) el.classList.remove('flash');
  }
}

function render() {
  const { state, meta, view, onTileClick } = renderContext;
  const board = document.getElementById('board');
  const emptyIdx = state.grid.indexOf(null);
  const compass = compassDeltas(state.grid, meta); // «Рунический компас»: поправки к цепочкам ↑+
  hideTileTip();
  board.innerHTML = '';
  // Режим выбора цели навыка (Обмен — две плитки, Прицел — боевая плитка верхнего ряда)
  const rune = runePlan(state);
  const pin = pinnedColumn(state);
  const targeting = state.skillTarget || null;
  const targetSkill = targeting ? skillById(targeting.id) : null;
  state.grid.forEach((tile, i) => {
    const row = Math.floor(i / 4);
    const col = i % 4;
    const el = document.createElement('div');
    el.className = 'tile';
    if (row === 0 && tile) el.classList.add('top-row');
    if (i === pin) el.classList.add('pinned');
    if (i === rune.col) el.classList.add('attuned');
    if (!state.tutorial?.resolved && i === state.tutorial?.hint?.from) el.classList.add('teach-move');
    if (tile) el.classList.add(`rarity-${tile.rarity || 'common'}`);
    if (tile && tile.id === 'curse') el.classList.add('tile-curse');
    if (targeting && i === view.swapSel) el.classList.add('swap-sel');

    if (tile === null) {
      el.classList.add('empty');
      el.innerHTML = `<span class="tile-art" style="${tileSpriteStyle('__empty')}"></span>`;
    } else {
      if (state.lastMoved === i) el.classList.add('flash');
      const validTarget = !!targetSkill && !state.busy && !state.gameOver && tile &&
        isValidSkillTarget(targetSkill, state, i, targetSkill.target === 'pair' ? view.swapSel : null);
      if (!targeting && isAdjacent(i, emptyIdx) && state.movesLeft > 0 && !state.busy && !state.gameOver) {
        el.classList.add('movable');
      } else if (validTarget) {
        el.classList.add('swap-target');
        el.classList.add('skill-target');
      }

      const boost = row === 0 ? gridBoost(state.grid, col) + (compass[col] || 0) + (i === rune.col ? rune.bonus : 0) : 0;
      const boostInfo = row === 0 ? gridBoostInfo(state.grid, col) : null;
      const pen = row === 0 ? gridCurse(state.grid, col, meta) : 0;
      // Сила с правилами самой плитки («Эхо» — соседи, «Берсерк» — половина HP), затем ↑+ и проклятие.
      const basePower = row === 0
        ? tileBasePower(state.grid, col, tile, state.playerHp, state.playerMaxHp)
        : tile.power;
      let powerTxt = effectivePower(basePower, boost, pen);
      let boostHtml = '';
      if (row === 0 && tile.type !== 'curse') { // проклятие ничего не получает
        if (boost > 0) boostHtml += `<div class="boost-note received">+${boost}${boostInfo && boostInfo.amplified ? ' ×2' : ''}</div>`;
        if (pen > 0) boostHtml += `<div class="boost-note cursed">−${pen}💀</div>`;
      } else if (tile.boost > 0) {
        boostHtml = `<div class="boost-note">↑+${tile.boost}</div>`;
      }
      if (tile.id === 'chaos' && row === 0) powerTxt = '?';
      if (tile.id === 'xbow' && row === 0) powerTxt = powerTxt + '×2';

      // Лицо плитки: спрайт из тайлсета, для новых плиток — эмодзи или пиксель-иконка в той же рамке.
      // У плиток с локальной пиксель-иконкой (Капкан, Эхо, Сундук, Травы) подпись не нужна:
      // они рисуются в общем масштабе оружия (P1.3).
      const spr = tileSpriteStyle(tile.id);
      const pxArt = tileHasPxArt(tile.id);
      const face = spr
        ? `<span class="tile-art" style="${spr}"></span>`
        : `<span class="tile-art tile-face-fallback" data-name="${tile.name}"></span>${tileGlyphHtml(tile.id, tile)}` +
          (pxArt ? '' : `<span class="tile-label">${tile.name}</span>`);
      const powerHtml = (tile.type !== 'boost' && tile.type !== 'curse' && tile.type !== 'reflect' && tile.type !== 'stun' && tile.type !== 'amplify')
        ? `<div class="power p-${tile.type}">${powerTxt}</div>` : '';
      el.innerHTML = `${face}${powerHtml}${boostHtml}`;
      if (row === 0) el.oncontextmenu = ev => {
        if (modalOpen()) return;
        ev.preventDefault();
        hideTileTip();
        renderContext.togglePin(i);
      };
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', `${tile.name}: ${tileDescText(tile, row, col)}`);

      // ПК-управление: наведение мыши, фокус с клавиатуры, клик — сдвиг.
      // pointerdown нужен лишь чтобы клик мышью не открывал тултип через focus.
      let pointerFocus = false;
      el.onclick = () => {
        if (modalOpen()) return; // поверх поля открыто окно саги — клик по плите за ним не двигает её
        hideTileTip();
        onTileClick(i);
      };
      el.addEventListener('mouseenter', () => scheduleTileTip(el, tile, row, col));
      el.addEventListener('mouseleave', hideTileTip);
      el.addEventListener('focus', () => {
        // Tab не должен уводить фокус на поле за модальным окном: подсказка всплывала
        // поверх окна, а Enter/Space могли сдвинуть плитку, которую не видно.
        if (modalOpen()) { if (el.blur) el.blur(); return; }
        if (!pointerFocus) showTileTip(el, tile, row, col);
        pointerFocus = false;
      });
      el.addEventListener('blur', hideTileTip);
      el.addEventListener('keydown', ev => {
        if (ev.code === 'KeyF' && row === 0 && !modalOpen()) {
          ev.preventDefault();
          renderContext.togglePin(i);
        } else if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          ev.stopPropagation();
          if (!modalOpen()) el.click();
        } else if (ev.key === 'Escape') {
          hideTileTip();
        }
      });
      el.addEventListener('pointerdown', () => { pointerFocus = true; hideTileTip(); });
      el.addEventListener('pointerup', () => { pointerFocus = false; });
      el.addEventListener('pointercancel', () => { pointerFocus = false; });
    }
    board.appendChild(el);
  });
  runSlideAnim(board);
  updateUI();
  renderTutorial();
  syncInventoryPromise();
}

/* Плавное скольжение плиток: 160 мс сдвиг, 200 мс обмен (обе плитки синхронно),
   без пружины-перехлёста. Логика уже в финальном состоянии — на время полёта
   поле лишь блокирует клики классом is-animating. */
function runSlideAnim(board) {
  const { view } = renderContext;
  if (!view.pendingSlide) {
    // Новая отрисовка без скольжения: не оставляем полю старую блокировку кликов.
    if (board && board.classList) board.classList.remove('is-animating');
    return;
  }
  const slide = view.pendingSlide;
  view.pendingSlide = null;
  slideTiles(board, slide);
}

/* ===== События боя для анимаций (вызывает state.js в момент игрового события) ===== */
function heroStrikeAnim(tile, col) { heroStrike({ tile, col }); }
function enemyAttackAnim() { enemyLunge(); }
function enemyHitAnim(opts) { enemyHit(opts || {}); }
function enemyBlockAnim(opts) { enemyBlock(opts || {}); }
function enemyDodgeAnim() { enemyDodge(); }
function enemyStunnedAnim() { enemyStunned(); }
function enemyMissAnim() { enemyMiss(); }
function reflectAnim() { reflectStrike(); }
function playerHitAnim(opts) { playerHit(opts || {}); }
function playerBlockAnim(opts) { playerBlock(opts || {}); }
function playerBuffAnim(kind) { playerBuff(kind); }
function skillCastAnim(skillId) { skillCast(skillId); }
function resetAnimations() { resetCombatAnimations(); }

/* Зарядка цепочки ↑+ (state.js, события из boostChargeEvents): орб летит по звеньям
   к верхней плитке, «+N» появляется и звучит аккорд. total — как в заметке буста (с компасом). */
function boostChargeAnim(events) {
  if (!Array.isArray(events) || !events.length) return;
  const { state, meta } = renderContext;
  if (!state || !Array.isArray(state.grid)) return;
  const compass = compassDeltas(state.grid, meta);
  events.forEach(ev => {
    boostCharge({
      col: ev.col,
      chain: ev.chain,
      startIdx: ev.startIdx,
      total: ev.total + (compass[ev.col] || 0),
      amplified: ev.amplified,
      onHop: step => sfx('boost-charge', { step }),
      onDone: () => sfx('boost-done'),
    });
  });
}

function enemyTipHtml() {
  const { state, run } = renderContext;
  const e = state.enemy;
  const lines = [
    `❤️ HP: ${state.enemyHp}/${state.enemyMaxHp}`,
    `⚔️ Атака в этом ходу — ${state.enemyAtk}`,
    `🪙 Награда без бонусов — ${enemyRewardWithProgress(state.enemy.reward, run.wins)} золота`,
  ];
  if ((state.enemyShield || 0) > 0) lines.push(`🛡 Щит: ${state.enemyShield} (поглощает урон до HP)`);
  if (e.trait) lines.push(e.traitDesc || ENEMIES.find(t => t.trait === e.trait)?.traitDesc || '');
  else lines.push('Без особых способностей');
  return lines.join('<br>');
}

// ===== Панель навыков: одна иконка на слот =====
// Текст подсказки при наведении — простой: имя, короткий эффект, статус.
function skillTipHtml(skill, st) {
  if (!skill || !st || !st.owned) {
    return '<div class="tt-name">Свободный слот</div>' +
      '<div class="tt-desc">Купи навык в лавке.</div>';
  }
  const status = st.status === 'targeting'
    ? 'Выбери цель · Esc — отмена'
    : st.status === 'ready'
      ? 'Готов'
      : st.status === 'cooldown'
        ? skillBlockedText(st)
        : st.status === 'disabled' ? skillBlockedText(st) : '';
  const inBattle = st.status === 'ready' || st.status === 'cooldown' || st.status === 'targeting';
  const meta = [];
  if (inBattle) {
    if (st.perTurnMax > 0) meta.push(`в ходу: ${st.perTurnLeft} из ${st.perTurnMax}`);
    else if (st.usesMax > 0) meta.push(`зарядов: ${st.usesLeft} из ${st.usesMax}`);
    if (st.cooldownLeft > 0) meta.push(`перезарядка: ${st.cooldownLeft} ${plural(st.cooldownLeft, 'ход', 'хода', 'ходов')}`);
  }
  meta.push(`клавиша ${(st.slot ?? 0) + 1}`);
  return `<div class="tt-name">${skill.name}</div>` +
    `<div class="tt-desc">${skillDesc(skill, st.level)}</div>` +
    (status ? `<div class="tt-meta">${status}</div>` : '') +
    `<div class="tt-meta">${meta.join(' · ')}</div>`;
}

// Плоский текст подсказки для title/aria-label (без HTML).
function skillTipText(skill, st) {
  if (!skill || !st || !st.owned) return 'Свободный слот — навыки продаются в лавке';
  const inBattle = st.status === 'ready' || st.status === 'cooldown' || st.status === 'targeting';
  const parts = [`${skill.name} — ${skillDesc(skill, st.level)}`];
  if (inBattle) {
    if (st.perTurnMax > 0) parts.push(`в ходу ${st.perTurnLeft} из ${st.perTurnMax}`);
    else if (st.usesMax > 0) parts.push(`зарядов ${st.usesLeft} из ${st.usesMax}`);
    if (st.cooldownLeft > 0) parts.push(`перезарядка ${st.cooldownLeft} ${plural(st.cooldownLeft, 'ход', 'хода', 'ходов')}`);
  }
  if (st.status === 'targeting') parts.push('выбери цель на поле · Esc — отмена');
  else if (st.status !== 'ready' && st.status !== 'disabled') parts.push(skillBlockedText(st));
  parts.push(`клавиша ${(st.slot ?? 0) + 1}`);
  return parts.join(' · ');
}

// Персименный тултип навыка — пергамент #skillTip над слотом (как у плиток, не обрезается).
function showSkillTip(slotEl, skill, st) {
  const tip = document.getElementById('skillTip');
  if (!tip) return;
  tip.innerHTML = svgify(skillTipHtml(skill, st));
  tip.classList.remove('hidden');
  const r = slotEl.getBoundingClientRect();
  const tw = tip.offsetWidth || 200;
  const th = tip.offsetHeight || 80;
  let left = r.left + r.width / 2 - tw / 2;
  left = Math.max(8, Math.min(left, (window.innerWidth || 1280) - tw - 8));
  let top = r.top - th - 10;
  if (top < 8) top = r.bottom + 10;
  tip.style.left = left + 'px';
  tip.style.top = top + 'px';
}

function hideSkillTip() {
  const tip = document.getElementById('skillTip');
  if (tip) tip.classList.add('hidden');
}

// Лента «выбери цель» над панелью навыков — только в режиме выбора цели.
function renderSkillTargetHint() {
  const { state } = renderContext;
  const el = document.getElementById('skillTargetHint');
  if (!el) return;
  const target = state && state.skillTarget;
  if (!target) { el.classList.add('hidden'); return; }
  const skill = skillById(target.id);
  el.textContent = `${skill ? skill.name : 'Навык'}: выбери цель на поле · Esc — отмена`;
  el.classList.remove('hidden');
}

// Панель навыков под полем: 4 квадратных слота-иконки. Состояния видны визуально:
// ready (готов), cooldown (затемнение + цифра), disabled (нельзя), targeting (выбор цели),
// empty (пустой слот). Клик или клавиши 1–4 → onSkillUse → useSkill.
function renderSkills() {
  const { state, meta } = renderContext;
  const bar = document.getElementById('skillBar');
  if (!bar) return;
  const slots = skillSlots(meta);
  const html = [];
  for (let slot = 0; slot < MAX_SKILL_SLOTS; slot++) {
    const id = slots[slot];
    if (!id) {
      html.push(`<div class="skill-slot skill-empty" data-slot="${slot}" title="Свободный слот — навыки продаются в лавке"><span class="skill-plus">＋</span></div>`);
      continue;
    }
    const skill = skillById(id);
    const st = skillStatus({ skill, meta, state, slot }) || { status: 'disabled', owned: true, level: 1, usesLeft: 0, usesMax: 0, cooldownLeft: 0, perTurnLeft: 0, perTurnMax: 0 };
    const targetOn = st.status === 'targeting';
    // Остаток зарядов — маленькая цифра в углу (только у навыков с несколькими зарядами)
    const charges = (st.perTurnMax > 0 || st.usesMax > 1) && st.usesLeft > 0
      ? `<span class="skill-charges">${st.usesLeft}</span>` : '';
    // Перезарядка в ходах — цифра на затемнении
    const cd = st.status === 'cooldown' && st.cooldownLeft > 0
      ? `<span class="skill-cd">${st.cooldownLeft}</span>` : '';
    const label = skillTipText(skill, st);
    html.push(`<div class="skill-slot skill-${st.status}" data-slot="${slot}" data-skill="${id}">` +
      `<button type="button" class="skill-btn skill-${st.status}" data-skill="${id}" data-slot="${slot}"` +
      ` aria-label="${label}" aria-pressed="${targetOn ? 'true' : 'false'}"` +
      `${st.status === 'disabled' ? ' disabled' : ''}>` +
      `<span class="skill-icon">${skill.icon}</span>${charges}${cd}` +
      `</button></div>`);
  }
  bar.innerHTML = html.join('');
  [...bar.querySelectorAll('.skill-btn')].forEach(btn => {
    btn.onclick = () => renderContext.onSkillUse(btn.dataset.skill);
    const slotEl = btn.closest('.skill-slot') || btn;
    const skill = skillById(btn.dataset.skill);
    const st = skillStatus({ skill, meta, state, slot: Number(btn.dataset.slot) })
      || { status: 'disabled', owned: true };
    btn.addEventListener('mouseenter', () => showSkillTip(slotEl, skill, st));
    btn.addEventListener('focus', () => showSkillTip(slotEl, skill, st));
    btn.addEventListener('mouseleave', hideSkillTip);
    btn.addEventListener('blur', hideSkillTip);
  });
  renderSkillTargetHint();
}

// Полоса HP: при потере здоровья «призрак» старого значения тает с задержкой,
// чтобы урон читался даже при быстром следующем событии. Первый рендер/новый бой — без эффекта.
const lastHpPct = { player: null, enemy: null };
function updateHpBar(fillId, textId, hp, maxHp, side) {
  const fill = document.getElementById(fillId);
  if (!fill) return;
  const pct = maxHp > 0 ? Math.max(0, Math.min(100, hp / maxHp * 100)) : 0;
  const prev = lastHpPct[side];
  fill.style.width = pct + '%';
  const state = renderContext.state;
  if (prev !== null && prev !== undefined && pct < prev - 0.05 && state && state.phase === 'battle') {
    animateHpLoss(fill, prev, pct, side);
  }
  lastHpPct[side] = pct;
  // Пульс тревоги на полосе при низком HP (≤25%) — читается без перегруза
  if (typeof fill.closest === 'function') {
    const bar = fill.closest('.hp-bar');
    if (bar && bar.classList) bar.classList.toggle('hp-low', pct > 0 && pct <= 25);
  }
  const textEl = document.getElementById(textId);
  if (textEl) textEl.textContent = `${hp}/${maxHp}`;
}

// Один и тот же PNG используется в бою и в бестиарии.
const portraits = new Map(ENEMIES.map(({ id }) => [id, 'img/' + id + '_pixel.png']));

function updateEnemyPortrait(enemy) {
  const portrait = document.getElementById('enemyPortrait');
  if (!portrait || !enemy) return;
  if (portrait.dataset.enemyId === enemy.id) return;

  portrait.dataset.enemyId = enemy.id;
  const fallback = () => {
    if (portrait.dataset.enemyId !== enemy.id) return;
    portrait.dataset.spriteKind = 'emoji';
    portrait.textContent = enemy.icon || '👾';
  };
  const src = portraits.get(enemy.id);
  if (src) {
    portrait.dataset.spriteKind = 'pixel';
    portrait.innerHTML = `<img class="fighter-sprite" src="${src}" alt="">`;
    portrait.firstElementChild?.addEventListener('error', fallback, { once: true });
  } else fallback();
  enemyEntranceAnim();
}

let lastRuneBox, lastRuneHtml;
function renderTactics(state, forecast) {
  const box = document.getElementById('runeChoices');
  if (!box) return;
  const pin = pinnedColumn(state);
  const pinInfo = document.getElementById('pinInfo');
  pinInfo.textContent = pin >= 0
    ? '«' + state.pin.name + '» останется вверху. Оставь ' + PIN_RESERVE + ' сдвигов.'
    : state.movesLeft < PIN_RESERVE ? 'Нужно хотя бы ' + PIN_RESERVE + ' сдвигов.'
    : 'Правый клик закрепит верхнюю плитку на следующий ход. Оставь ' + PIN_RESERVE + ' сдвигов.';
  pinInfo.classList.toggle('kept', pin >= 0);
  const chance = forecast.totals.killChance;
  const finish = document.getElementById('finisher');
  finish.textContent = state.busy ? 'Идёт залп…' : chance > 0
    ? 'Шанс добить врага ≈ ' + (chance < 0.01 ? '<1' : chance > .99 && chance < 1 ? '>99' : Math.round(chance * 100)) + '%'
    : state.enemyShield ? 'Урон по HP врага ≈ ' + formatForecastNumber(forecast.totals.hpDamage.expected)
    : forecast.totals.gold ? 'Добыча ≈ ' + formatForecastNumber(forecast.totals.gold) + ' золота'
    : 'После хода ≈ ' + formatForecastNumber(forecast.totals.playerHpAfter) + ' HP';
  finish.classList.toggle('lethal', chance > 0);
  const plan = runePlan(state);
  const tip = document.getElementById('runeTip');
  if (tip) tip.textContent = !plan.id ? 'Выбери одну' :
    plan.col < 0 ? 'Нет сочетания' : state.grid[plan.col].name + ' · столбец ' + (plan.col + 1);
  const disabled = state.phase !== 'battle' || state.busy || state.skillTarget || state.gameOver;
  const html = RUNES.map(({id}) => {
    const r = runePlan(state, id);
    const ready = r.col >= 0;
    const active = id === state.rune;
    const progress = r.level < 3 ? r.xp + '/' + RUNE_STEPS[r.level] : 'MAX';
    const detail = '+' + r.power + ' ' + r.effect + '. ' +
      (ready ? 'Цель — «' + state.grid[r.col].name + '». ' : '') +
      (r.level < 3 ? 'До уровня осталось срабатываний — ' + (RUNE_STEPS[r.level] - r.xp) + '. Награда за уровень — ' + RUNE_LEVEL_GOLD + ' золота.' : 'Высший уровень.');
    return `<button type="button" class="rune-choice ${id} ${ready ? 'ready' : ''}" data-rune="${id}"
      aria-pressed="${active}" title="${detail}" ${disabled ? 'disabled' : ''}>
      ${ico(r.icon)}<span><strong>${r.name} <b>+${r.power} ${id === 'guard' ? 'к силе' : 'к урону'}</b><small>${progress}</small></strong>
      <span>${r.hint}</span></span></button>`;
  }).join('');
  if (html !== lastRuneHtml || lastRuneBox !== box) {
    lastRuneHtml = html;
    lastRuneBox = box;
    box.innerHTML = html;
    for (const btn of box.querySelectorAll('button')) btn.onclick = () => renderContext.selectRune(btn.dataset.rune);
  }
}

function updateUI() {
  const { state, meta, run } = renderContext;
  const forecast = forecastTurn(state, meta);
  renderSkills();
  renderTactics(state, forecast);
  renderRobe();
  updateHpBar('playerHp', 'playerHpText', state.playerHp, state.playerMaxHp, 'player');
  updateHpBar('enemyHp', 'enemyHpText', state.enemyHp, state.enemyMaxHp, 'enemy');
  const frosted = state.enemyFrost.turns > 0;
  const effAtk = Math.max(1, state.enemyAtk - (frosted ? state.enemyFrost.amt : 0));
  document.getElementById('enemyAtkText').innerHTML = effAtk + (frosted ? ' ' + ico('snow') : '');
  document.getElementById('enemyTitle').innerHTML = state.enemy.name;
  updateEnemyPortrait(state.enemy);
  document.getElementById('movesText').textContent = `${state.movesLeft}/${state.maxMoves}`;
  document.getElementById('turnText').textContent = state.turn;
  document.getElementById('battleText').textContent = run.wins + 1;
  document.getElementById('previewDmg').textContent = formatExpectedMetric(forecast.totals.damage);
  document.getElementById('previewHeal').textContent = formatForecastNumber(forecast.totals.heal);
  document.getElementById('previewBlock').textContent = formatForecastNumber(forecast.totals.block);
  document.getElementById('previewIncoming').textContent = formatForecastNumber(forecast.totals.incomingLoss);
  // Рекорд (лучший забег) в HUD: столько врагов убито за одну кампанию (3 жизни)
  document.getElementById('recordText').textContent = meta.best || 0;
  document.getElementById('goldText').textContent = meta.gold;

  // Жизни кампании в HUD (кнопка открывает меню кампании)
  const campaign = renderContext.campaign;
  if (campaign) {
    const livesEl = document.getElementById('livesText');
    if (livesEl) livesEl.textContent = campaign.lives;
    const chip = document.getElementById('campaignBtn');
    if (chip && chip.classList) chip.classList.toggle('low', campaign.lives <= 1);
  }

  const blockTag = document.getElementById('blockTag');
  if (state.block > 0) {
    blockTag.innerHTML = `${ico('shield')} Блок ${state.block}`;
    blockTag.classList.remove('hidden');
  } else {
    blockTag.classList.add('hidden');
  }

  const poisonTag = document.getElementById('poisonTag');
  if (state.enemyPoison.turns > 0) {
    poisonTag.innerHTML = `${ico('skull')} Яд −${state.enemyPoison.dmg} · ${state.enemyPoison.turns} х.`;
    poisonTag.classList.remove('hidden');
  } else {
    poisonTag.classList.add('hidden');
  }

  const frostTag = document.getElementById('frostTag');
  if (frosted) {
    frostTag.innerHTML = `${ico('snow')} Атака −${state.enemyFrost.amt} · ${state.enemyFrost.turns} х.`;
    frostTag.classList.remove('hidden');
  } else {
    frostTag.classList.add('hidden');
  }

  const stunTag = document.getElementById('stunTag');
  if (state.enemyStun) {
    stunTag.innerHTML = `${ico('web')} Оглушён`;
    stunTag.classList.remove('hidden');
  } else {
    stunTag.classList.add('hidden');
  }

  const shieldTag = document.getElementById('shieldTag');
  if ((state.enemyShield || 0) > 0) {
    shieldTag.innerHTML = `${ico('shield')} Щит: ${state.enemyShield}`;
    shieldTag.classList.remove('hidden');
  } else {
    shieldTag.classList.add('hidden');
  }

  const pPoisonTag = document.getElementById('playerPoisonTag');
  if (state.playerPoison.turns > 0) {
    pPoisonTag.innerHTML = `${ico('skull')} Яд −${state.playerPoison.dmg} · ${state.playerPoison.turns} х.`;
    pPoisonTag.classList.remove('hidden');
  } else {
    pPoisonTag.classList.add('hidden');
  }

  // Тултип со способностями врага (наведение/тап)
  const tipHtml = enemyTipHtml();
  document.getElementById('enemyTip').innerHTML = svgify(tipHtml);
  document.getElementById('enemyPanel').title =
    'Способности врага:\n' + tipHtml.replace(/<br>/g, '\n');

  // Кнопка «Обмен» убрана: обмен плиток — навык «Обмен» в панели навыков (renderSkills).
  const inBattle = state.phase === 'battle';

  const endBtn = document.getElementById('endTurn');
  endBtn.disabled = !inBattle || state.busy || state.gameOver;
  endBtn.classList.toggle('pulse', inBattle && state.movesLeft === 0 && !state.busy && !state.gameOver);

  // Индикатор акта рядом с номером боя
  const app = document.getElementById('app');
  if (app) app.dataset.arena = state.enemy.boss ? 'boss' : state.enemy.elite ? 'elite' : 'battle';
  const actText = document.getElementById('actText');
  if (actText && run.map) actText.textContent = run.map.act;
}

function renderShop() {
  const { state, meta, run } = renderContext;
  // Видимостью оверлеев управляет сама лавка: карта/драфт/окно выбора/костёр/колода
  // закрываются, а #shopOverlay показывается. Без этого pickOverlay оставался висеть
  // после кузнеца (или «Отмены»), фаза уже shop — и кнопки переставали отвечать.
  hideOverlays();
  const shopOv = document.getElementById('shopOverlay');
  if (shopOv) shopOv.classList.remove('hidden');
  const act = (run.map && run.map.act) || 1;
  const box = document.getElementById('shopOffers');
  box.innerHTML = '';
  state.shopOffers.forEach((offer, idx) => {
    const lv = offer.lv || 1;
    const base = offer.costs ? offer.costs[Math.min(lv - 1, offer.costs.length - 1)] : offer.cost;
    const cost = shopPrice(base, act);
    const desc = (offer.lvText ? offer.lvText(lv) : offer.desc)
      .replace(' (до конца забега)', '');
    const group = goodGroup(offer);
    const grp = groupInfo(group);
    const duration = inventoryDuration(offer, lv);
    // Группа товара — на виду: пассивное улучшение / расходник / реликвия / активный навык.
    const badges = [`<span class="offer-group">${grp.icon} ${grp.name}</span>`];
    if (group === 'upgrade') badges.push(`<span class="lv">ур. ${lv}${offer.maxLv ? `/${offer.maxLv}` : ''}</span>`);
    else if (group === 'skill' && offer.costs) badges.push(`<span class="lv">ур. ${lv}${offer.maxLv ? `/${offer.maxLv}` : ''}</span>`);
    else if (offer.rare) badges.push(`<span class="lv">${ico('star')} редкий</span>`);
    // Навык при полной панели (4 слота) не продаётся: кнопка заблокирована с подсказкой причины
    let blockedReason = '';
    if (group === 'skill') {
      const acquire = skillAcquireState(meta, offer);
      if (!acquire.ok) blockedReason = skillBlockedBuyText(acquire);
    }
    const btn = document.createElement('button');
    btn.className = 'offer' + (offer.rare ? ' rare' : '') + ` offer-${group}`;
    btn.innerHTML = `<span class="offer-head"><b>${svgify(offer.name)}</b>${badges.join('')}</span>` +
      `<span class="offer-desc">${svgify(desc)}</span>` +
      `<span class="offer-foot"><span class="offer-dur">⏳ ${svgify(duration)}</span><span class="cost">${ico('coin')} ${cost}</span></span>`;
    btn.disabled = meta.gold < cost || !!blockedReason;
    if (blockedReason) btn.title = blockedReason;
    btn.onclick = () => renderContext.onPurchase(offer, idx, lv, cost);
    box.appendChild(btn);
  });
  if (!state.shopOffers.length) box.innerHTML = '<div class="inv-empty">Прилавок пуст. Обнови его или иди дальше.</div>';
  document.getElementById('shopGold').textContent = meta.gold;
  document.getElementById('goldText').textContent = meta.gold;
  const stats = document.getElementById('shopStats');
  if (stats) {
    const depthPct = Math.round((depthMarkup(act) - 1) * 100);
    stats.innerHTML = `<span>Победы: <b>${meta.wins}</b></span><span>Рекорд: <b>${meta.best || 0}</b></span><span>Трофеи: <b>${run.draftsTaken || 0}</b></span>` +
      (depthPct > 0
        ? `<span class="depth-note" title="Чем глубже акт, тем дороже товары и услуги">Наценка глубины: <b>+${depthPct}%</b></span>`
        : '');
  }

  // ===== Услуги лавки: обновление прилавка и кузнец =====
  const rerollCost = rerollPrice(state.shopRerolls || 0, act);
  const rerollBtn = document.getElementById('shopRerollBtn');
  if (rerollBtn) {
    const free = meta.freeRerolls || 0;
    rerollBtn.innerHTML = free > 0
      ? `🗺 Обновить бесплатно · карт ${free}`
      : `🔄 Обновить прилавок · ${ico('coin')} ${rerollCost}`;
    rerollBtn.disabled = free > 0 ? false : meta.gold < rerollCost;
  }
  const smithCost = smithPrice(run.smithUsed || 0, act);
  const smithBtn = document.getElementById('shopSmithBtn');
  if (smithBtn) {
    smithBtn.innerHTML = `🔨 Кузнец · +1 к силе · ${ico('coin')} ${smithCost}`;
    smithBtn.disabled = meta.gold < smithCost;
  }
}

/* Значок слота рюкзака: ведущий эмодзи названия → пиксельная иконка (#ic-*), если она
   есть в EMOJI_ICON; иначе эмодзи крупным шрифтом (.inv-em), а если название без эмодзи —
   иконка группы товара. Раньше всё, что не мапилось в пиксель-иконку, рисовалось
   10-пиксельным шрифтом слота и выглядело как тёмное пятно. */
function invSlotIcon(it) {
  const first = String(it.name || '').trim().split(' ')[0] || '';
  const mapped = svgify(first);
  if (mapped.includes('<svg')) return mapped;
  const lead = first.replace(/[\uFE0F\u200D]/g, '');
  const letters = /^[\p{L}\p{N}]+$/u.test(lead);
  if (lead && !letters) return `<span class="inv-em">${lead}</span>`;
  const grp = it.group ? groupInfo(it.group) : null;
  return `<span class="inv-em">${grp ? grp.icon : '🎒'}</span>`;
}

function firstTrophyPromise() {
  const { state, run } = renderContext;
  if (!state || !run || state.phase !== 'battle' || state.gameOver) return null;
  if (run.wins !== 0) return null; // только первый бой забега
  if (!Array.isArray(run.deck) || run.deck.length !== 15) return null;
  return 'За победу — 3 плитки на выбор.';
}

let invPromiseShown = '';
// Подсказка в пустом рюкзаке зависит от боя и фазы: обновляем её при отрисовке боя.
function syncInventoryPromise() {
  const { meta } = renderContext;
  if (!meta || !Array.isArray(meta.inventory) || meta.inventory.length) return;
  const text = firstTrophyPromise() || '';
  if (text === invPromiseShown) return;
  renderInventory();
}

function renderInventory(highlightLast) {
  const { meta } = renderContext;
  const list = document.getElementById('invList');
  hideInvTip();
  if (!meta.inventory.length) {
    // Пустой рюкзак — сетка пунктирных слотов-заглушек (как у навыков): видно,
    // куда встанут покупки, и правая колонка не выглядит пустой (как в макете).
    const slots = Array.from({ length: 8 }, () => '<div class="inv-slot inv-slot-empty"></div>').join('');
    const promise = firstTrophyPromise();
    invPromiseShown = promise || '';
    list.innerHTML = `<div class="inv-grid">${slots}</div><div class="inv-empty">Покупки из лавки появятся здесь</div>` +
      (promise ? `<div class="inv-promise">${svgify(promise)}</div>` : '');
    return;
  }
  invPromiseShown = '';
  const lastIndex = meta.inventory.length - 1;
  list.innerHTML = meta.inventory.map((it, i) => {
    const count = it.count > 1 ? ` ×${it.count}` : '';
    const dur = it.duration ? ` · ${it.duration}` : '';
    const plain = `${it.name}${count} — ${it.effect}${dur}`.replace(/"/g, '');
    const fresh = highlightLast && i === lastIndex ? ' inv-new' : '';
    const group = it.group ? ` inv-${it.group}` : '';
    const badge = it.count > 1 ? `<span class="inv-count">×${it.count}</span>` : '';
    // Подсказка — своя (фиксированный #invTip), поэтому вместо title используем aria-label:
    // иначе поверх неё всплывал бы ещё и системный тултип браузера.
    return `<div class="inv-slot${group}${fresh}" tabindex="0" role="button" aria-label="${plain}">${invSlotIcon(it)}${badge}</div>`;
  }).join('');
  // Рюкзак прокручивается по горизонтали: новый предмет встаёт в конец списка, поэтому показываем его
  list.scrollLeft = list.scrollWidth;
  // Подсказка по наведению/фокусу/тапу — фиксированный слой #invTip (не обрезается скроллом рюкзака)
  [...list.children].forEach((slot, i) => {
    const it = meta.inventory[i];
    if (!it || !slot.classList.contains('inv-slot')) return;
    slot.addEventListener('mouseenter', () => showInvTip(slot, it));
    slot.addEventListener('mouseleave', hideInvTip);
    slot.addEventListener('focus', () => { if (!modalOpen()) showInvTip(slot, it); });
    slot.addEventListener('blur', hideInvTip);
    slot.addEventListener('click', ev => {
      ev.stopPropagation();
      const tip = document.getElementById('invTip');
      if (tip.classList.contains('hidden') || tip.dataset.for !== it.name) showInvTip(slot, it);
      else hideInvTip();
    });
  });
}

// Тултип разбивки «Урон / Лечение / Блок в этом ходу»
const previewTip = document.getElementById('previewTip');
function showPreviewTip(ev) {
  previewTip.innerHTML = svgify(previewTipHtml());
  previewTip.classList.remove('hidden');
  const row = ev && ev.currentTarget ? ev.currentTarget : document.getElementById('rowDmg');
  // Та же привязка, что у подсказок плиток: над строкой, а если сверху не влезает — под ней,
  // и всегда с отступом 8px от краёв окна (раньше правый край мог уехать за экран).
  placeTooltip(previewTip, row);
}
function hidePreviewTip() { previewTip.classList.add('hidden'); }

// Экран итогов. mode = 'run' — забег окончен, но жизни ещё есть («Продолжить с новой жизнью»);
// mode = 'campaign' — жизни кампании исчерпаны («Новая кампания»).
// Статистика всегда от только что закончившегося забега (run сбрасывается лишь при старте нового).
function renderResult(mode = 'run') {
  const { state, meta, run } = renderContext;
  const campaign = renderContext.campaign || { lives: 0, maxLives: 0 };
  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(value);
  };
  const campaignOver = mode === 'campaign' || (campaign.lives || 0) <= 0;
  const reason = run.defeatReason || 'Враги оказались сильнее.';
  const enemyLine = state && state.enemy ? `${state.enemy.icon} ${state.enemy.name}` : '';

  const kicker = document.getElementById('resultKicker');
  if (kicker) {
    kicker.innerHTML = `${ico(campaignOver ? 'skull' : 'heart')} ${campaignOver ? 'Кампания окончена' : 'Жизнь потеряна'}`;
  }
  setText('resultTitle', campaignOver ? 'Кампания завершена' : 'Сводка забега');
  setText('resultReason', enemyLine ? `${enemyLine} · ${reason}` : reason);
  setText('resultWins', run.wins);
  setText('resultTurns', run.turns);
  setText('resultDamageDealt', run.damageDealt);
  setText('resultDamageTaken', run.damageTaken);
  setText('resultGold', run.goldEarned);
  setText('resultItems', run.itemsBought);
  setText('resultRecord', `Рекорд за 3 жизни — ${meta.best || 0}`);
  setText('resultLives', campaignOver
    ? 'Жизни закончились. В новой кампании снова будет 3 жизни.'
    : `Жизни — ${campaign.lives} из ${campaign.maxLives}. Бой начнётся заново. Потеряно 30% золота.`);
  // Фактические остатки (P1.3): HP и щит врага, причина поражения уже в resultReason.
  const enemyNow = state && state.enemy ? state.enemy : null;
  const enemyHp = state ? Math.max(0, state.enemyHp || 0) : 0;
  const enemyMax = state && state.enemyMaxHp ? state.enemyMaxHp : (enemyNow ? enemyNow.hp : 0);
  const shieldLeft = state ? Math.max(0, state.enemyShield || 0) : 0;
  const enemyBits = [];
  if (enemyNow) {
    enemyBits.push(`Враг: ${enemyNow.icon || ''} ${enemyNow.name}`);
    enemyBits.push(`осталось ${enemyHp}/${enemyMax} HP`);
    if (shieldLeft > 0) enemyBits.push(`щит ${shieldLeft}`);
  }
  setText('resultEnemy', enemyBits.join(' · '));
  // Сохранность колоды показываем ТОЛЬКО когда повтор доступен (жизни ещё есть)
  setText('resultDeck', !campaignOver
    ? `Колода сохранена. Все ${(run.deck || []).length} плиток, заточки и вещи остаются.`
    : '');
  // «Летопись» (P2.2): одна ещё не выполненная цель (приоритет — доступной по колоде),
  // после трёх отметок — золотая рамка итогов. Только текст/классы: ни RNG, ни сил, ни золота.
  const lore = renderContext.lore;
  const goal = loreNextGoal(lore, run.deck || []);
  setText('resultGoal', goal ? goal.goal : '');
  const doneAll = loreComplete(lore);
  const frame = document.getElementById('resultFrame');
  if (frame && frame.classList) frame.classList.toggle('hidden', !doneAll);
  const overlayEl = document.getElementById('resultOverlay');
  if (overlayEl && overlayEl.classList) overlayEl.classList.toggle('record-frame', doneAll);

  const overlay = document.getElementById('resultOverlay');
  if (overlay) overlay.classList.remove('hidden');
  const app = document.getElementById('app');
  if (app) app.inert = true;
  const btn = document.getElementById('resultRestart');
  if (btn) {
    btn.innerHTML = `${ico('restart')} ${campaignOver ? 'Новая кампания' : 'Повторить бой'}`;
    btn.focus({ preventScroll: true });
  }
}

function hideResult() {
  const overlay = document.getElementById('resultOverlay');
  if (overlay) overlay.classList.add('hidden');
  const app = document.getElementById('app');
  if (app) app.inert = false;
}

/* Подсказка золота (P0.3): бонус к награде за оставшиеся HP — по действующему правилу
   hpRewardBonus (floor(HP / HP_PER_REWARD_GOLD)). Текст ставится один раз при загрузке. */
const goldChip = document.getElementById('goldChip');
if (goldChip) {
  goldChip.title = `Золото. За победу: +1 🪙 за каждые ${HP_PER_REWARD_GOLD} оставшихся HP`;
}

const soundBtn = document.getElementById('soundBtn');
function renderSoundBtn() {
  const { meta } = renderContext;
  soundBtn.innerHTML = `${ico(meta.sound ? 'sound-on' : 'sound-off')}<span>${meta.sound ? 'Звук вкл' : 'Звук выкл'}</span>`;
  soundBtn.classList.toggle('is-off', !meta.sound);
}


/* ===== Сага: карта, трофеи, колода, костёр ===== */

// Контекст плиток колоды: типовые улучшения (на все копии id) + заточки отдельных копий
// (run.deckUps — массив, параллельный run.deck; кузнец/костёр точат конкретную копию).
function deckContext() {
  const { meta, run } = renderContext;
  return { upgrades: meta.upgrades, ups: run.deckUps || [], meta };
}

// Плюс-заточка конкретной копии колоды (для мини-плиток выбора/просмотра).
function deckUpsAt(run, i) {
  return (Array.isArray(run.deckUps) && Number.isFinite(run.deckUps[i]) && run.deckUps[i]) || 0;
}

function tileMini(id, context, extraClass = '', options = {}) {
  const def = tileDef(id);
  if (!def) return '';
  const t = makeTile(id, { ...context, up: options.up || 0 });
  const spr = tileSpriteStyle(id);
  const face = spr
    ? `<span class="tile-art" style="${spr}"></span>`
    : tileGlyphHtml(id, def);
  const plus = options.plus || 0;
  const locked = !!options.locked;
  const rarity = RARITIES[t.rarity] || RARITIES.common;
  const power = `<b class="p-${t.type}">${tileStatText(t)}</b>`;
  const cls = ['tile-mini', extraClass, `rarity-${t.rarity}`, plus > 0 ? 'trained' : '', locked ? 'locked' : '']
    .filter(Boolean).join(' ');
  const title = `${t.name} · ${rarity.name}: ${tileSummary(t)}${plus > 0 ? ` (заточено +${plus})` : ''}${locked ? ' — не точится' : ''}`;
  const idxAttr = Number.isInteger(options.idx) ? ` data-idx="${options.idx}"` : '';
  return `<button type="button" class="${cls}" data-id="${id}"${idxAttr} data-rarity="${t.rarity}"${plus > 0 ? ` data-plus="+${plus}"` : ''}${locked ? ' disabled' : ''} title="${title}">
    <span class="mini-face">${face}</span><span class="tile-mini-name">${t.name}</span><span class="tile-mini-power">${power}</span></button>`;
}

// Короткая подпись-характеристика плитки для карточки трофея и мини-плитки.
function tileStatText(t) {
  if (t.type === 'boost') return `+${t.boost}`;
  if (t.id === 'chaos') return `${t.power + 1}–${t.power + 7}`; // заточка сдвигает диапазон броска
  if (t.type === 'amplify') return '×2';
  if (t.type === 'curse') return '—';
  if (t.type === 'reflect' || t.type === 'stun') return '40%';
  if (t.type === 'trap') return `−${t.power}`;
  return `${t.power}`;
}

function bindTileMiniClicks(container, handler) {
  [...container.querySelectorAll('.tile-mini')].forEach(el => {
    // Путь из окна выбора колоды передаёт индекс копии (заточка/замена конкретной копии);
    // без data-idx — прежний вызов по id.
    el.onclick = () => handler(el.dataset.idx !== undefined ? Number(el.dataset.idx) : el.dataset.id);
  });
}

/* Карта акта: узлы и пути (SVG-линии + HTML-кнопки узлов) */
function renderMap() {
  const { run, meta } = renderContext;
  const map = run.map;
  const ov = document.getElementById('mapOverlay');
  const canvas = document.getElementById('mapCanvas');
  if (!ov || !canvas || !map) return;
  hideOtherOverlays('mapOverlay');

  const avail = availableNodes(map).map(n => n.id);
  const nodeById = id => map.nodes.find(n => n.id === id);
  const lines = map.generatedLinks.map(({ from, to }) => {
    const a = nodeById(from), b = nodeById(to);
    const isDone = a.visited && b.visited;
    const isAvail = from === map.currentId && avail.includes(to);
    const cls = isAvail ? 'link-avail' : (isDone ? 'link-done' : 'link-idle');
    return { a, b, cls };
  }).map(({ a, b, cls }) =>
    `<line class="${cls}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" vector-effect="non-scaling-stroke"/>`).join('');

  // Ранняя гарантия «Обмена»: подпись только на ДОСТУПНОМ узле первой лавки (P0.3).
  const swapPromise = firstShopSwapPromise({ meta, run });
  const nodesHtml = map.nodes.map(n => {
    const t = NODE_TYPES[n.type] || { icon: '•', name: n.type, hint: '' };
    const isAvail = avail.includes(n.id);
    const isBoss = n.type === 'boss';
    const cls = [
      'map-node',
      `type-${n.type}`,
      isAvail ? 'avail' : (n.visited ? (n.id === map.currentId ? 'current' : 'done') : 'locked'),
    ].join(' ');
    // Босс подписан номером акта; силуэт короны выделен (P1.3). Пути и легенда не закрываются.
    const label = isBoss ? `Босс · Акт ${map.act}: ${t.hint}` : `${t.name}: ${t.hint}`;
    const bossTag = isBoss ? `<span class="node-label">Босс · Акт ${map.act}</span>` : '';
    const promiseTag = n.type === 'shop' && isAvail && swapPromise
      ? `<span class="node-promise">${ico('swap')} ${swapPromise.name.replace(/^[^\p{L}]+/u, '')} · ${swapPromise.price} ${ico('coin')} · ` +
        `${swapPromise.enough ? 'Хватает' : `не хватает ${swapPromise.missing}`}</span>`
      : '';
    // У босса — векторный силуэт короны (символ #ic-crown), а не эмодзи: читается на любом шрифте
    const iconHtml = isBoss ? `<span class="node-ico node-crown">${ico('crown')}</span>` : `<span class="node-ico">${t.icon}</span>`;
    return `<button type="button" class="${cls}" style="left:${n.x}%;top:${n.y}%" data-id="${n.id}" aria-label="${label}" title="${label}" ${isAvail ? '' : 'disabled'}>
      ${iconHtml}
      ${bossTag}${promiseTag}
      ${n.visited && n.id !== map.currentId ? '<span class="node-check">✓</span>' : ''}
    </button>`;
  }).join('');

  canvas.innerHTML = `<svg class="map-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>` + nodesHtml;
  // Легенда: типы узлов (из NODE_TYPES) + смысл линий маршрута (доступно / пройдено / впереди)
  const legend = document.getElementById('mapLegend');
  if (legend) {
    const items = Object.entries(NODE_TYPES).map(([type, t]) =>
      `<span class="legend-item"><span class="legend-ico">${t.icon}</span>${t.name}</span>`).join('');
    legend.innerHTML = items +
      '<span class="legend-routes">' +
      '<span class="legend-item"><i class="legend-line lg-avail"></i>доступно</span>' +
      '<span class="legend-item"><i class="legend-line lg-done"></i>пройдено</span>' +
      '<span class="legend-item"><i class="legend-line lg-idle"></i>впереди</span>' +
      '</span>';
  }
  document.getElementById('mapTitle').textContent = `Карта подземелья · Акт ${map.act}`;
  [...canvas.querySelectorAll('.map-node.avail')].forEach(el => {
    el.onclick = () => renderContext.onMapNode(el.dataset.id);
  });
  ov.classList.remove('hidden');
}

/* Трофей: 3 карточки-предложения */
function renderDraft() {
  const { state, run, meta } = renderContext;
  const ov = document.getElementById('draftOverlay');
  const box = document.getElementById('draftOffers');
  if (!ov || !box || !state.draft) return;
  hideOtherOverlays('draftOverlay');
  const ctx = deckContext();
  const loot = document.getElementById('lootInfo');
  const discovery = state.draft.discovery ? ' • Бестиарий ' + renderContext.bestiary.defeated.length + '/' + ENEMIES.length : '';
  if (loot) loot.textContent = state.draft.reward != null
    ? 'Победа за ' + state.turn + ' ' + turnsWord(state.turn) + '   ·   +' + state.draft.reward + ' золота   ·   ' + state.playerHp + ' HP' + discovery
    : '';
  const titles = {
    battle: '🎁 Трофей победителя',
    elite: '💎 Трофей элиты',
    boss: '👑 Трофей Владыки',
    treasure: '💎 Сокровищница',
  };
  document.getElementById('draftTitle').textContent = titles[state.draft.source] || '🎁 Трофей';
  document.getElementById('draftHint').textContent = state.draft.premium
    ? 'Выбери одну плитку. Шанс эпических и легендарных выше.'
    : 'Выбери одну плитку взамен старой.';
  box.innerHTML = state.draft.offers.map((id, idx) => {
    const t = makeTile(id, ctx);
    const def = tileDef(id);
    const rarity = RARITIES[t.rarity] || RARITIES.common;
    const copies = (run.deck || []).filter(x => x === id).length;
    // «Эхо»: пример с двумя боевыми соседями и фактический бонус из правил (P0.3).
    const echoNote = id === 'echo'
      ? `<span class="draft-extra">Пример — меч · Эхо · меч → +${ECHO_BONUS_BY_NEIGHBOR * 2} к силе</span>`
      : '';
    return `<button type="button" class="draft-card rarity-${t.rarity}" data-idx="${idx}" data-rarity="${t.rarity}">
      <span class="draft-face">${tileSpriteStyle(id) ? '<span class="tile-art" style="' + tileSpriteStyle(id) + '"></span>' : tileGlyphHtml(id, def)}</span>
      <span class="draft-name">${def.name}<span class="draft-rarity rarity-${t.rarity}">${rarity.name}</span></span>
      <span class="draft-stat p-${t.type}">${tileStatText(t)}</span>
      <span class="draft-desc">${tileSummary(t)}</span>
      ${echoNote}
      <span class="draft-copies">${copies ? `В колоде уже есть ${copies}` : 'Новая для колоды'}</span>
    </button>`;
  }).join('');
  [...box.querySelectorAll('.draft-card')].forEach(el => {
    el.onclick = () => renderContext.onDraftOffer(parseInt(el.dataset.idx, 10));
  });
  // Обновление трофея: одна разведывательная карта = один реролл за драфт
  const rerollBtn = document.getElementById('draftReroll');
  if (rerollBtn) {
    const free = meta.freeRerolls || 0;
    const done = !!state.draft.rerolled;
    rerollBtn.innerHTML = done
      ? '🗺 Трофей уже обновлён'
      : (free > 0 ? `🗺 Обновить трофей (карт: ${free})` : 'Для обновления нужна разведывательная карта');
    rerollBtn.disabled = done || free <= 0;
  }
  ov.classList.remove('hidden');
}

/* Выбор плитки колоды: жертва трофея / тренировка / кузнец */
function renderPick() {
  const { state, run, meta } = renderContext;
  const ov = document.getElementById('pickOverlay');
  const box = document.getElementById('pickTiles');
  if (!ov || !box || !state.pick) return;
  hideOtherOverlays('pickOverlay');
  const purpose = state.pick.purpose;
  const headers = {
    replace: 'Кого заменить в колоде?',
    train: 'Какую плитку тренируем?',
    smith: 'Что заточит кузнец?',
    evolve: 'Преображение у костра',
  };
  document.getElementById('pickTitle').textContent = headers[purpose] || 'Выбор плитки';
  const act = (run.map && run.map.act) || 1;
  let hint = '';
  if (purpose === 'replace' && state.draft && state.draft.picked) {
    const t = makeTile(state.draft.picked, deckContext());
    hint = `Какую плитку заменить на ${tileDef(state.draft.picked).icon} <b>«${t.name}»</b>?`;
  } else if (purpose === 'train') {
    hint = 'Выбери плитку для усиления на <b>+1</b>.' +
      '<br><small>Тёмные плитки усилить нельзя.</small>';
  } else if (purpose === 'smith') {
    const cost = smithPrice(run.smithUsed || 0, act);
    hint = `<b>+1 к силе</b> за <b>${cost}</b> 🪙 · У тебя <b>${meta.gold}</b> 🪙` +
      '<br><small>Заточка только для выбранной копии. «Сеть» не точится.</small>';
  }
  document.getElementById('pickHint').innerHTML = svgify(hint);
  const ctx = deckContext();
  box.classList.toggle('evolutions', purpose === 'evolve');
  if (purpose === 'evolve') {
    document.getElementById('pickHint').textContent = 'Выбери превращение. Заточка сохранится.';
    box.innerHTML = run.deck.map((id, i) => {
      const to = evolutionFor(run.deck, i);
      if (!to) return '';
      const up = deckUpsAt(run, i);
      const tile = makeTile(to, { ...ctx, up });
      const sprite = tileSpriteStyle(to);
      const face = sprite ? '<span class="tile-art" style="' + sprite + '"></span>' : tileGlyphHtml(to, tile);
      return `<button class="tile-mini evolve" type="button" data-idx="${i}">
        <span class="mini-face">${face}</span>
        <span><b>${tileDef(id).name}${up ? ' +' + up : ''} → ${tile.name} · ${tileStatText(tile)}</b>
        <span>${tileSummary(tile)}</span></span></button>`;
    }).join('');
    bindTileMiniClicks(box, renderContext.onDeckTile);
    ov.classList.remove('hidden');
    return;
  }
  const upgradeMode = purpose === 'smith' || purpose === 'train';
  // Каждая копия показывается отдельно со своей заточкой: кузнец/костёр точат выбранную копию,
  // вторая копия той же плитки не меняется (раньше точились все копии разом).
  box.innerHTML = (run.deck || []).map((id, i) => tileMini(id, ctx, 'pickable', {
    plus: deckUpsAt(run, i),
    up: deckUpsAt(run, i),
    idx: i,
    locked: upgradeMode && !isUpgradable(id),
  })).join('');
  bindTileMiniClicks(box, renderContext.onDeckTile);
  ov.classList.remove('hidden');
}

/* Костёр */
function renderCampfire() {
  const { state } = renderContext;
  const ov = document.getElementById('campfireOverlay');
  if (!ov) return;
  hideOtherOverlays('campfireOverlay');
  const heal = campfireHeal(state.playerMaxHp);
  const actual = Math.min(heal, state.playerMaxHp - state.playerHp);
  document.getElementById('campfireHeal').innerHTML =
    `🛌 <b>Отдых</b> — восстановить ${actual} HP<br><small>До ${Math.round(CAMPFIRE_HEAL_RATIO * 100)}% от запаса здоровья</small>`;
  const evolve = document.getElementById('campfireEvolve');
  const deck = renderContext.run.deck;
  const choices = deck.filter((_,i) => evolutionFor(deck,i)).length;
  evolve.disabled = !choices;
  evolve.innerHTML = '<b>◆ Преображение</b> — изменить плитку<br><small>' +
    (choices ? 'Можно преобразить ' + choices + ' из 15 плиток. Заточка сохранится.' : 'Нет подходящих плиток') + '</small>';
  document.getElementById('campfireTrain').innerHTML =
    `🔨 <b>Тренировка</b> — +1 к силе плитки<br><small>До конца забега</small>`;
  ov.classList.remove('hidden');
}

/* Просмотр колоды (кнопка «Колода» в шапке) и вкладка «Летопись» (P2.1).
   tab = 'deck' | 'lore'; вкладки переключаются кнопками в самом окне. */
let deckTab = 'deck';
function lorePanelHtml() {
  const lore = renderContext.lore;
  const rows = LORE_ORDER.map(id => {
    const mark = LORE_MARKS[id];
    const has = loreHas(lore, id);
    return `<div class="lore-mark ${has ? 'lore-open' : 'lore-locked'}" data-lore="${id}">` +
      `<span class="lore-ico">${mark.icon}</span>` +
      `<span class="lore-body"><b>${mark.name}</b><span>${mark.desc}</span></span>` +
      `<span class="lore-state">${has ? '✅ открыто' : '— не открыто'}</span></div>`;
  }).join('');
  const done = loreCount(lore);
  const tail = loreComplete(lore)
    ? '<div class="lore-note">Все три приёма выполнены. Теперь у окна итогов золотая рамка.</div>'
    : '<div class="lore-note">Выполни три приёма, и у окна итогов появится золотая рамка.</div>';
  return rows + tail + `<div class="lore-count">Открыто: <b>${done}</b> из ${LORE_ORDER.length}</div>`;
}

function renderRobe() {
  const hero = document.getElementById('heroSprite');
  if (hero) hero.dataset.robe = renderContext.bestiary?.skin || 0;
}

function renderBestiary(panel, label) {
  const { bestiary, robes, wearRobe } = renderContext;
  const n = bestiary.defeated.length;
  label.textContent = 'Побеждено видов врагов — ' + n + ' из ' + ENEMIES.length + ' · Облики остаются навсегда';
  const skins = robes.map(({name, need}, i) =>
    `<button type="button" data-skin="${i}" aria-pressed="${i === bestiary.skin}" ${need > n ? 'disabled' : ''}>${name}${need > n ? ' · ' + need : ''}</button>`).join('');
  panel.innerHTML = '<div class="robes">' + skins + '</div><div class="bestiary">' +
    ENEMIES.map(e => {
      const known = bestiary.defeated.includes(e.id);
      return `<div class="beast ${known ? 'known' : ''}" title="${known ? e.traitDesc || 'Обычная атака' : 'Победи, чтобы открыть'}">
        <img src="${portraits.get(e.id)}" alt="">
        ${known ? e.name : '???'}</div>`;
    }).join('') + '</div>';
  for (const b of panel.querySelectorAll('[data-skin]')) b.onclick = () => {
    if (wearRobe(Number(b.dataset.skin))) {
      renderRobe();
      renderBestiary(panel, label);
    }
  };
}

function renderDeckView(tab = deckTab) {
  const { run } = renderContext;
  const ov = document.getElementById('deckOverlay');
  const box = document.getElementById('deckTiles');
  if (!ov || !box) return;
  deckTab = ['lore', 'bestiary'].includes(tab) ? tab : 'deck';
  const bestiaryTab = document.getElementById('deckTabBestiary');
  bestiaryTab.classList.toggle('active', deckTab === 'bestiary');
  bestiaryTab.setAttribute('aria-selected', String(deckTab === 'bestiary'));
  // Меню кампании — решение с подтверждением, колода — справочник: одно окно не должно
  // прятаться под другим (иначе Escape закрывал «не то» окно).
  const camp = document.getElementById('campaignOverlay');
  if (camp) camp.classList.add('hidden');
  const ctx = deckContext();
  const order = { attack: 0, vampire: 1, poison: 2, debuff: 3, heal: 4, cleanse: 5, block: 6, reflect: 7, stun: 8, gold: 9, boost: 10, curse: 11 };
  const entries = (run.deck || []).map((id, i) => ({ id, i }));
  const sorted = entries.slice().sort((a, b) => {
    const da = tileDef(a.id), db = tileDef(b.id);
    return (order[da.type] ?? 9) - (order[db.type] ?? 9) || da.name.localeCompare(db.name, 'ru');
  });
  const ups = Array.isArray(run.deckUps) ? run.deckUps : [];
  const trainedCount = ups.reduce((s, n) => s + (n || 0), 0);
  const tabDeck = document.getElementById('deckTabDeck');
  const tabLore = document.getElementById('deckTabLore');
  if (tabDeck && tabDeck.classList) {
    tabDeck.classList.toggle('active', deckTab === 'deck');
    tabDeck.setAttribute('aria-selected', deckTab === 'deck' ? 'true' : 'false');
  }
  if (tabLore && tabLore.classList) {
    tabLore.classList.toggle('active', deckTab === 'lore');
    tabLore.setAttribute('aria-selected', deckTab === 'lore' ? 'true' : 'false');
  }
  const loreBox = document.getElementById('lorePanel');
  const metaEl = document.getElementById('deckMeta');
  if (deckTab === 'bestiary') {
    box.classList.add('hidden');
    loreBox.classList.remove('hidden');
    renderBestiary(loreBox, metaEl);
    ov.classList.remove('hidden');
    return;
  }
  if (deckTab === 'lore') {
    box.innerHTML = '';
    if (box.classList) box.classList.add('hidden');
    if (loreBox) {
      loreBox.innerHTML = lorePanelHtml();
      loreBox.classList.remove('hidden');
    }
    if (metaEl) metaEl.innerHTML = `Разовые отметки за реальные приёмы · открыто <b>${loreCount(renderContext.lore)}</b> из ${LORE_ORDER.length}`;
    ov.classList.remove('hidden');
    return;
  }
  if (loreBox) loreBox.classList.add('hidden');
  if (box.classList) box.classList.remove('hidden');
  if (metaEl) {
    metaEl.innerHTML =
      `Трофеев влито: <b>${run.draftsTaken || 0}</b> · заточек копий: <b>${trainedCount}</b>` +
      (trainedCount ? ' · каждая копия качается отдельно' : '');
  }
  box.innerHTML = sorted.map(({ id, i }) => tileMini(id, ctx, '', { plus: deckUpsAt(run, i), up: deckUpsAt(run, i) })).join('');
  ov.classList.remove('hidden');
}

/* Меню кампании (кнопка с жизнями в шапке): жизни, рекорд и «Новая кампания» с подтверждением */
function renderCampaignMenu(armed = false) {
  const { campaign, meta } = renderContext;
  const ov = document.getElementById('campaignOverlay');
  if (!ov) return;
  // Просмотр колоды — справочное окно: уступает место меню кампании (Escape закрывает верхнее).
  const deckOv = document.getElementById('deckOverlay');
  if (deckOv) deckOv.classList.add('hidden');
  const c = campaign || { lives: 0, maxLives: 0 };
  const info = document.getElementById('campaignInfo');
  if (info) {
    info.innerHTML = `<span>Жизни <b>${c.lives}/${c.maxLives}</b></span><span>Победы <b>${meta.wins || 0}</b></span><span>Рекорд <b>${meta.best || 0}</b></span>` +
      (c.lives > 0 ? '' : ' · <b>жизни закончились</b>');
  }
  const btn = document.getElementById('campaignRestart');
  if (btn) {
    btn.innerHTML = armed
      ? 'Точно начать заново?'
      : `${ico('restart')} Новая кампания`;
    if (btn.classList) btn.classList.toggle('armed', !!armed);
  }
  ov.classList.remove('hidden');
}

function hideCampaignMenu() {
  const el = document.getElementById('campaignOverlay');
  if (el) el.classList.add('hidden');
  const btn = document.getElementById('campaignRestart');
  if (btn && btn.classList) btn.classList.remove('armed');
}

/* Окно «Продолжить» (P1.1): показывается при повторном открытии с валидным снимком партии.
   Текст — краткая сводка снимка (акт, бой, ход, фаза), выбор за игроком. */
function renderContinueMenu(summary) {
  const ov = document.getElementById('continueOverlay');
  if (!ov) return;
  const info = document.getElementById('continueInfo');
  if (info) info.textContent = summary || '';
  ov.classList.remove('hidden');
  hideTileTip(); hideInvTip(); hidePreviewTip(); hideSkillTip();
}

function hideContinueMenu() {
  const el = document.getElementById('continueOverlay');
  if (el) el.classList.add('hidden');
}

/* Скрыть все оверлеи саги */
function hideOverlays() {
  ['mapOverlay', 'draftOverlay', 'pickOverlay', 'campfireOverlay', 'deckOverlay', 'campaignOverlay', 'continueOverlay'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });
}

function hideOtherOverlays(exceptId) {
  ['mapOverlay', 'draftOverlay', 'pickOverlay', 'campfireOverlay', 'deckOverlay', 'campaignOverlay', 'shopOverlay', 'continueOverlay'].forEach(id => {
    if (id === exceptId) return;
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });
}

export {
  addLog, bannerHide, bannerShow, clearBoardFocus, clearTileFlash, enemyIntro, enemyTipHtml,
  floater, flash, hideInvTip, hidePreviewTip, hideResult, hideTileTip, plural, previewTipHtml,
  render, renderInventory,
  renderResult, renderShop, renderSoundBtn, setBoardFocus, sfx, showPreviewTip, shakeBoard, totalsRow, updateUI,
  renderMap, renderDraft, renderPick, renderCampfire, renderDeckView, hideOverlays,
  renderCampaignMenu, hideCampaignMenu,
  renderContinueMenu, hideContinueMenu,
  renderTutorial, showForecastDelta, clearForecastDelta, forecastDeltaSnapshot,
  heroStrikeAnim, enemyAttackAnim, enemyHitAnim, enemyBlockAnim, enemyDodgeAnim, enemyStunnedAnim,
  enemyMissAnim, reflectAnim, playerHitAnim, playerBlockAnim, playerBuffAnim, resetAnimations,
  skillCastAnim, enemyDeathAnim, heroDeathAnim, victoryBurst, boostChargeAnim,
};
