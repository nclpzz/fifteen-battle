// Тесты «Саги»: карта забега, постоянная колода, трофеи, узловые враги, акты.
// Запуск: node tests/saga.test.mjs  (или node --test tests/)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateMap, mulberry32, nodeAt, availableNodes, enterMapNode, bossBeaten, MAP_LAYERS,
  validateMap, repeatTypeEdges, NODE_LIMITS, NO_REPEAT_TYPES,
} from '../src/game/map.js';
import { makeGridFromDeck, makeTile, rollDraftOffers, replaceDeckTile, mergeDeckUpgrades } from '../src/game/board.js';
import { makeEnemy } from '../src/data/enemies.js';
import { shopPrice, depthMarkup, SHOP_GOODS } from '../src/data/items.js';
import { installDomStub, loadStateModule } from './dom-stub.mjs';

const TYPE_LIST = ['battle', 'elite', 'shop', 'campfire', 'treasure', 'boss'];

function mapInvariants(map) {
  // слои и типы
  assert.equal(map.nodes.filter(n => n.layer === 0).length, 1, 'слой 0 — один старт');
  assert.equal(map.nodes.filter(n => n.layer === MAP_LAYERS - 1).length, 1, 'последний слой — один босс');
  assert.equal(nodeAt(map, map.bossId).type, 'boss');
  assert.equal(nodeAt(map, map.startId).type, 'battle');
  for (const n of map.nodes) assert.ok(TYPE_LIST.includes(n.type), 'тип узла из списка: ' + n.type);
  // узлы слоёв 1..4 — не боссы
  for (const n of map.nodes) {
    if (n.layer > 0 && n.layer < MAP_LAYERS - 1) assert.notEqual(n.type, 'boss');
  }
  // связи: только вперёд на 1 слой, цели существуют; босс — терминальный узел
  const ids = new Set(map.nodes.map(n => n.id));
  for (const n of map.nodes) {
    if (n.id === map.bossId) continue; // у босса нет продолжения — конец акта
    assert.ok(n.links.length >= 1, 'у узла есть продолжение пути');
    for (const to of n.links) {
      assert.ok(ids.has(to), 'связь указывает на существующий узел');
      const target = nodeAt(map, to);
      assert.equal(target.layer, n.layer + 1, 'связи ведут ровно на слой выше');
    }
  }
  // у каждого узла (кроме старта) есть входящее ребро
  for (const n of map.nodes) {
    if (n.id === map.startId) continue;
    const hasIn = map.nodes.some(x => x.links.includes(n.id));
    assert.ok(hasIn, 'у узла ' + n.id + ' есть входящее ребро');
  }
  // достижимость всех узлов от старта
  const seen = new Set([map.startId]);
  let frontier = [map.startId];
  while (frontier.length) {
    frontier = frontier
      .flatMap(id => nodeAt(map, id).links)
      .filter(id => !seen.has(id) && seen.add(id));
  }
  assert.equal(seen.size, map.nodes.length, 'все узлы достижимы');
  // гарантии состава
  const types = {};
  for (const n of map.nodes) types[n.type] = (types[n.type] || 0) + 1;
  assert.ok((types.shop || 0) >= 2, 'минимум 2 лавки');
  assert.ok((types.campfire || 0) >= 2, 'минимум 2 костра');
  assert.ok((map.nodes.filter(n => n.layer === 1 && n.type === 'shop').length >= 1), 'лавка есть в первом слое выбора');
  // пределы количества узлов (лавок ровно 2, костров 2–3 и т.д.)
  for (const [type, lim] of Object.entries(NODE_LIMITS)) {
    const c = types[type] || 0;
    assert.ok(c >= lim.min && c <= lim.max, `лимит «${type}»: ${c} вне ${lim.min}–${lim.max}`);
  }
  // прямых повторов shop → shop и campfire → campfire нет
  assert.deepEqual(repeatTypeEdges(map), [], 'нет прямых повторов лавок/костров');
  assert.deepEqual(validateMap(map), [], 'карта проходит полную проверку');
  // в каждом слое выбора есть бой
  for (let l = 1; l < MAP_LAYERS - 1; l++) {
    assert.ok(map.nodes.some(n => n.layer === l && n.type === 'battle'), 'в слое ' + l + ' есть бой');
  }
  // из каждого узла (кроме последнего слоя выбора) доступен бой следующего слоя
  for (const n of map.nodes) {
    if (n.layer >= MAP_LAYERS - 2) continue;
    assert.ok(n.links.some(id => nodeAt(map, id).type === 'battle'), 'из узла ' + n.id + ' можно шагнуть в бой');
  }
  assert.ok((types.treasure || 0) >= 1, 'минимум 1 сокровищница');
  assert.ok((types.elite || 0) >= 1, 'минимум 1 элита');
  // координаты в границах
  for (const n of map.nodes) {
    assert.ok(n.x >= 5 && n.x <= 95 && n.y >= 5 && n.y <= 95, 'позиция узла в границах');
  }
}

