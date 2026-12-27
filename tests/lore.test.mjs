// P2: «Летопись» — три разовые отметки за реально исполненные события и цель/рамка на итогах.
// Положительные и отрицательные проверки каждого события, хранение отдельно от pyat_save
// и партии, повторная загрузка без дублей, сохранность после новой кампании, 0/3, 2/3 и 3/3.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { makeTile } from '../src/game/board.js';
import {
  LORE_ORDER, LORE_MARKS, normalizeLore, markLore, loreHas, loreCount, loreComplete,
  loreSnapshot, loreNextGoal, loreGoalAvailability,
} from '../src/game/lore.js';
import { forecastTurn } from '../src/game/combat.js';

const CTX = { upgrades: {}, meta: { rareBought: {} } };
let tagSeq = 0;
async function fresh(tag) {
  installDomStub();
  const mod = await loadStateModule(tag + (++tagSeq));
  mod.init();
  mod.gameState.tutorial = null;
  return mod;
}
// Поле с заданным верхним рядом и прочими настройками боя (враг — обычный гоблин без черт).
function board(mod, top = {}, extra = {}) {
  const st = mod.gameState;
  // Верхний ряд по умолчанию — «Проклятие»: в верхнем ряду оно пассивно (не бьёт, не лечит,
  // не даёт блока), поэтому тесты проверяют именно нужное событие.
  for (let i = 0; i < 16; i++) st.grid[i] = makeTile(i < 4 ? 'curse' : 'shield', CTX);
  for (const [i, id] of Object.entries(top)) st.grid[Number(i)] = makeTile(id, CTX);
  if (extra.empty != null) st.grid[extra.empty] = null;
  st.movesLeft = 0;
  st.enemy = { ...st.enemy, id: 'dummy', name: 'Манекен', trait: null, traitDesc: '', armor: 0 };
  st.enemyHp = extra.enemyHp != null ? extra.enemyHp : 900;
  st.enemyMaxHp = st.enemyHp;
  st.enemyAtk = extra.enemyAtk != null ? extra.enemyAtk : 5;
  st.enemyShield = 0;
  st.playerHp = extra.playerHp != null ? extra.playerHp : 40;
  st.playerMaxHp = 40;
  st.block = extra.block || 0;
  st.enemyStun = !!extra.enemyStun;
  st.reflectNext = !!extra.reflectNext;
  st.enemyAtkCut = extra.enemyAtkCut || 0;
  st.enemyFrost = extra.enemyFrost || { amt: 0, turns: 0 };
  st.enemyPoison = { dmg: 0, turns: 0 };
  st.playerPoison = { dmg: 0, turns: 0 };
  return st;
}

test('lore.js: порядок, нормализация, дубли и снимок', () => {
  assert.deepEqual(LORE_ORDER, ['chain', 'echo', 'block']);
  for (const id of LORE_ORDER) assert.ok(LORE_MARKS[id].name && LORE_MARKS[id].desc, id);
  const lore = normalizeLore({ opened: ['echo', 'echo', 'nope', 'chain'] });
  assert.deepEqual(lore.opened, ['echo', 'chain'], 'дубли и лишние id отброшены');
  assert.equal(loreHas(lore, 'chain'), true);
  assert.equal(markLore(lore, 'chain'), false, 'повторная отметка не ставится');
  assert.equal(markLore(lore, 'block'), true);
  assert.equal(loreCount(lore), 3);
  assert.equal(loreComplete(lore), true);
  assert.deepEqual(loreSnapshot(lore), { v: 1, opened: ['chain', 'echo', 'block'] });
  assert.deepEqual(normalizeLore(null).opened, []);
});

