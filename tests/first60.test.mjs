// P0.2 и P0.3: дельты сводки на 1,5 с и обещания первого трофея / первой лавки / «Эха».
// Управляемые таймеры (очередь вместо setTimeout) и DOM-заглушка — как в остальных тестах.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { makeTile } from '../src/game/board.js';
import { draftPromiseFor } from '../src/game/board.js';
import { firstShopSwapPromise } from '../src/game/shop.js';
import { forecastTurn } from '../src/game/combat.js';

// ===== Управляемые таймеры =====
let timerQueue = [];
let timerSeq = 1;
function installFakeTimers() {
  timerQueue = [];
  globalThis.setTimeout = (fn, ms) => {
    const id = timerSeq++;
    timerQueue.push({ id, fn, ms: ms || 0, cancelled: false });
    return id;
  };
  globalThis.clearTimeout = id => {
    const entry = timerQueue.find(e => e.id === id);
    if (entry) entry.cancelled = true;
  };
}
function pendingTimers() {
  return timerQueue.filter(e => !e.cancelled);
}
// Прогоняет таймеры с задержкой не больше ms (в порядке постановки).
function fireTimers(ms) {
  const due = timerQueue.filter(e => !e.cancelled && e.ms <= ms);
  due.forEach(entry => {
    entry.cancelled = true;
    entry.fn();
  });
}

installDomStub();
installFakeTimers();
const state = await loadStateModule('first60');
const render = await import('../src/ui/render.js');

const CTX = { upgrades: {}, meta: { rareBought: {} } };
const T = (id, up = 0) => makeTile(id, { ...CTX, up });

// Поле с заданным верхним рядом (остальные клетки — щиты), пустота в emptyIdx.
function putTop(st, top, emptyIdx) {
  for (let i = 0; i < 16; i++) st.grid[i] = T('shield');
  for (const [i, id] of top) st.grid[i] = T(id);
  st.grid[emptyIdx] = null;
}

test('дельта сводки: верный сдвиг показывает «было → стало» и гаснет через 1,5 с', () => {
  state.init();
  const st = state.gameState;
  st.tutorial = null; // обучение в этом тесте не проверяем
  // кинжал 3 слева от пустоты, под пустотой ↑+2
  putTop(st, [[0, 'dagger'], [5, 'star']], 1);
  st.movesLeft = 20;
  st.enemyHp = 40;
  st.enemyMaxHp = 40;
  st.playerHp = 40;
  st.playerMaxHp = 40;

  const before = forecastTurn(st, state.meta);
  state.onTileClick(0); // сдвиг кинжала вправо на ↑+2
  const after = forecastTurn(st, state.meta);
  const delta = render.forecastDeltaSnapshot();
  assert.ok(delta, 'дельта появилась');
  assert.ok(delta.deltaDmg, 'строка урона изменилась');
  // та же точность и знак приближения, что у сводки
  const beforeDmg = Math.round(before.totals.damage.expected * 10) / 10;
  const afterDmg = Math.round(after.totals.damage.expected * 10) / 10;
  assert.ok(delta.deltaDmg.includes('→'), 'показаны прежнее и текущее значения');
  assert.ok(delta.deltaDmg.endsWith(after.totals.damage.expected % 1 === 0 ? String(Math.round(afterDmg)) : `≈ ${afterDmg.toFixed(1)}`),
    'текущее значение совпадает со сводкой');
  assert.ok(!delta.deltaBlock && !delta.deltaIncoming, 'неизменившиеся строки не показаны');
  assert.equal(document.getElementById('deltaDmg').textContent, delta.deltaDmg, 'текст стоит в строке урона');
  assert.equal(document.getElementById('deltaBlock').textContent, '', 'строка блока пуста');

  // через 1,5 с дельта гаснет
  assert.ok(pendingTimers().some(e => e.ms === 1500), 'таймер на 1,5 с поставлен');
  fireTimers(1500);
  assert.equal(render.forecastDeltaSnapshot(), null, 'дельта снята по таймеру');
  assert.equal(document.getElementById('deltaDmg').textContent, '');
});