test('generateMap: инварианты на 300 случайных картах', () => {
  for (let i = 0; i < 300; i++) mapInvariants(generateMap({ act: 1 + (i % 5) }));
});

test('generateMap: детерминированность с seeded RNG (mulberry32)', () => {
  const a = generateMap({ act: 2, random: mulberry32(1234) });
  const b = generateMap({ act: 2, random: mulberry32(1234) });
  assert.deepEqual(
    a.nodes.map(n => [n.layer, n.col, n.type, n.x, n.y, ...n.links]),
    b.nodes.map(n => [n.layer, n.col, n.type, n.x, n.y, ...n.links]),
  );
  mapInvariants(a);
});

test('availableNodes/enterMapNode: только соседи текущего, без повторов', () => {
  const map = generateMap({ random: mulberry32(7) });
  nodeAt(map, map.startId).visited = true; // как в init()
  const first = availableNodes(map);
  assert.ok(first.length >= 2, 'старт даёт выбор');
  assert.ok(first.every(n => n.layer === 1), 'доступны только узлы слоя 1');
  assert.ok(enterMapNode(map, first[0].id));
  assert.equal(map.currentId, first[0].id);
  assert.equal(enterMapNode(map, first[0].id), false, 'повторный вход запрещён');
  const second = availableNodes(map);
  assert.ok(second.every(n => !n.visited && n.layer === 2), 'после шага доступны узлы слоя 2');
  // заблокированный узел слоя 3 недоступен
  const layer3 = map.nodes.filter(n => n.layer === 3);
  for (const n of layer3) assert.equal(enterMapNode(map, n.id), false, 'недостижимый узел нельзя выбрать');
});

test('makeGridFromDeck: 15 плиток + пустая, состав = колода; типовые и покопийные заточки раздельны', () => {
  const deck = ['sword', 'sword', 'axe', 'fire', 'meteor', 'runes', 'runes', 'heal', 'potion',
    'shield', 'ice', 'poison', 'web', 'chest', 'fang'];
  // upgrades — типовая (id → +сила, на ВСЕ копии); ups — массив параллельно deck:
  // первый меч дополнительно заточен кузнецом, второй нет; топор заточен как копия.
  const ctx = { upgrades: { sword: 2 }, ups: [1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], meta: { rareBought: {} } };
  const grid = makeGridFromDeck(deck, ctx);
  assert.equal(grid.length, 16);
  assert.equal(grid.filter(t => t === null).length, 1);
  assert.equal(grid.filter(t => t).length, 15);
  assert.deepEqual(grid.filter(t => t).map(t => t.id).sort(), deck.slice().sort());
  const swords = grid.filter(t => t && t.id === 'sword').map(t => t.power).sort((a, b) => b - a);
  assert.deepEqual(swords, [7, 6], 'два меча: 4 + 2 (тип) + 1 (копия) и 4 + 2 (тип) — копии качаются независимо');
  const axe = grid.find(t => t && t.id === 'axe');
  assert.equal(axe.power, 6, 'топор 5 + заточка копии 1');
});

