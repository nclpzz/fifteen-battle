// P1.3: значки «Сундук», «Травы», «Капкан» в общей рамке; корона и подпись босса на карте;
// честные итоги (фактические HP/щит врага, причина, сохранность колоды только при повторе).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { makeTile } from '../src/game/board.js';

const css = fs.readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const renderSrc = fs.readFileSync(new URL('../src/ui/render.js', import.meta.url), 'utf8');
installDomStub();
const state = await loadStateModule('feedback');
const render = await import('../src/ui/render.js');

const CTX = { upgrades: {}, meta: { rareBought: {} } };

test('«Сундук», «Травы», «Капкан»: локальные пиксель-иконки в общей рамке', () => {
  for (const id of ['snare', 'echo', 'chest', 'herb']) {
    assert.match(renderSrc, new RegExp(`'tile-${id}':\\s*\\{\\s*w:\\s*12,\\s*h:\\s*12`), `нет пиксель-иконки у ${id}`);
  }
  // иконка растянута до масштаба оружия, подпись сверху не мешает
  assert.match(css, /\.tile-px\s+svg\s*\{[^}]*width:\s*70%;/);

  state.init();
  const st = state.gameState;
  st.tutorial = null;
  st.grid[0] = makeTile('chest', CTX);
  st.grid[1] = makeTile('herb', CTX);
  st.grid[2] = makeTile('snare', CTX);
  render.render();
  const board = document.getElementById('board');
  assert.match(board.children[0].innerHTML, /sp-tile-chest/, 'сундук на поле — пиксель-иконка');
  assert.match(board.children[1].innerHTML, /sp-tile-herb/, 'травы на поле — пиксель-иконка');
  assert.match(board.children[2].innerHTML, /sp-tile-snare/, 'капкан на поле — пиксель-иконка');
  assert.match(board.children[0].innerHTML, /tile-face-fallback/, 'общая рамка плитки сохраняется');

  // те же иконки в просмотре колоды и в окне выбора
  state.runStats.deck = ['chest', 'herb', 'snare', 'echo', 'sword', 'sword', 'dagger', 'dagger', 'axe', 'axe',
    'shield', 'shield', 'ice', 'ice', 'poison'];
  state.runStats.deckUps = state.runStats.deck.map(() => 0);
  render.renderDeckView();
  const deckHtml = document.getElementById('deckTiles').innerHTML;
  assert.match(deckHtml, /sp-tile-chest/, 'сундук в колоде');
  assert.match(deckHtml, /sp-tile-herb/, 'травы в колоде');
  assert.match(deckHtml, /sp-tile-snare/, 'капкан в колоде');

  // и в карточке трофея
  st.phase = 'draft';
  st.draft = { offers: ['echo', 'chest', 'herb'], picked: null, premium: false, source: 'battle', act: 1, rerolled: false };
  render.renderDraft();
  const draftHtml = document.getElementById('draftOffers').innerHTML;
  assert.match(draftHtml, /sp-tile-echo/, 'эхо в трофее');
  assert.match(draftHtml, /sp-tile-chest/, 'сундук в трофее');
  assert.match(draftHtml, /sp-tile-herb/, 'травы в трофее');
});

test('карта: силуэт короны и подпись босса номером акта; пути и легенда на месте', () => {
  state.init();
  const run = state.runStats;
  const realMap = run.map;
  run.map = {
    act: 2, startId: 's0', currentId: 's0', bossId: 'boss1',
    nodes: [
      { id: 's0', type: 'battle', x: 50, y: 86, visited: true, links: ['boss1'], layer: 0 },
      { id: 'boss1', type: 'boss', x: 50, y: 12, visited: false, links: [], layer: 6 },
    ],
    generatedLinks: [{ from: 's0', to: 'boss1' }],
  };
  render.renderMap();
  const html = document.getElementById('mapCanvas').innerHTML;
  assert.match(html, /class="map-node type-boss avail"/, 'узел босса на месте');
  assert.match(html, /node-crown/, 'силуэт короны — векторный символ');
  assert.match(html, /#ic-crown/, 'используется символ короны');
  assert.match(html, /Босс · Акт 2/, 'босс подписан номером акта');
  assert.match(html, /map-links/, 'пути не закрыты');
  assert.match(document.getElementById('mapLegend').innerHTML, /legend-item/, 'легенда на месте');
  assert.match(document.getElementById('mapLegend').innerHTML, /доступно/, 'пояснение линий сохранено');
  run.map = realMap;
});

async function dieWithLives(livesLeft) {
  installDomStub();
  const mod = await loadStateModule('fb' + livesLeft + Math.random().toString(36).slice(2, 6));
  mod.init();
  const st = mod.gameState;
  st.tutorial = null;
  mod.campaign.lives = livesLeft;
  st.playerHp = 1;
  st.enemyHp = 7; st.enemyMaxHp = 60;
  st.enemyShield = 2;
  st.enemyAtk = 99;
  st.block = 0;
  for (let c = 0; c < 4; c++) st.grid[c] = makeTile('shield', CTX);
  await mod.endTurn();
  return { mod, st };
}

test('итоги: фактические HP и щит врага, причина, колода — только при доступном повторе', async () => {
  // одна жизнь осталась → повтор доступен, колода сохранена
  const one = await dieWithLives(2);
  assert.equal(one.st.phase, 'gameover');
  assert.equal(one.mod.campaign.lives, 1);
  const enemyLine = document.getElementById('resultEnemy').textContent;
  assert.match(enemyLine, /Враг:/);
  assert.match(enemyLine, /осталось \d+\/\d+ HP/, 'показаны фактические HP врага');
  assert.match(enemyLine, /щит 2/, 'показан щит врага');
  assert.match(document.getElementById('resultReason').textContent, /Смертельный удар нанёс враг/, 'причина поражения');
  assert.match(document.getElementById('resultDeck').textContent, /Колода сохранена/, 'колода сохранена при повторе');
  assert.match(document.getElementById('resultDeck').textContent, /15 плиток/);
  assert.match(document.getElementById('resultRestart').innerHTML, /Повторить бой/, 'кнопка повтора');

  // ноль жизней → только завершение кампании, без обещания сохранённой колоды
  const zero = await dieWithLives(1);
  assert.equal(zero.mod.campaign.lives, 0);
  assert.equal(document.getElementById('resultDeck').textContent, '', 'сохранность колоды не обещается');
  assert.match(document.getElementById('resultLives').textContent, /Жизни закончились/);
  assert.match(document.getElementById('resultRestart').innerHTML, /Новая кампания/);
  assert.match(document.getElementById('resultEnemy').textContent, /HP/, 'остатки врага видны и при нуле жизней');
});