test('дельта: новый результат вытесняет прежний, старый таймер его не стирает', () => {
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  // два независимых сдвига с разными исходами
  putTop(st, [[0, 'dagger'], [5, 'star']], 1);
  st.movesLeft = 20; st.enemyHp = 40; st.enemyMaxHp = 40;
  state.onTileClick(0); // сдвиг №1
  const first = render.forecastDeltaSnapshot();
  assert.ok(first);
  // второй сдвиг: возвращаем кинжал обратно влево (снова пустота в столбце 1)
  const emptyNow = st.grid.indexOf(null);
  const back = st.grid.findIndex((t, i) => t && t.id === 'dagger' && Math.abs(i - emptyNow) === 1);
  state.onTileClick(back);
  const second = render.forecastDeltaSnapshot();
  assert.ok(second, 'второй результат показан');
  assert.notEqual(second.deltaDmg, first.deltaDmg, 'текст обновился');
  // старый таймер (от первого результата) уже отменён; даже если сработает — не сотрёт новый
  fireTimers(1500);
  const third = render.forecastDeltaSnapshot();
  assert.equal(third, null, 'свой таймер второго результата снял его штатно');
  // повторяем сценарий, но запускаем «старый» таймер вручную до нового
  putTop(st, [[0, 'dagger'], [5, 'star']], 1);
  state.onTileClick(0);
  const timerA = pendingTimers().find(e => e.ms === 1500);
  const snapA = render.forecastDeltaSnapshot();
  const empty2 = st.grid.indexOf(null);
  const back2 = st.grid.findIndex((t, i) => t && t.id === 'dagger' && Math.abs(i - empty2) === 1);
  state.onTileClick(back2);
  const snapB = render.forecastDeltaSnapshot();
  assert.notEqual(snapB.deltaDmg, snapA.deltaDmg);
  if (timerA && !timerA.cancelled) timerA.fn(); // ручной запуск старого таймера
  assert.deepEqual(render.forecastDeltaSnapshot(), snapB, 'старый таймер не стёр новый результат');
});

test('дельта: неверный клик, выбор первой цели и отмена дельт не создают', () => {
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  state.meta.skills = { swap: 1 };
  st.skillUses = { swap: 4 };
  st.swapsLeft = 1;
  putTop(st, [[0, 'dagger'], [5, 'star']], 1);
  st.movesLeft = 20;
  render.clearForecastDelta();

  // неверный клик — плитка не соседняя с пустотой
  const far = [...Array(16).keys()].find(i => i !== 1 && st.grid[i] && Math.abs((i >> 2) - 0) + Math.abs((i % 4) - 1) > 1);
  state.onTileClick(far);
  assert.equal(render.forecastDeltaSnapshot(), null, 'неверный клик дельту не показывает');

  // выбор первой цели «Обмена» — это ещё не действие
  state.useSkill('swap');
  assert.ok(st.skillTarget && st.skillTarget.id === 'swap', 'режим выбора цели включён');
  state.onTileClick(0);
  assert.ok(st.skillTarget, 'режим ждёт вторую плитку');
  assert.equal(render.forecastDeltaSnapshot(), null, 'выбор первой цели дельту не создаёт');

  // отмена (Escape / повторный клик по навыку) — тоже не действие
  state.cancelSkillTarget();
  assert.equal(st.skillTarget, null);
  assert.equal(render.forecastDeltaSnapshot(), null, 'отмена дельты не создаёт');

  // а состоявшийся обмен — создаёт
  state.useSkill('swap');
  state.onTileClick(0);
  state.onTileClick(5);
  assert.ok(render.forecastDeltaSnapshot(), 'фактический обмен показал дельту');
  render.clearForecastDelta();
  state.meta.skills = {};
  st.skillUses = {};
});