test('«Двойное усиление»: засчитывается только реальный удар с цепочкой из двух ↑+', async () => {
  // положительный: меч наверху, под ним непрерывная цепочка ↑+2 и ↑+3
  let mod = await fresh('lore-chain-pos');
  let st = board(mod, { 0: 'sword', 4: 'star', 8: 'runes' });
  assert.equal(loreHas(mod.lore, 'chain'), false);
  forecastTurn(st, mod.meta); // прогноз отметку не ставит
  assert.equal(loreHas(mod.lore, 'chain'), false, 'прогноз не засчитывает приём');
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'chain'), true, 'реальный удар с цепочкой из двух ↑+ засчитан');

  // отрицательный: только один ↑+ под мечом
  mod = await fresh('lore-chain-neg1');
  st = board(mod, { 0: 'sword', 4: 'star' });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'chain'), false, 'одного ↑+ недостаточно');

  // отрицательный: цепочка порвана проклятием (↑+, проклятие, ↑+)
  mod = await fresh('lore-chain-neg2');
  st = board(mod, { 0: 'sword', 4: 'star', 8: 'curse', 12: 'runes' });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'chain'), false, 'разорванная цепочка не считается');
  mod = await fresh('lore-chain-neg3');

  // отрицательный: пустая клетка сверху — цепочка есть, но бить нечем
  mod = await fresh('lore-chain-neg4');
  st = board(mod, { 4: 'star', 8: 'runes' }, { empty: 0 });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'chain'), false, 'пустой столбец не считается');

  // отрицательный: столбец пропущен — враг погиб от предыдущего удара
  mod = await fresh('lore-chain-dead');
  st = board(mod, { 0: 'axe', 1: 'sword', 5: 'star', 9: 'runes' }, { enemyHp: 1 });
  await mod.endTurn();
  assert.equal(mod.gameState.phase, 'draft', 'враг погиб от первого столбца');
  assert.equal(loreHas(mod.lore, 'chain'), false, 'пропущенный после смерти врага столбец не засчитан');
});

test('«Эхо между бойцами»: засчитывается только с двумя боевыми соседями в реальном залпе', async () => {
  // положительный: меч · Эхо · меч
  let mod = await fresh('lore-echo-pos');
  let st = board(mod, { 0: 'sword', 1: 'echo', 2: 'sword' });
  forecastTurn(st, mod.meta);
  assert.equal(loreHas(mod.lore, 'echo'), false, 'прогноз не засчитывает приём');
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'echo'), true, '«Эхо» с двумя боевыми соседями засчитано');

  // отрицательный: только один сосед
  mod = await fresh('lore-echo-neg1');
  st = board(mod, { 1: 'echo', 2: 'sword' });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'echo'), false, 'одного боевого соседа мало');

  // отрицательный: сосед — не боевая плитка (щит)
  mod = await fresh('lore-echo-neg2');
  st = board(mod, { 0: 'shield', 1: 'echo', 2: 'shield' });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'echo'), false, 'не боевые соседи не считаются');

  // отрицательный: «Эхо» не в верхнем ряду
  mod = await fresh('lore-echo-neg3');
  st = board(mod, { 0: 'sword', 2: 'sword', 5: 'echo' });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'echo'), false, '«Эхо» вне верхнего ряда не бьёт');

  // отрицательный: столбец «Эха» пропущен после смерти врага
  mod = await fresh('lore-echo-dead');
  st = board(mod, { 0: 'axe', 1: 'echo', 2: 'sword', 3: 'sword' }, { enemyHp: 1 });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'echo'), false, 'после смерти врага «Эхо» не засчитано');
});

test('«Полный блок»: только блок, без оглушения, отражения, обморожения, капкана и талисмана', async () => {
  // положительный: атака 5 полностью погашена блоком 10
  let mod = await fresh('lore-block-pos');
  let st = board(mod, {}, { enemyAtk: 5, block: 10 });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'block'), true, 'полный блок положительного удара засчитан');
  assert.equal(mod.campaign.lives, 3, 'жизнь не потрачена');

  // отрицательный: блок частичный — урон прошёл
  mod = await fresh('lore-block-part');
  st = board(mod, {}, { enemyAtk: 8, block: 3, playerHp: 40 });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'block'), false, 'частичный блок не считается');

  // отрицательный: удар отменён оглушением
  mod = await fresh('lore-block-stun');
  st = board(mod, {}, { enemyAtk: 5, block: 10, enemyStun: true });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'block'), false, 'оглушение удар отменяет — блока не было');

  // отрицательный: удар отражён «Зеркалом»
  mod = await fresh('lore-block-reflect');
  st = board(mod, {}, { enemyAtk: 5, block: 10, reflectNext: true });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'block'), false, 'отражённый удар блоком не считается');

  // отрицательный: атака ослаблена обморожением (блок добирал остаток)
  mod = await fresh('lore-block-frost');
  st = board(mod, {}, { enemyAtk: 6, block: 10, enemyFrost: { amt: 2, turns: 2 } });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'block'), false, 'с обморожением это не «только блок»');

  // отрицательный: атака ослаблена капканом
  mod = await fresh('lore-block-trap');
  st = board(mod, {}, { enemyAtk: 6, block: 10, enemyAtkCut: 2 });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'block'), false, 'с капканом это не «только блок»');

  // отрицательный: нулевая атака — не положительный удар
  mod = await fresh('lore-block-zero');
  st = board(mod, {}, { enemyAtk: 0, block: 10 });
  await mod.endTurn();
  assert.equal(loreHas(mod.lore, 'block'), false, 'нулевой удар не считается');
});

