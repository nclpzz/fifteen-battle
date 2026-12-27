// Регрессии финального UI-аудита (этап 7): вёрстка без обрезки, читаемые значки,
// тултипы в пределах окна, окна не перекрывают друг друга, различимая боевая обратная связь.
// Часть проверок — по исходникам styles.css / render.js (как в tests/animations.test.mjs),
// часть — через DOM-заглушку (tests/dom-stub.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { ENEMIES } from '../src/data/enemies.js';

const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const renderSrc = fs.readFileSync(new URL('../src/ui/render.js', import.meta.url), 'utf8');
const stateSrc = fs.readFileSync(new URL('../src/game/state.js', import.meta.url), 'utf8');
const htmlSrc = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

installDomStub();
const state = await loadStateModule('uiaudit');
const render = await import('../src/ui/render.js');
const { makeTile } = await import('../src/game/board.js');

// ---------- Вёрстка: всё влезает, ничего не срезано ----------

test('бюджет высоты --tile учитывает панель навыков (низ экрана больше не срезается)', () => {
  const m = css.match(/--tile:\s*clamp\(54px,\s*min\(calc\(\(100dvh - (\d+)px\) \/ 4\)/);
  assert.ok(m, 'формула --tile на месте');
  const budget = Number(m[1]);
  assert.ok(budget >= 300 && budget <= 480,
    `обвязка занимает ${budget}px: колонки боковых панелей ушли из вертикального потока, узкий бюджет`);
});

test('навыки — иконки под доской (×2 размера), «Завершить ход» — под скиллбаром', () => {
  // Сводка хода — в левой колонке под героем; рюкзак — в правой под врагом
  assert.match(htmlSrc, /side-col left[\s\S]{0,1200}summary panel/);
  assert.match(htmlSrc, /side-col right[\s\S]{0,1200}backpack panel/);
  // Навыки — строка крупных иконок под доской (не в футере), скиллбар увеличен в 2 раза
  assert.match(css, /\.actions\s*\{[^}]*justify-content:\s*center;/);
  assert.match(css, /\.skill-strip\s*\{/);
  assert.match(css, /\.skill-bar\s*\{[^}]*flex-wrap:\s*nowrap;/);
  assert.match(css, /\.skill-btn\s*\{[^}]*width:\s*92px;/, 'слот навыка 92px (было 46px — увеличение в 2 раза)');
  assert.match(css, /\.skill-slot\s*\{[^}]*width:\s*92px;/, 'слот-обёртка тоже 92px');
  // Вся сцена (герой, поле, враг, инвентарь, кнопки) — по вертикальной середине окна
  assert.match(css, /\.stage\s*\{[^}]*align-content:\s*center;/, 'сцена центрирована по вертикали');
  // «Завершить ход» — одна, по центру, ПОД скиллбаром; «Поделиться» пока скрыта
  assert.match(htmlSrc, /skill-strip[\s\S]{0,600}class="actions"/, 'скиллбар выше кнопок');
  assert.match(htmlSrc, /id="shareBtn"[^>]*hidden/, 'кнопка «Поделиться» скрыта');
  // Футер — только журнал
  assert.match(css, /\.foot\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
});

test('у противников меняется портрет: не все бои используют спрайт гоблина', () => {
  assert.match(htmlSrc, /id="enemyPortrait"/);
  assert.match(renderSrc, /function updateEnemyPortrait\(enemy\)/);
  assert.match(renderSrc, /portrait\.dataset\.enemyId === enemy\.id/);
  assert.match(renderSrc, /portrait\.textContent = enemy\.icon \|\| '👾'/);
  assert.match(css, /#enemyPortrait\[data-sprite-kind="emoji"\]/);
  state.init();
  render.renderDeckView('bestiary');
  const book = document.getElementById('lorePanel').innerHTML;
  for (const e of ENEMIES) {
    const src = 'img/' + e.id + '_pixel.png';
    assert.ok(fs.existsSync(new URL('../' + src, import.meta.url)), src);
    assert.ok(book.includes(src), e.id);
    state.gameState.enemy = { ...e };
    render.updateUI();
    assert.ok(document.getElementById('enemyPortrait').innerHTML.includes(src), e.id);
  }
  document.getElementById('deckOverlay').classList.add('hidden');
});

test('рама поля держит ширину сетки 4×4, а не строки счётчиков', () => {
  assert.match(css, /\.board-wrap\s*\{[^}]*width:\s*max-content;/);
  assert.match(css, /\.board\s*\{[^}]*width:\s*max-content;[^}]*margin-inline:\s*auto;/);
  const meta = css.match(/\.board-meta\s*\{[^}]*\}/);
  assert.ok(meta, 'правило .board-meta на месте');
  assert.match(meta[0], /flex-wrap:\s*wrap;/, 'счётчики переносятся, а не растягивают раму');
  assert.match(meta[0], /width:\s*0;\s*min-width:\s*100%;/, 'ширина плашек не влияет на ширину рамы');
});

// ---------- Карта ----------

test('карта: у узлов плотная подложка, линии ниже узлов, легенда читаемая', () => {
  const node = css.match(/\.map-node\s*\{[^}]*\}/)[0];
  assert.match(node, /background-color:\s*#[0-9a-f]{3,6};/i,
    'без плотной подложки линии маршрута просвечивали сквозь скруглённые углы узла');
  const linksZ = css.match(/\.map-links\s*\{[^}]*z-index:\s*(\d+)/);
  const nodeZ = css.match(/\.map-node\s*\{[^}]*z-index:\s*(\d+)/);
  assert.ok(linksZ && nodeZ && Number(linksZ[1]) < Number(nodeZ[1]), 'линии под узлами');
  const legend = css.match(/\.map-legend\s*\{[^}]*font-size:\s*([\d.]+)px/);
  assert.ok(legend && Number(legend[1]) >= 12, 'легенда карты не мельче 12px');
  assert.match(css, /\.map-legend\s*\{[^}]*flex-wrap:\s*wrap;/, 'легенда переносится, а не обрезается');
});

// ---------- Трофеи и рюкзак ----------

test('описание трофея не обрезается по строкам', () => {
  const descRule = css.match(/\.draft-desc\s*\{[^}]*\}/);
  assert.ok(descRule, 'правило .draft-desc на месте');
  assert.doesNotMatch(descRule[0], /line-clamp|overflow:\s*hidden/, 'описания плиток должны читаться целиком');
  assert.match(descRule[0], /font-size:\s*11px/);
});

test('рюкзак: эмодзи-предметы крупные, подсказка одна (без дубля системного title)', () => {
  const em = css.match(/\.inv-slot\s+\.inv-em\s*\{[^}]*font-size:\s*([\d.]+)px/);
  assert.ok(em && Number(em[1]) >= 18, 'эмодзи в слоте рисуется крупно, а не 10-пиксельным шрифтом слота');
  assert.match(renderSrc, /function invSlotIcon\(/);
  assert.match(renderSrc, /role="button" aria-label="\$\{plain\}"/, 'подпись слота — aria-label, свой тултип один');
  assert.doesNotMatch(renderSrc, /role="button" title="\$\{plain\}"/, 'системный title больше не дублирует подсказку');
});

test('рюкзак: значок выбирается по эмодзи, а без него — по группе товара', () => {
  state.init();
  state.meta.inventory = [
    { id: 'scout', name: '🗺 Разведывательная карта', effect: '+1 реролл', group: 'consumable', duration: 'сразу', count: 2 },
    { id: 'sharpen', name: 'Заточка', effect: '+1 к силе', group: 'upgrade', duration: 'до конца забега', count: 1 },
    { id: 'temper', name: '🛡 Укрепление', effect: '+3 блока', group: 'upgrade', duration: 'до конца забега', count: 1 },
  ];
  render.renderInventory();
  const html = document.getElementById('invList').innerHTML;
  assert.match(html, /<span class="inv-em">🗺<\/span>/, 'эмодзи без пиксель-иконки — крупным шрифтом слота');
  assert.match(html, /class="inv-count">×2</, 'счётчик повторных расходников на месте');
  assert.match(html, /<svg class="ico"/, '🛡 мапится в пиксельную иконку щита');
  assert.match(html, /<span class="inv-em">⬆️<\/span>/, 'название без эмодзи получает иконку группы');
  assert.match(html, /aria-label="Заточка — \+1 к силе/, 'подсказка содержит название и эффект');
  assert.doesNotMatch(html, /title="/, 'системных title в слотах нет');
});

// ---------- Плитки: значки без «квадратиков» ----------

test('«Капкан» и «Эхо» рисуются пиксель-иконкой, а не пропущенным глифом', () => {
  assert.match(renderSrc, /'tile-snare':\s*\{\s*w:\s*12,\s*h:\s*12/);
  assert.match(renderSrc, /'tile-echo':\s*\{\s*w:\s*12,\s*h:\s*12/);
  assert.match(css, /\.tile-px\s*\{/);
  assert.ok((renderSrc.match(/tileGlyphHtml\(/g) || []).length >= 4,
    'tileGlyphHtml используется на поле, в мини-плитках и в карточке трофея');
});

test('плитка без спрайта: у snare/echo/chest/herb пиксель-символ, у остальных — эмодзи', () => {
  state.init();
  const st = state.gameState;
  const ctx = { upgrades: {}, meta: state.meta };
  st.grid[0] = makeTile('snare', ctx);
  st.grid[1] = makeTile('echo', ctx);
  st.grid[2] = makeTile('herb', ctx);
  st.grid[3] = makeTile('chest', ctx);
  st.grid[4] = makeTile('web', ctx);
  render.render();
  const board = document.getElementById('board');
  assert.equal(board.children.length, 16, 'поле отрисовано');
  assert.match(board.children[0].innerHTML, /sp-tile-snare/, 'капкан — пиксель-иконка');
  assert.match(board.children[1].innerHTML, /sp-tile-echo/, 'эхо — пиксель-иконка');
  // P1.3: «Травы» и «Сундук» приведены к общей рамке и масштабу оружия (локальные пиксель-иконки)
  assert.match(board.children[2].innerHTML, /sp-tile-herb/, 'травы — пиксель-иконка');
  assert.match(board.children[3].innerHTML, /sp-tile-chest/, 'сундук — пиксель-иконка');
  assert.doesNotMatch(board.children[3].innerHTML, /tile-label/, 'у плитки с пиксель-иконкой нет подписи сверху');
  assert.match(board.children[4].innerHTML, /sp-tile-web/, 'сеть — локальная пиксель-иконка');
  assert.doesNotMatch(board.children[4].innerHTML, /tile-emoji/);
  // символы PX_ART регистрируются в #sp-defs через pxBuildSymbol (в DOM-заглушке insertAdjacentHTML — no-op)
  assert.match(renderSrc, /function registerSprites\(\)\s*\{\s*const defs = document\.getElementById\('sp-defs'\);\s*for \(const id in PX_ART\)/,
    'все PX_ART-символы попадают в спрайт-дефы');
});

// ---------- Тултипы и слои модальных окон ----------

test('тултип разбора ставится тем же местом, что и подсказки плиток (не уезжает за экран)', () => {
  assert.match(renderSrc, /function placeTooltip\(tip, el\)/);
  assert.match(renderSrc, /function showPreviewTip\(ev\)\s*\{[\s\S]{0,400}placeTooltip\(previewTip, row\)/);
  assert.doesNotMatch(renderSrc, /window\.innerWidth - 280/, 'старая ручная привязка убрана');
  // подсказка, открытая с клавиатуры, не пропадает при прокрутке страницы
  assert.match(renderSrc, /active\.classList\.contains\('tile'\)[\s\S]{0,160}placeTooltip\(tip, active\)/);
});

test('модальные окна: фокус и клики не утекают на поле за окном', () => {
  assert.match(renderSrc, /function modalOpen\(\)/);
  assert.match(renderSrc, /if \(modalOpen\(\)\) return; \/\/ поверх поля открыто окно саги/);
  assert.match(renderSrc, /if \(modalOpen\(\)\) \{ if \(el\.blur\) el\.blur\(\); return; \}/,
    'Tab не оставляет фокус на плите под окном');
  assert.match(renderSrc, /if \(!modalOpen\(\)\) el\.click\(\);/);
  assert.match(renderSrc, /slot\.addEventListener\('focus', \(\) => \{ if \(!modalOpen\(\)\) showInvTip\(slot, it\); \}\);/);
});

test('слои окон: колода видна поверх лавки, но не спорит с меню кампании', () => {
  const deckZ = css.match(/#deckOverlay\s*\{[^}]*z-index:\s*(\d+)/);
  const shopZ = css.match(/#shopOverlay\s*\{[^}]*z-index:\s*(\d+)/);
  assert.ok(deckZ && shopZ && Number(deckZ[1]) > Number(shopZ[1]), 'просмотр колоды виден поверх лавки');
  assert.match(renderSrc, /function renderDeckView\((?:tab = deckTab)?\)[\s\S]{0,1400}campaignOverlay[\s\S]{0,80}classList\.add\('hidden'\)/,
    'колода закрывает меню кампании');
  assert.match(renderSrc, /function renderCampaignMenu\(armed = false\)[\s\S]{0,700}deckOverlay[\s\S]{0,80}classList\.add\('hidden'\)/,
    'меню кампании закрывает колоду');
  // клики по сцене и футеру блокируются, пока открыто окно саги/лавки
  assert.match(css, /body:has\([^{]*\)\s*\.stage,\s*\n?\s*body:has\([^{]*\)\s*\.foot\s*\{\s*pointer-events:\s*none;/);
});

// ---------- Боевая обратная связь ----------

test('всплывающие числа различают урон, лечение, блок, яд, лёд, оглушение, промах, крит', () => {
  for (const key of ['fl-dmg', 'fl-heal', 'fl-block', 'fl-poison', 'fl-ice', 'fl-stun', 'fl-miss', 'fl-crit']) {
    assert.match(renderSrc, new RegExp(`'${key}':\\s*\\{`), `нет стиля всплывашки ${key}`);
  }
  assert.match(css, /\.fl-stun\s*\{/, 'запасной DOM-вариант тоже знает про оглушение');
  // оглушение больше не сливается с обморожением по цвету
  assert.match(stateSrc, /floater\('enemyPanel', 'ОГЛУШЁН', 'fl-stun'\)/);
  assert.match(stateSrc, /floater\('enemyPanel', 'ПРОПУСК', 'fl-stun'\)/);
  assert.match(stateSrc, /floater\('enemyPanel', '❄️', 'fl-ice'\)/, 'обморожение осталось ледяным');
  assert.match(renderSrc, /'fl-reflect':/);
  assert.match(stateSrc, /floater\('playerPanel', '−2 сдвига', 'fl-debuff'\)/, 'сглаз не выглядит как крит');
});