test('rollDraftOffers: 3 разных плитки, без третьих копий; premium смещает к тяжёлым', () => {
  const deck = ['sword', 'sword', 'axe', 'fire', 'meteor', 'runes', 'runes', 'heal', 'potion',
    'shield', 'ice', 'poison', 'web', 'chest', 'fang'];
  for (let i = 0; i < 200; i++) {
    const offers = rollDraftOffers(deck, { random: mulberry32(i) });
    assert.equal(offers.length, 3);
    assert.equal(new Set(offers).size, 3, 'предложения различны');
    for (const id of offers) {
      assert.notEqual(id, 'sword', 'третьей копии меча быть не может');
      assert.notEqual(id, 'runes', 'третьей копии рун быть не может');
      assert.notEqual(id, 'curse', 'проклятия не предлагают');
    }
  }
  // premium: доля «тяжёлых» (вес 1-2) предложений выше
  const heavy = id => ['meteor', 'crown', 'hammer', 'mirror', 'bomb', 'chest', 'potion', 'web', 'chaos'].includes(id);
  let plainHeavy = 0, premiumHeavy = 0;
  const N = 4000;
  for (let i = 0; i < N; i++) {
    rollDraftOffers(deck, { random: Math.random }).forEach(id => { if (heavy(id)) plainHeavy++; });
    rollDraftOffers(deck, { random: Math.random, premium: true }).forEach(id => { if (heavy(id)) premiumHeavy++; });
  }
  assert.ok(premiumHeavy > plainHeavy, `premium даёт больше тяжёлых: ${premiumHeavy} vs ${plainHeavy} из ${N * 3}`);
});

test('replaceDeckTile: иммутабельность и замена первой копии', () => {
  const deck = ['sword', 'runes', 'sword'];
  const next = replaceDeckTile(deck, 'sword', 'axe');
  assert.deepEqual(deck, ['sword', 'runes', 'sword'], 'исходная колода не изменена');
  assert.deepEqual(next, ['axe', 'runes', 'sword']);
  assert.deepEqual(replaceDeckTile(deck, 'nope', 'axe'), deck, 'неизвестная жертва — без изменений');
});

test('makeEnemy: элита и босс усилены, имена помечены', () => {
  const base = makeEnemy(0);
  const elite = makeEnemy(0, Math.random, { type: 'elite' });
  const boss = makeEnemy(0, Math.random, { type: 'boss' });
  assert.ok(elite.hp > base.hp && elite.atk > base.atk && elite.reward > base.reward);
  assert.ok(elite.name.startsWith('Элитный '));
  assert.ok(boss.hp > elite.hp && boss.atk > elite.atk && boss.reward > elite.reward);
  assert.ok(boss.name.includes('Владыка акта'));
  assert.ok(!!boss.trait, 'босс всегда с особенностью');
  const goblinBoss = makeEnemy(0, Math.random, { type: 'boss' });
  assert.equal(goblinBoss.trait, 'rage', 'гоблин-босс получает ярость');
});