test('дельта: лечение при полном HP поясняется «HP полны», при неполном — числом', () => {
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  // «Травы» слева от пустоты; после сдвига они встают в верхний ряд над ↑+2,
  // но здоровье полное → лечение ограничено максимумом HP.
  putTop(st, [[0, 'herb'], [2, 'dagger'], [5, 'star']], 1);
  st.movesLeft = 20;
  st.playerHp = st.playerMaxHp;
  st.enemyHp = 40; st.enemyMaxHp = 40;
  render.clearForecastDelta();
  state.onTileClick(0);
  const delta = render.forecastDeltaSnapshot();
  assert.ok(delta && delta.deltaHeal === 'HP полны', 'лечение не изменилось из-за полного HP — так и написано');
  assert.equal(document.getElementById('deltaHeal').textContent, 'HP полны');

  // а при неполном HP лечение реально меняется числом
  state.init();
  const st2 = state.gameState;
  st2.tutorial = null;
  putTop(st2, [[0, 'herb'], [2, 'dagger'], [5, 'star']], 1);
  st2.movesLeft = 20;
  st2.playerHp = 10; st2.playerMaxHp = 40;
  st2.enemyHp = 40; st2.enemyMaxHp = 40;
  render.clearForecastDelta();
  state.onTileClick(0);
  const d2 = render.forecastDeltaSnapshot();
  assert.ok(d2 && d2.deltaHeal && d2.deltaHeal.includes('→'), 'лечение показано числом');
  assert.doesNotMatch(String(d2.deltaHeal), /HP полны/);
});

test('дельта: щит стража и ранняя смерть врага считаются тем же прогнозом', () => {
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  st.enemy = { ...st.enemy, id: 'warden', name: 'Страж-щитоносец', trait: 'warden' };
  putTop(st, [[0, 'dagger'], [5, 'star']], 1);
  st.movesLeft = 20;
  st.enemyHp = 30; st.enemyMaxHp = 30;
  st.enemyShield = 4; // щит поглощает часть урона до HP
  render.clearForecastDelta();
  state.onTileClick(0);
  const delta = render.forecastDeltaSnapshot();
  assert.ok(delta && delta.deltaDmg, 'урон изменился и при щите');
  const fc = forecastTurn(st, state.meta);
  assert.ok(fc.totals.damage.expected > 0);
  assert.ok(Number.isFinite(fc.totals.hpDamage.expected), 'HP-урон с щитом посчитан');
  // сводка и дельта берут одну и ту же величину (сырой ожидаемый урон)
  const fresh = fc.totals.damage.expected;
  const fmt = Math.abs(fresh - Math.round(fresh)) < 1e-9
    ? String(Math.round(fresh))
    : `≈ ${(Math.round(fresh * 10) / 10).toFixed(1)}`;
  assert.ok(delta.deltaDmg.endsWith(fmt), 'дельта совпадает с текущей сводкой');

  // ранняя смерть врага: при 1 HP врага второй столбец урона уже не обещает
  state.init();
  const st2 = state.gameState;
  st2.tutorial = null;
  putTop(st2, [[0, 'sword'], [1, 'sword']], 2);
  st2.movesLeft = 20;
  st2.enemyHp = 1; st2.enemyMaxHp = 40;
  const dying = forecastTurn(st2, state.meta).totals.damage.expected;
  st2.enemyHp = 200; st2.enemyMaxHp = 200;
  const healthy = forecastTurn(st2, state.meta).totals.damage.expected;
  assert.ok(dying < healthy - 0.5, 'при смерти врага поздние столбцы не считаются');
  st2.enemyHp = 1; st2.enemyMaxHp = 40;
  render.clearForecastDelta();
  state.onTileClick(1); // второй меч встаёт в верхний ряд
  const d2 = render.forecastDeltaSnapshot();
  assert.ok(d2, 'дельта показана');
  assert.doesNotMatch(JSON.stringify(d2), /побед|добь|убь/i, 'победу по среднему не обещаем');
  assert.equal(st2.phase, 'battle', 'прогноз не запускает ход');
});

