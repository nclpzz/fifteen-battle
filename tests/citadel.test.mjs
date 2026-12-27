import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, loadStateModule, dispatchDocumentEvent, hideOverlayElements } from './dom-stub.mjs';
import { makeTile, evolutionFor, nextTurnShuffle, pinnedColumn } from '../src/game/board.js';
import { runePlan, forecastTurn } from '../src/game/combat.js';
import { availableNodes } from '../src/game/map.js';
import { TILES_DEF } from '../src/data/tiles.js';
installDomStub();
const { render, tileSummary } = await import('../src/ui/render.js');

let n = 0;
async function fresh() {
  installDomStub();
  const s = await loadStateModule('citadel' + n++);
  s.bindUI();
  s.init();
  s.meta.sound = false;
  hideOverlayElements(['continueOverlay', 'campaignOverlay', 'deckOverlay']);
  return s;
}
async function resume() {
  const s = await loadStateModule('restore' + n++);
  s.bindUI();
  assert.equal(s.boot(), false);
  assert.ok(s.continueRun());
  return s;
}
function setup(st, ids) {
  st.grid = Array.from({length:16}, (_, i) => i === 15 ? null : makeTile(ids[i] || 'star'));
  st.tutorial = null;
}

test('Натиск усиливает первого бойца только в смежной паре, Оплот требует защиты и атаки', async () => {
  const s = await fresh(), st = s.gameState;
  setup(st, ['sword','shield','dagger','fang','heal','heal','heal','heal']);
  assert.equal(runePlan(st,'blade').col, 2);
  assert.equal(runePlan(st,'guard').col, 1);
  assert.equal(runePlan(st,'moon').bonus, 0);
  assert.ok(s.selectRune('guard'));
  assert.equal(forecastTurn(st,s.meta).totals.block, 5);
  await s.endTurn();
  assert.equal(st.runeXP.guard, 1);
  assert.equal(s.meta.gold, 0);
  assert.equal(st.playerHp, 40);
  setup(st, ['shield']);
  assert.equal(runePlan(st).col, -1);
  assert.equal(s.selectRune('fake'), false);
});

test('Затмение, рост уровней и прогноз добивания учитывают щит', async () => {
  const s = await fresh(), st = s.gameState;
  setup(st,['sword','ice','heal','shield','power', 'heal','heal','heal','heal']);
  assert.ok(s.selectRune('moon'));
  assert.equal(runePlan(st).bonus, 4);
  st.runeXP.moon = 2;
  st.enemyShield = 1;
  st.enemyHp = 10;
  const f = forecastTurn(st,s.meta);
  assert.equal(f.tiles[0].effective, 10);
  assert.ok(Math.abs(f.totals.killChance - .15) < 1e-8);
  assert.equal(st.runeXP.moon, 2);
  st.enemyHp = 9;
  assert.equal(forecastTurn(st,s.meta).totals.killChance, 1);
  await s.endTurn();
  assert.equal(st.phase,'draft');
  assert.equal(s.meta.gold, st.draft.reward + 2);
  assert.equal(st.runeXP.moon,3);
  assert.equal(runePlan(st).power,5);
  st.runeXP.moon = 8;
  assert.equal(runePlan(st).power,6);
  s.startBattle({type:'battle'});
  assert.equal(runePlan(st).power,6);
  s.startNewCampaign();
  assert.deepEqual(s.gameState.runeXP,{});
});

test('смерть от крита и от отражения — непересекающиеся исходы', async () => {
  const s = await fresh(), st = s.gameState;
  setup(st, ['sword','mirror','star','star','heal','heal']);
  st.enemyHp = 6;
  const f = forecastTurn(st,s.meta);
  assert.ok(Math.abs(f.totals.killChance - (.15 + .85 * .4)) < 1e-9);
});

test('нет опыта за непроигранный столбец и нельзя менять руну в залпе', async () => {
  const s = await fresh(), st = s.gameState;
  setup(st,['axe','shield']);
  st.enemyHp = 1;
  s.selectRune('guard');
  const pending = s.endTurn();
  assert.equal(s.selectRune('blade'),false);
  assert.equal(s.togglePin(1),false);
  await pending;
  assert.equal(st.runeXP.guard,undefined);
});

test('закрепление сохраняет точную копию, число ячеек и не срабатывает при пяти сдвигах', async () => {
  const s = await fresh(), st = s.gameState;
  setup(st,['sword','sword']);
  const old = st.grid.slice();
  st.movesLeft = 6;
  assert.ok(s.togglePin(1));
  assert.equal(nextTurnShuffle(st),1);
  assert.equal(st.pin,null);
  assert.equal(st.grid[1],old[1]);
  assert.deepEqual(new Set(st.grid),new Set(old));
  assert.equal(st.grid.length,16);
  assert.ok(s.togglePin(1));
  st.movesLeft = 5;
  assert.equal(pinnedColumn(st),-1);
  assert.equal(nextTurnShuffle(st),-1);
  assert.equal(s.togglePin(0),false);
});