test('Забег: узлы карты, трофеи, акты, сокровищница, костёр, лавка', async () => {
  installDomStub();
  const state = await loadStateModule('saga');
  state.init();
  const st = state.gameState;
  const run = state.runStats;

  // стартовый бой уже назначен
  assert.equal(st.phase, 'battle');
  assert.equal(st.enemy.id, 'goblin');
  assert.ok(nodeAt(run.map, run.map.startId).visited, 'стартовый узел отмечен');

  // победа над стартовым узлом → трофей → карта
  state.victory();
  assert.equal(st.phase, 'draft');
  state.skipDraft();
  assert.equal(st.phase, 'map');

  // сокровищница: золото и премиум-трофей
  const goldBefore = state.meta.gold;
  state.treasureNode({ type: 'treasure' });
  assert.equal(st.phase, 'draft');
  assert.equal(st.draft.premium, true, 'сокровищница даёт редкий выбор');
  assert.ok(state.meta.gold > goldBefore, 'золото начислено');
  state.pickDraftOffer(0);
  const victim = run.deck[2];
  state.deckTilePick(victim);
  assert.equal(run.draftsTaken, 1);
  assert.equal(st.phase, 'map');

  // костёр: тренировка усиливает КОНКРЕТНУЮ копию (у копий одной плитки заточки независимы)
  st.phase = 'campfire';
  state.campfireChoice('train');
  assert.equal(st.phase, 'pick');
  assert.ok(run.deckUps.every(n => !n), 'заточек копий пока нет');
  const trainIdx = 0;
  state.deckTilePick(trainIdx);
  assert.equal(run.deckUps[trainIdx], 1, 'тренировка: +1 к силе выбранной копии');
  assert.ok(run.deckUps.every((n, i) => i === trainIdx || !n), 'остальные копии не тронуты');

  // лавка: реролл обновляет предложения, кузнец точит плитку за золото
  state.openShop();
  assert.equal(st.phase, 'shop');
  const offersBefore = st.shopOffers.map(o => o.id).join(',');
  state.meta.gold = 100;
  state.shopReroll();
  assert.equal(st.shopRerolls, 1);
  assert.notEqual(st.shopOffers.map(o => o.id).join(','), offersBefore, 'прилавок обновился');
  const smithCost = 12; // первый найм кузнеца: 12 + 4*0 (акт 1 — без наценки глубины)
  const goldBefore2 = state.meta.gold;
  state.smithStart();
  assert.equal(st.phase, 'pick');
  const smithIdx = 1;
  state.deckTilePick(smithIdx);
  assert.equal(state.meta.gold, goldBefore2 - smithCost, 'золото списано за кузнеца');
  assert.equal(st.phase, 'shop');
  assert.equal(run.deckUps[smithIdx], 1, 'кузнец точит выбранную копию, а не весь тип плитки');

  // босс: победа лечит до полного и открывает следующий акт
  state.openMap();
  const boss = nodeAt(run.map, run.map.bossId);
  boss.visited = true;
  run.map.currentId = boss.id; // как после enterNode босса
  state.startBattle({ type: 'boss' });
  st.playerHp = 10;
  const actBefore = run.map.act;
  state.victory();
  assert.equal(st.playerHp, st.playerMaxHp, 'после босса — полное лечение');
  assert.equal(run.map.act, actBefore + 1, 'акт увеличился');
  assert.ok(bossBeaten(run.map) === false, 'новая карта — босс новой карты не побеждён');
  assert.equal(st.draft.premium, true, 'трофей босса — редкий');
});

test('Цены лавки и наценка глубины', () => {
  assert.equal(depthMarkup(1), 1, 'акт 1 — без наценки');
  assert.equal(depthMarkup(2), 1.8, 'акт 2 — +80%');
  assert.equal(depthMarkup(3), 2.6, 'акт 3 — +160%');
  assert.equal(shopPrice(10, 1), 10);
  assert.equal(shopPrice(10, 2), 18);
  assert.equal(shopPrice(12, 2), 22); // 21.6 → 22
  const sharpen = SHOP_GOODS.find(g => g.id === 'sharpen');
  assert.deepEqual(sharpen.costs, [9, 15, 22, 30], 'Заточка: 9/15/22/30');
  const heart = SHOP_GOODS.find(g => g.id === 'heart');
  assert.deepEqual(heart.costs, [22, 36, 54], 'Сердце: 22/36/54');
});

test('Карта: узлы одного слоя не накладываются друг на друга', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const map = generateMap({ act: 1, random: mulberry32(seed) });
    for (let l = 1; l <= MAP_LAYERS - 2; l++) {
      const layer = map.nodes.filter(n => n.layer === l);
      for (let i = 0; i < layer.length; i++) {
        for (let j = i + 1; j < layer.length; j++) {
          const dx = Math.abs(layer[i].x - layer[j].x);
          assert.ok(dx >= 14, `слой ${l}: узлы разнесены по X (${layer[i].x.toFixed(1)} и ${layer[j].x.toFixed(1)})`);
        }
      }
    }
  }
});

test('Колода переживает бои: состав неизменен без трофеев', async () => {
  const state = await loadStateModule('saga2');
  state.init();
  const run = state.runStats;
  const deck0 = run.deck.slice();
  // несколько боёв подряд без трофеев
  for (let k = 0; k < 3; k++) {
    state.victory();
    state.skipDraft();
    state.startBattle({ type: k === 1 ? 'elite' : 'battle' });
    assert.deepEqual(run.deck, deck0, 'колода не дрейфует между боями');
  }
  // сетка каждого боя — та же колода
  assert.deepEqual(
    state.gameState.grid.filter(t => t).map(t => t.id).sort(),
    deck0.slice().sort(),
  );
});