test('дельта очищается на смене фазы и в начале конца хода', () => {
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  putTop(st, [[0, 'dagger'], [5, 'star']], 1);
  st.movesLeft = 20;
  state.onTileClick(0);
  assert.ok(render.forecastDeltaSnapshot(), 'дельта есть');
  state.openMap(); // смена фазы
  assert.equal(render.forecastDeltaSnapshot(), null, 'смена фазы очистила дельту');
  assert.equal(document.getElementById('deltaDmg').textContent, '');

  state.startBattle({ type: 'battle' });
  const st2 = state.gameState;
  putTop(st2, [[0, 'dagger'], [5, 'star']], 1);
  st2.movesLeft = 20;
  st2.enemyHp = 999; st2.enemyMaxHp = 999;
  state.onTileClick(0);
  assert.ok(render.forecastDeltaSnapshot(), 'дельта есть перед концом хода');
  state.endTurn(); // синхронная часть конца хода (без ожидания таймеров) обязана очистить дельту
  assert.equal(render.forecastDeltaSnapshot(), null, 'начало конца хода очищает дельту');
});

test('дельта: серия из 20 кликов не копит таймеры и не оставляет старых чисел', () => {
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  putTop(st, [[0, 'dagger'], [5, 'star']], 1);
  st.movesLeft = 60;
  st.enemyHp = 500; st.enemyMaxHp = 500;
  render.clearForecastDelta();
  for (let k = 0; k < 20; k++) {
    const empty = st.grid.indexOf(null);
    const from = [empty - 4, empty + 4, empty - 1, empty + 1].find(i => i >= 0 && i < 16 && st.grid[i]);
    state.onTileClick(from);
  }
  const active = pendingTimers().filter(e => e.ms === 1500);
  assert.ok(active.length <= 1, `таймеров дельты не больше одного (${active.length})`);
  const snap = render.forecastDeltaSnapshot();
  const fc = forecastTurn(st, state.meta);
  if (snap && snap.deltaDmg) {
    const fresh = fc.totals.damage.expected;
    const fmt = Math.abs(fresh - Math.round(fresh)) < 1e-9
      ? String(Math.round(fresh))
      : `≈ ${(Math.round(fresh * 10) / 10).toFixed(1)}`;
    assert.ok(snap.deltaDmg.endsWith(fmt), 'последнее число соответствует текущему прогнозу');
  }
});

// ===== P0.3: обещания по действующим гарантиям =====

test('обещание первого трофея: гарантия редкости и «Эхо» по правилам, без RNG', () => {
  const deck = Array.from({ length: 15 }, () => 'sword');
  // первый трофей обычного боя: минимум редкая плитка + «Эхо»
  const first = draftPromiseFor({ deckIds: deck, source: 'battle', act: 1, wins: 1 });
  assert.equal(first.minRarity, 'rare');
  assert.equal(first.echo, true);
  // второй обычный трофей: редкость ещё гарантирована, «Эхо» — уже нет
  const second = draftPromiseFor({ deckIds: deck, source: 'battle', act: 1, wins: 2 });
  assert.equal(second.minRarity, 'rare');
  assert.equal(second.echo, false);
  // дальше обычный бой без гарантии редкости
  const later = draftPromiseFor({ deckIds: deck, source: 'battle', act: 1, wins: 3 });
  assert.equal(later.minRarity, null);
  assert.equal(later.echo, false);
  // элита и сокровищница — редкая, босс — эпическая
  assert.equal(draftPromiseFor({ deckIds: deck, source: 'elite', wins: 1 }).minRarity, 'rare');
  assert.equal(draftPromiseFor({ deckIds: deck, source: 'treasure', wins: 1 }).minRarity, 'rare');
  assert.equal(draftPromiseFor({ deckIds: deck, source: 'boss', wins: 1 }).minRarity, 'epic');
  // «Эхо» исключено рероллом или уже две копии в колоде — обещания нет
  assert.equal(draftPromiseFor({ deckIds: deck, source: 'battle', wins: 1, exclude: ['echo'] }).echo, false);
  const twoEchoes = deck.slice(); twoEchoes[0] = 'echo'; twoEchoes[1] = 'echo';
  assert.equal(draftPromiseFor({ deckIds: twoEchoes, source: 'battle', wins: 1 }).echo, false);
  // RNG не расходуется
  const originalRandom = Math.random;
  Math.random = () => { throw new Error('draftPromiseFor не должен звать Math.random'); };
  try {
    assert.ok(draftPromiseFor({ deckIds: deck, source: 'battle', wins: 1 }).echo);
  } finally {
    Math.random = originalRandom;
  }
});