test('F5 возвращает темп, руну, уровень и ссылку на выбранный экземпляр', async () => {
  const s = await fresh(), st = s.gameState;
  const col = st.grid.findIndex(Boolean);
  st.runeXP.guard = 5;
  assert.ok(s.selectRune('guard'));
  document.getElementById('tempoBtn').onclick();
  assert.ok(s.togglePin(col));
  const loaded = await resume();
  const after = loaded.gameState;
  assert.equal(after.rune,'guard');
  assert.equal(after.runeXP.guard,5);
  assert.equal(after.pin,after.grid[col]);
  assert.equal(document.getElementById('tempoBtn').textContent,'Темп ×4');
});

test('управление плиткой с клавиатуры не проходит сквозь края или модальные окна', async () => {
  const s = await fresh(), st = s.gameState;
  setup(st,['sword']);
  const key = key => dispatchDocumentEvent('keydown',{key});
  key('ArrowLeft');
  assert.equal(st.movesLeft,20);
  const left = st.grid[14];
  key('ArrowRight');
  assert.equal(st.grid[15],left);
  key('ArrowLeft');
  assert.equal(st.grid[14],left);
  assert.equal(st.grid[15],null);
  const upper = st.grid[11];
  key('ArrowDown');
  assert.equal(st.grid[11],null);
  assert.equal(st.grid[15],upper);
  key('ArrowUp');
  assert.equal(st.grid[11],upper);
  assert.equal(st.grid[15],null);
  key('ArrowRight');
  assert.equal(st.grid[14],null);
  assert.equal(st.movesLeft,15);
  document.getElementById('deckOverlay').classList.remove('hidden');
  key('ArrowDown');
  key('Enter');
  assert.equal(st.busy,false);
  assert.equal(st.movesLeft,15);
  assert.equal(s.togglePin(0),false);
  assert.equal(s.selectRune('blade'),false);
});

test('перековка в костре после F5 меняет только одну копию и сохраняет заточку', async () => {
  const s = await fresh();
  s.openMap();
  const node = availableNodes(s.runStats.map)[0];
  node.type = 'campfire';
  s.runStats.deck.splice(0, 2, 'sword','sword');
  s.runStats.deckUps[0] = 1;
  s.runStats.deckUps[1] = 3;
  s.enterNode(node.id);
  const fire = await resume();
  assert.equal(fire.gameState.phase,'campfire');
  fire.campfireChoice('evolve');
  const loaded = await resume();
  assert.equal(loaded.gameState.pick.purpose,'evolve');
  loaded.deckTilePick(1);
  assert.equal(loaded.gameState.phase,'map');
  assert.deepEqual(loaded.runStats.deck.slice(0,2),['sword','echo']);
  assert.deepEqual(loaded.runStats.deckUps.slice(0,2),[1,3]);
  assert.equal(loaded.runStats.deck.length,15);
  assert.equal(evolutionFor(['echo','echo','sword'],2),null);
  assert.equal(evolutionFor(['mirror'],0),null);
});

test('F5 не возвращает бесплатное обновление трофея', async () => {
  const s = await fresh();
  s.meta.freeRerolls = 1;
  s.victory();
  s.rerollDraft();
  const loaded = await resume();
  assert.deepEqual(loaded.gameState.draft.offers,s.gameState.draft.offers);
  assert.ok(loaded.gameState.draft.rerolled);
  assert.equal(loaded.meta.freeRerolls,0);
});

test('семейство засчитывается один раз, облик сохраняется после новой кампании', async () => {
  const s = await fresh();
  assert.equal(s.wearRobe(1),false);
  for (const id of ['goblin','goblin','zombie','spider']) {
    s.startBattle({type:'battle'});
    s.gameState.enemy.id = id;
    s.victory();
  }
  assert.equal(s.bestiary.defeated.length,3);
  assert.equal(s.wearRobe(1),true);
  assert.equal(s.wearRobe(2),false);
  s.startNewCampaign();
  const loaded = await resume();
  assert.equal(loaded.bestiary.skin,1);
  assert.equal(loaded.bestiary.defeated.length,3);
});

test('причина поражения различает яд и урон своей плитки', async () => {
  for (const [id, cause] of [['bomb','Бомба'], ['berserk','Берсерк'], ['shield','яд']]) {
    const s = await fresh(), st = s.gameState;
    setup(st, [id]);
    st.playerHp = 1;
    st.block = 100;
    st.playerPoison = {dmg: 2, turns: 1};
    await s.endTurn();
    assert.equal(st.phase,'gameover');
    assert.ok(document.getElementById('resultReason').textContent.includes(cause), id);
  }
});

test('описания плиток показывают силу конкретной копии, в том числе после заточки', () => {
  for (const { id } of TILES_DEF) {
    assert.doesNotMatch(tileSummary(makeTile(id)), /[{}]|undefined|NaN/, id);
  }
  assert.match(tileSummary(makeTile('sword',{up:2})), /6 урона/);
  assert.match(tileSummary(makeTile('chaos',{up:2})), /от 3 до 9/);
  assert.match(tileSummary(makeTile('star',{up:2})), /\+4 к силе/);
});

test('у каждой из 34 плиток есть спрайт или локальная пиксельная иконка', async () => {
  const s = await fresh();
  for (const def of TILES_DEF) {
    setup(s.gameState, [def.id]);
    render();
    const face = document.getElementById('board').children[0].innerHTML;
    assert.doesNotMatch(face,/tile-emoji/,def.id);
    assert.match(face,/sp-tile-|background-image/, def.id);
  }
});