/* ===== Карта: разнообразие маршрутов, отсутствие повторов, статистика ===== */

// Все маршруты старт → босс по рёбрам карты.
function mapRoutes(map) {
  const routes = [];
  const walk = (id, trail) => {
    const node = nodeAt(map, id);
    if (!node) return;
    const next = trail.concat(node);
    if (id === map.bossId) { routes.push(next); return; }
    for (const to of node.links) walk(to, next);
  };
  walk(map.startId, []);
  return routes;
}

test('Карта: нет прямых повторов shop → shop и campfire → campfire (1000 карт)', () => {
  for (let seed = 1; seed <= 1000; seed++) {
    const map = generateMap({ act: 1 + (seed % 3), random: mulberry32(seed) });
    const repeats = repeatTypeEdges(map);
    assert.deepEqual(repeats, [], `seed ${seed}: прямой повтор ${JSON.stringify(repeats)}`);
    // то же самое на реально доступных маршрутах: соседние узлы маршрута разного типа
    for (const route of mapRoutes(map)) {
      for (let k = 1; k < route.length; k++) {
        const a = route[k - 1], b = route[k];
        assert.ok(!(NO_REPEAT_TYPES.includes(a.type) && a.type === b.type),
          `seed ${seed}: на маршруте ${a.type} → ${b.type}`);
      }
    }
  }
});

test('Карта: лимиты узлов, валидность и разнообразие маршрутов (1000 карт)', () => {
  const N = 1000;
  const lists = { battle: [], elite: [], shop: [], campfire: [], treasure: [] };
  const routeTypeSeqs = new Set();
  let invalid = 0, safeMaps = 0, eliteToTreasure = 0;
  for (let seed = 1; seed <= N; seed++) {
    const map = generateMap({ act: 1 + (seed % 3), random: mulberry32(seed * 7919) });
    const problems = validateMap(map);
    if (problems.length) { invalid++; continue; }
    const counts = {};
    for (const n of map.nodes) counts[n.type] = (counts[n.type] || 0) + 1;
    for (const t of Object.keys(lists)) lists[t].push(counts[t] || 0);
    const routes = mapRoutes(map);
    assert.ok(routes.length >= 2, `seed ${seed}: к боссу минимум два маршрута`);
    for (const route of routes) {
      assert.equal(route[0].id, map.startId);
      assert.equal(route[route.length - 1].id, map.bossId);
      assert.equal(route.length, MAP_LAYERS, 'маршрут — по одному узлу на слой');
      routeTypeSeqs.add(route.slice(1, -1).map(n => n.type).join('>'));
    }
    // «слишком безопасный» маршрут — без боёв и элиты между стартом и боссом
    if (routes.some(r => r.slice(1, -1).every(n => n.type !== 'battle' && n.type !== 'elite'))) safeMaps++;
    const elite = map.nodes.find(n => n.type === 'elite');
    if (elite && elite.links.some(id => nodeAt(map, id).type === 'treasure')) eliteToTreasure++;
  }
  const avg = list => list.reduce((s, x) => s + x, 0) / list.length;

  assert.equal(invalid, 0, 'невалидных карт нет');
  assert.equal(Math.min(...lists.shop), 2, 'лавок не меньше 2');
  assert.equal(Math.max(...lists.shop), 2, 'лавок не больше 2');
  assert.ok(Math.min(...lists.campfire) >= 2 && Math.max(...lists.campfire) <= 3,
    `костров 2–3: ${Math.min(...lists.campfire)}–${Math.max(...lists.campfire)}`);
  assert.ok(avg(lists.campfire) >= 2.2 && avg(lists.campfire) <= 2.9,
    `среднее число костров в разумных пределах: ${avg(lists.campfire).toFixed(2)}`);
  assert.ok(Math.min(...lists.elite) >= 1 && Math.max(...lists.elite) <= NODE_LIMITS.elite.max);
  assert.ok(Math.min(...lists.treasure) >= 1 && Math.max(...lists.treasure) <= NODE_LIMITS.treasure.max);
  assert.ok(safeMaps / N < 0.25, `безопасных карт без боёв мало: ${safeMaps}/${N}`);
  assert.ok(eliteToTreasure / N > 0.05, `элита иногда ведёт в сокровищницу: ${eliteToTreasure}/${N}`);
  assert.ok(routeTypeSeqs.size > 100, `порядок типов на маршрутах разнообразен: ${routeTypeSeqs.size}`);
});