test('«Летопись»: отдельное хранение, без дублей при загрузке, переживает новую кампанию', async () => {
  installDomStub();
  const first = await loadStateModule('lore-store1');
  first.init();
  first.gameState.tutorial = null;
  // открываем «полный блок»
  const st = board(first, {}, { enemyAtk: 5, block: 10 });
  await first.endTurn();
  assert.equal(loreHas(first.lore, 'block'), true);
  // свой ключ, не в pyat_save и не в снимке партии
  const rawLore = JSON.parse(globalThis.localStorage.getItem('pyat_lore'));
  assert.deepEqual(rawLore, { v: 1, opened: ['block'] });
  const save = globalThis.localStorage.getItem('pyat_save') || '';
  assert.ok(!save.includes('block') && !save.includes('lore'), 'pyat_save не тронут');
  const snap = globalThis.localStorage.getItem('pyat_run') || '';
  assert.ok(!snap.includes('lore'), 'снимок партии не содержит Летопись');

  // повторная загрузка: отметка на месте, дублей нет
  const second = await loadStateModule('lore-store2');
  assert.deepEqual(second.lore.opened, ['block'], 'отметка прочитана из хранилища');
  second.init();
  second.gameState.tutorial = null;
  const st2 = board(second, {}, { enemyAtk: 5, block: 10 });
  await second.endTurn();
  assert.deepEqual(second.lore.opened, ['block'], 'повторное исполнение не дублирует отметку');
  assert.deepEqual(JSON.parse(globalThis.localStorage.getItem('pyat_lore')), { v: 1, opened: ['block'] });

  // новая кампания отметки не стирает
  second.startNewCampaign();
  assert.deepEqual(second.lore.opened, ['block'], 'новая кампания сохраняет Летопись');
  assert.deepEqual(JSON.parse(globalThis.localStorage.getItem('pyat_lore')).opened, ['block']);
});

test('вкладка «Летопись» в окне колоды показывает отметки и счёт 0/3 … 3/3', async () => {
  const mod = await fresh('lore-tab');
  const render = await import('../src/ui/render.js');
  render.renderDeckView('lore');
  let html = document.getElementById('lorePanel').innerHTML;
  assert.equal(document.getElementById('lorePanel').classList.contains('hidden'), false, 'панель Летописи открыта');
  assert.equal(document.getElementById('deckTiles').classList.contains('hidden'), true, 'сетка колоды скрыта');
  assert.match(html, /Открыто: <b>0<\/b> из 3/, 'счёт 0 из 3');
  for (const id of LORE_ORDER) assert.match(html, new RegExp(`data-lore="${id}"`), `строка отметки ${id}`);
  assert.match(html, /не открыто/);
  // вкладка колоды возвращает сетку
  render.renderDeckView('deck');
  assert.equal(document.getElementById('lorePanel').classList.contains('hidden'), true);
  assert.equal(document.getElementById('deckTiles').classList.contains('hidden'), false);
  // отметки открыты → в панели видны «открыто» и полный счёт
  markLore(mod.lore, 'chain');
  markLore(mod.lore, 'echo');
  render.renderDeckView('lore');
  html = document.getElementById('lorePanel').innerHTML;
  assert.match(html, /Открыто: <b>2<\/b> из 3/);
  assert.equal((html.match(/✅ открыто/g) || []).length, 2, 'две отметки открыты');
  markLore(mod.lore, 'block');
  render.renderDeckView('lore');
  html = document.getElementById('lorePanel').innerHTML;
  assert.match(html, /Открыто: <b>3<\/b> из 3/);
  assert.match(html, /у окна итогов золотая рамка/);
});