test('пустой рюкзак первого боя показывает обещание трофея, во втором бою — нет', () => {
  state.init();
  const st = state.gameState;
  state.meta.inventory = [];
  state.runStats.wins = 0;
  render.renderInventory();
  const html = document.getElementById('invList').innerHTML;
  assert.match(html, /inv-promise/, 'строка обещания есть');
  assert.match(html, /3 плитки на выбор/, 'сказано, сколько плиток на выбор');
  assert.match(html, /минимум одна редкая/i, 'действующая гарантия редкости');
  assert.match(html, /Эхо/, 'и «Эхо» в первом трофее');
  assert.doesNotMatch(html, /line-clamp/, 'без обрезки');

  state.runStats.wins = 1; // второй бой забега
  render.renderInventory();
  assert.doesNotMatch(document.getElementById('invList').innerHTML, /inv-promise/);

  state.runStats.wins = 0;
  state.meta.inventory = [{ id: 'scout', name: '🗺 Разведывательная карта', effect: '+1 реролл', group: 'consumable', duration: 'сразу', count: 1 }];
  render.renderInventory();
  assert.doesNotMatch(document.getElementById('invList').innerHTML, /inv-promise/);
  state.meta.inventory = [];
  assert.equal(st.phase, 'battle');
});

test('ранняя гарантия «Обмена»: цена и достаток золота (без генерации прилавка)', () => {
  const meta = { gold: 11, skills: {} };
  const run = { shopsVisited: 0, map: { act: 1 } };
  const low = firstShopSwapPromise({ meta, run });
  assert.equal(low.price, 12, 'цена «Обмена» 12 золота');
  assert.equal(low.missing, 1, 'на единицу ниже цены — не хватает 1');
  assert.equal(low.enough, false);
  meta.gold = 12;
  const exact = firstShopSwapPromise({ meta, run });
  assert.equal(exact.missing, 0);
  assert.equal(exact.enough, true, 'ровно по цене — «Хватает»');
  assert.equal(firstShopSwapPromise({ meta, run: { ...run, shopsVisited: 1 } }), null, 'последующие лавки — без гарантии');
  assert.equal(firstShopSwapPromise({ meta: { gold: 99, skills: { swap: 1 } }, run }), null, 'навык уже куплен');
  const fullSlots = { gold: 99, skills: { surge: 1, mend: 1, ward: 1, shuffle: 1 } };
  assert.equal(firstShopSwapPromise({ meta: fullSlots, run }), null, 'все 4 слота заняты');
  const act2 = firstShopSwapPromise({ meta: { gold: 21, skills: {} }, run: { shopsVisited: 0, map: { act: 2 } } });
  assert.equal(act2.price, 22, 'наценка глубины на акте 2');
  assert.equal(act2.missing, 1);
  const originalRandom = Math.random;
  Math.random = () => { throw new Error('firstShopSwapPromise не должен звать Math.random'); };
  try {
    assert.ok(firstShopSwapPromise({ meta: { gold: 5, skills: {} }, run }));
  } finally {
    Math.random = originalRandom;
  }
});