test('validateMap: ловит прямые повторы типов, repeatTypeEdges их перечисляет', () => {
  const build = type => ({
    act: 1, startId: 'n0', bossId: 'n3', currentId: 'n0',
    nodes: [
      { id: 'n0', layer: 0, col: 1, type: 'battle', links: ['n1'] },
      { id: 'n1', layer: 1, col: 1, type, links: ['n2'] },
      { id: 'n2', layer: 2, col: 1, type, links: ['n3'] },
      { id: 'n3', layer: 3, col: 1, type: 'boss', links: [] },
    ],
  });
  for (const type of NO_REPEAT_TYPES) {
    assert.ok(validateMap(build(type)).some(p => p.includes('повтор')), `повтор «${type}» найден`);
    assert.deepEqual(repeatTypeEdges(build(type)).map(r => r.type), [type]);
  }
  assert.deepEqual(validateMap(generateMap({ act: 1, random: mulberry32(2024) })), []);
});

// ===== Регрессия: заточка КОНКРЕТНОЙ копии (кузнец/костёр), не всего типа плитки =====
test('Два арбалета: кузнец точит один — второй не прокачивается', async () => {
  const state = await loadStateModule('smithcopy');
  state.init();
  const run = state.runStats;
  // колода с двумя арбалетами (как у игрока после трофеев)
  const deck = run.deck.slice();
  deck[0] = 'xbow';
  deck[1] = 'xbow';
  run.deck = deck;
  run.deckUps = deck.map(() => 0);
  const st = state.gameState;

  state.openShop();
  assert.equal(st.phase, 'shop');
  state.meta.gold = 100;
  const goldBefore = state.meta.gold;
  state.smithStart();
  assert.equal(st.phase, 'pick');
  // кузнец точит ПЕРВУЮ копию арбалета (индекс 0)
  state.deckTilePick(0);
  assert.equal(run.deckUps[0], 1, 'выбранная копия арбалета заточена: +1');
  assert.equal(run.deckUps[1], 0, 'второй арбалет НЕ прокачился (баг фикса)');
  assert.equal(state.meta.gold, goldBefore - 12, 'золото списано');

  // сетка боя: копии арбалета имеют РАЗНУЮ силу (3 и 2)
  st.grid = makeGridFromDeck(run.deck, { upgrades: state.meta.upgrades, ups: run.deckUps, meta: state.meta });
  const bows = st.grid.filter(t => t && t.id === 'xbow').map(t => t.power).sort((a, b) => b - a);
  assert.deepEqual(bows, [3, 2], 'в бою два арбалета разной силы: 2+1 и 2');

  // тренировка у костра — второй арбалет, тоже только одна копия
  st.phase = 'campfire';
  state.campfireChoice('train');
  state.deckTilePick(1);
  assert.equal(run.deckUps[1], 1, 'тренировка второй копии: +1');
  assert.equal(run.deckUps[0], 1, 'первая копия не изменилась');

  // типовая заточка лавки («Укрепление» щита) действует на ВСЕ копии — на то она и типовая
  state.meta.upgrades.shield = 1;
  st.grid = makeGridFromDeck(run.deck, { upgrades: state.meta.upgrades, ups: run.deckUps, meta: state.meta });
  // (в этой колоде щита может не быть — проверка типовой логики на makeTile)
  assert.equal(makeTile('shield', { upgrades: { shield: 1 }, meta: state.meta }).power, 4,
    'Укрепление щита +1 действует на любую копию щита');
  assert.equal(makeTile('xbow', { upgrades: {}, up: 2, meta: state.meta }).power, 4,
    'заточка копии арбалета: 2 + 2');
});