test('итоги: одна невыполненная цель (0/3, 2/3), условие при отсутствии плитки и рамка при 3/3', async () => {
  const mod = await fresh('lore-goal');
  const render = await import('../src/ui/render.js');

  // 0/3: стартовая колода (есть боевые и ↑+) — цель доступна без условия
  mod.lore.opened = [];
  const g0 = loreNextGoal(mod.lore, mod.runStats.deck);
  assert.equal(g0.id, 'chain');
  assert.equal(g0.available, true);
  assert.doesNotMatch(g0.goal, /Условие/, 'доступная цель идёт без условия');
  render.renderResult('run');
  assert.match(document.getElementById('resultGoal').textContent, /Цель:/);
  assert.equal(document.getElementById('resultFrame').classList.contains('hidden'), true, 'рамки ещё нет');
  assert.equal(document.getElementById('resultOverlay').classList.contains('record-frame'), false);

  // 2/3: остаётся «полный блок»; в колоде без блока — цель называет условие
  mod.lore.opened = ['chain', 'echo'];
  const g2 = loreNextGoal(mod.lore, ['sword', 'sword', 'dagger', 'dagger', 'axe', 'axe', 'heal', 'heal', 'meat', 'star', 'star', 'runes', 'poison', 'chest', 'herb']);
  assert.equal(g2.id, 'block');
  assert.equal(g2.available, false, 'без плитки блока цель недоступна');
  assert.match(g2.goal, /Условие:.*блок/i, 'названо условие отсутствующей плитки');
  assert.equal(loreGoalAvailability('block', ['shield']).available, true);
  assert.equal(loreGoalAvailability('echo', ['sword', 'sword']).available, false, 'без «Эха» цель недоступна');
  assert.equal(loreGoalAvailability('echo', ['echo', 'sword', 'sword']).available, true);
  assert.equal(loreGoalAvailability('chain', ['sword', 'star', 'star']).available, true);
  assert.equal(loreGoalAvailability('chain', ['sword', 'star']).available, false, 'одной ↑+ мало');

  // приоритет — доступной по колоде цели: «блок» (есть щит) идёт раньше «эха» (нет «Эха»)
  mod.lore.opened = ['chain'];
  const goal = loreNextGoal(mod.lore, ['shield', 'sword', 'sword']);
  assert.equal(goal.id, 'block', 'выбрана доступная цель, хотя «эхо» стоит раньше в списке');
  assert.equal(goal.available, true);

  // 3/3: цели нет, показана памятная рамка рекорда
  mod.lore.opened = ['chain', 'echo', 'block'];
  assert.equal(loreNextGoal(mod.lore, mod.runStats.deck), null, 'все три отметки — цели больше нет');
  render.renderResult('run');
  assert.equal(document.getElementById('resultGoal').textContent, '', 'цель не показывается');
  assert.equal(document.getElementById('resultFrame').classList.contains('hidden'), false, 'памятная рамка видна');
  assert.equal(document.getElementById('resultOverlay').classList.contains('record-frame'), true, 'золотой контур итогов');
});

test('итоги и Летопись не влияют на RNG, силу, золото, драфт, жизни и окна', async () => {
  const mod = await fresh('lore-neutral');
  const render = await import('../src/ui/render.js');
  const st = mod.gameState;
  const before = {
    gold: mod.meta.gold, lives: mod.campaign.lives, wins: mod.meta.wins,
    deck: mod.runStats.deck.slice(), enemyHp: st.enemyHp, playerHp: st.playerHp,
    power: makeTile('sword', { upgrades: {}, meta: mod.meta }).power,
  };
  const originalRandom = Math.random;
  Math.random = () => { throw new Error('итоги и Летопись не должны трогать RNG'); };
  try {
    mod.lore.opened = ['chain'];
    render.renderResult('run');
    render.renderDeckView('lore');
    render.renderDeckView('deck');
  } finally {
    Math.random = originalRandom;
  }
  assert.equal(mod.meta.gold, before.gold, 'золото не изменилось');
  assert.equal(mod.campaign.lives, before.lives, 'жизни не изменились');
  assert.equal(mod.meta.wins, before.wins, 'счётчик побед не изменился');
  assert.deepEqual(mod.runStats.deck, before.deck, 'колода не изменилась');
  assert.equal(mod.gameState.enemyHp, before.enemyHp, 'бой не тронут');
  assert.equal(mod.gameState.playerHp, before.playerHp);
  assert.equal(makeTile('sword', { upgrades: {}, meta: mod.meta }).power, before.power, 'сила плитки не изменилась');
  assert.equal(document.getElementById('deckOverlay').classList.contains('hidden'), false, 'окно колоды открыто');
  assert.equal(mod.gameState.phase, 'battle', 'фаза боя не изменилась');
});