// Мини-карта для проверки подписей: текущий узел связан с лавкой и боссом.
function miniMap() {
  return {
    act: 1, startId: 's0', currentId: 's0', bossId: 'boss1',
    nodes: [
      { id: 's0', type: 'battle', x: 50, y: 86, visited: true, links: ['shop1', 'boss1'], layer: 0 },
      { id: 'shop1', type: 'shop', x: 22, y: 60, visited: false, links: ['boss1'], layer: 1 },
      { id: 'boss1', type: 'boss', x: 50, y: 12, visited: false, links: [], layer: 6 },
    ],
    generatedLinks: [
      { from: 's0', to: 'shop1' }, { from: 'shop1', to: 'boss1' }, { from: 's0', to: 'boss1' },
    ],
  };
}

test('карта: подпись «Обмен» на доступной первой лавке и подпись босса номером акта', () => {
  state.init();
  const run = state.runStats;
  const realMap = run.map;
  run.map = miniMap();
  state.meta.gold = 11;
  run.shopsVisited = 0;
  state.meta.skills = {};
  state.gameState.shopOffers = [];
  render.renderMap();
  let html = document.getElementById('mapCanvas').innerHTML;
  assert.match(html, /node-promise/, 'подпись гарантии на доступном узле лавки');
  assert.match(html, /Обмен · 12/, 'цена «Обмена» в подписи');
  assert.match(html, /не хватает 1/, 'не хватает ровно 1 золота');
  assert.match(html, /Босс · Акт 1/, 'босс подписан номером акта');
  assert.match(document.getElementById('mapLegend').innerHTML, /legend-item/, 'легенда на месте');
  assert.match(html, /map-links/, 'пути не закрыты');
  assert.equal(state.gameState.shopOffers.length, 0, 'прилавок заранее не сгенерирован');

  state.meta.gold = 12;
  render.renderMap();
  html = document.getElementById('mapCanvas').innerHTML;
  assert.match(html, /Хватает/, 'ровно по цене — «Хватает»');
  assert.doesNotMatch(html, /не хватает/, 'слова «не хватает» больше нет');

  // последующая лавка (уже были в лавке) — гарантии нет
  run.shopsVisited = 1;
  render.renderMap();
  assert.doesNotMatch(document.getElementById('mapCanvas').innerHTML, /node-promise/);
  run.shopsVisited = 0;

  // навык уже куплен — подписи нет
  state.meta.skills = { swap: 1 };
  render.renderMap();
  assert.doesNotMatch(document.getElementById('mapCanvas').innerHTML, /node-promise/);
  state.meta.skills = {};

  // недоступная лавка (не связана с текущим узлом) — подписи нет
  run.map = miniMap();
  run.map.nodes[1].links = [];
  run.map.currentId = 'boss1';
  render.renderMap();
  assert.doesNotMatch(document.getElementById('mapCanvas').innerHTML, /node-promise/);

  run.map = realMap;
});

test('карточка «Эха» в трофее показывает пример с двумя бойцами и фактический бонус', () => {
  state.init();
  const st = state.gameState;
  st.phase = 'draft';
  st.draft = { offers: ['echo', 'sword', 'shield'], picked: null, premium: false, source: 'battle', act: 1, rerolled: false };
  render.renderDraft();
  const html = document.getElementById('draftOffers').innerHTML;
  assert.match(html, /draft-extra/, 'пример у «Эха» есть');
  assert.match(html, /меч · Эхо · меч → \+4/, 'два боевых соседа дают +4 по правилам');
  const cards = html.split('<button').filter(x => x.includes('draft-card'));
  assert.equal(cards.filter(x => x.includes('draft-extra')).length, 1, 'пример только у карточки «Эха»');
});
