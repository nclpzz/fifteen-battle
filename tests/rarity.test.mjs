// Тесты этапа редкостей: данные плиток по уровням редкости, драфт по уровням, новые механики.
// Запуск: node tests/rarity.test.mjs   (или node --test tests/)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TILES_DEF, POOL, DECK_COMPOSITION, RARITIES, RARITY_ORDER, rarityOf, tilesByRarity, rarityAtLeast,
} from '../src/data/tiles/index.js';
import { COMMON_TILES } from '../src/data/tiles/common.js';
import { RARE_TILES } from '../src/data/tiles/rare.js';
import { EPIC_TILES } from '../src/data/tiles/epic.js';
import { LEGENDARY_TILES } from '../src/data/tiles/legendary.js';
import {
  draftRarityWeights, draftGuarantee, draftDepth, DRAFT_RARITY_TABLE, DRAFT_DEPTH_MAX,
} from '../src/data/balance.js';
import { rollDraftOffers, makeTile, MAX_COPIES, DECK_SIZE } from '../src/game/board.js';
import {
  colBoost, colBoostInfo, tileBasePower, adjacentBattleBonus, forecastTurn,
} from '../src/game/combat.js';
import { installDomStub, loadStateModule } from './dom-stub.mjs';

const META = { itemLv: {}, rareBought: {} };
const TILE_CTX = { upgrades: {}, meta: { rareBought: {} } };
const RARITY_NAMES = new Set(RARITY_ORDER);

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tile(id) { return makeTile(id, TILE_CTX); }
// Верхний ряд: массив из 4 id/null; below — { индекс: id }
function gridOf(top = [], below = {}) {
  const grid = new Array(16).fill(null);
  for (let col = 0; col < 4; col++) if (top[col]) grid[col] = tile(top[col]);
  for (const [idx, id] of Object.entries(below)) grid[Number(idx)] = tile(id);
  return grid;
}
function stateOf(o = {}) {
  return {
    grid: o.grid || gridOf([]),
    enemy: o.enemy || { id: 'dummy', name: 'Манекен', trait: null, armor: 0 },
    enemyHp: o.enemyHp ?? 100,
    enemyMaxHp: o.enemyMaxHp ?? (o.enemyHp ?? 100),
    enemyAtk: o.enemyAtk ?? 5,
    block: o.block ?? 0,
    enemyPoison: o.enemyPoison ?? { dmg: 0, turns: 0 },
    enemyFrost: o.enemyFrost ?? { amt: 0, turns: 0 },
    playerPoison: o.playerPoison ?? { dmg: 0, turns: 0 },
    enemyStun: o.enemyStun ?? false,
    reflectNext: o.reflectNext ?? false,
    enemyAtkCut: o.enemyAtkCut ?? 0,
    nextMovePenalty: o.nextMovePenalty ?? 0,
    playerHp: o.playerHp ?? 40,
    playerMaxHp: o.playerMaxHp ?? 40,
    turn: o.turn ?? 1,
  };
}

// ===== 1. Данные и редкости =====

test('Редкости: поле rarity у каждой плитки, файлы редкости согласованы, type/deckRole не смешаны', () => {
  const files = [
    ['common', COMMON_TILES], ['rare', RARE_TILES], ['epic', EPIC_TILES], ['legendary', LEGENDARY_TILES],
  ];
  for (const [rarity, list] of files) {
    assert.ok(list.length > 0, `файл ${rarity} пуст`);
    for (const def of list) {
      assert.equal(def.rarity, rarity, `${def.id}: лежит в файле ${rarity}, а редкость ${def.rarity}`);
    }
  }
  const all = files.flatMap(([, list]) => list);
  assert.equal(all.length, TILES_DEF.length, 'TILES_DEF = объединение файлов редкости');
  assert.deepEqual(all.map(t => t.id), TILES_DEF.map(t => t.id), 'порядок агрегатора = порядок файлов');

  const ids = new Set();
  for (const def of TILES_DEF) {
    assert.ok(def.id && typeof def.id === 'string', 'id плитки — строка');
    assert.ok(!ids.has(def.id), `дубликат id: ${def.id}`);
    ids.add(def.id);
    assert.ok(RARITY_NAMES.has(def.rarity), `${def.id}: редкость ${def.rarity} не из списка`);
    assert.ok(RARITIES[def.rarity] && RARITIES[def.rarity].name, `${def.id}: у редкости нет названия`);
    assert.ok(def.name && def.icon, `${def.id}: нет имени или иконки`);
    assert.ok(def.type && typeof def.type === 'string', `${def.id}: нет боевой механики type`);
    assert.ok(def.desc && def.desc.length > 20, `${def.id}: нет понятного описания`);
    assert.equal(typeof def.power, 'number', `${def.id}: power не число`);
    assert.equal(typeof def.boost, 'number', `${def.id}: boost не число`);
    // редкость — отдельное поле, а не подмена type/deckRole
    assert.ok(!RARITY_NAMES.has(def.type), `${def.id}: редкость попала в type`);
    assert.ok(!RARITY_NAMES.has(def.deckRole), `${def.id}: редкость попала в deckRole`);
  }

  // легендарных немного, и каждый уровень представлен
  assert.ok(tilesByRarity('legendary').length >= 2 && tilesByRarity('legendary').length <= 4,
    `легендарных плиток: ${tilesByRarity('legendary').length}`);
  for (const rarity of RARITY_ORDER) assert.ok(tilesByRarity(rarity).length > 0, `уровень ${rarity} пуст`);
  assert.ok(rarityAtLeast('epic', 'rare'));
  assert.ok(!rarityAtLeast('common', 'rare'));
  assert.ok(rarityAtLeast('legendary', 'legendary'));
  assert.equal(rarityOf('crown'), 'legendary');
  assert.equal(rarityOf('sword'), 'common');
  assert.equal(rarityOf('unknown-tile'), null);

  // у каждой генерабельной плитки есть вес, проклятие в генерацию не идёт
  for (const def of TILES_DEF) {
    assert.ok(POOL[def.id] > 0, `${def.id}: нет веса POOL`);
    if (def.id === 'curse') assert.equal(def.deckRole, null);
    else assert.ok(def.deckRole, `${def.id}: нет deckRole`);
  }
  assert.equal(Object.values(DECK_COMPOSITION).reduce((a, b) => a + b, 0), DECK_SIZE);
});

test('Новые плитки этапа: 7 штук, у каждой тип, роль, редкость и описание', () => {
  const expected = {
    echo: { type: 'attack', deckRole: 'attack', rarity: 'rare' },
    snare: { type: 'trap', deckRole: 'status', rarity: 'common' },
    prism: { type: 'amplify', deckRole: 'boost', rarity: 'legendary' },
    berserk: { type: 'attack', deckRole: 'attack', rarity: 'epic' },
    spikes: { type: 'thorns', deckRole: 'defense', rarity: 'rare' },
    plague: { type: 'poison', deckRole: 'status', rarity: 'epic' },
    scale: { type: 'trade', deckRole: 'economy', rarity: 'rare' },
  };
  for (const [id, want] of Object.entries(expected)) {
    const def = TILES_DEF.find(t => t.id === id);
    assert.ok(def, `плитка ${id} отсутствует`);
    assert.equal(def.type, want.type, `${id}: type`);
    assert.equal(def.deckRole, want.deckRole, `${id}: deckRole`);
    assert.equal(def.rarity, want.rarity, `${id}: rarity`);
    assert.ok(def.desc.length > 25, `${id}: описание слишком короткое`);
    assert.ok(POOL[id] > 0, `${id}: нет веса POOL`);
  }
  // слабые категории стали разнообразнее
  assert.ok(TILES_DEF.filter(t => t.deckRole === 'status').length >= 3, 'status: яд, капкан, чума');
  assert.ok(TILES_DEF.filter(t => t.deckRole === 'economy').length >= 2, 'economy: сундук и весы');
  assert.ok(MAX_COPIES >= 2, 'лимит копий сохранён');
});

// ===== 2. Драфт по уровням редкости =====

const BASE_DECK = ['sword', 'sword', 'axe', 'fire', 'totem', 'runes', 'runes', 'heal', 'potion',
  'shield', 'ice', 'poison', 'web', 'chest', 'fang'];

function draftShare(source, { act = 1, wins = 0, n = 2000, deck = BASE_DECK } = {}) {
  const rng = mulberry32(4242 + act * 31 + wins);
  const total = { common: 0, rare: 0, epic: 0, legendary: 0 };
  let offers = 0;
  for (let i = 0; i < n; i++) {
    const got = rollDraftOffers(deck, { random: rng, source, act, wins });
    assert.equal(got.length, 3, `${source}: должно быть 3 предложения`);
    assert.equal(new Set(got).size, 3, `${source}: предложения уникальны`);
    for (const id of got) {
      assert.notEqual(id, 'curse', 'проклятие не предлагается');
      assert.ok(rarityOf(id), `${source}: неизвестная плитка ${id}`);
      total[rarityOf(id)] += 1;
      offers += 1;
    }
  }
  const share = {};
  for (const r of RARITY_ORDER) share[r] = total[r] / offers;
  share.top = (share.epic || 0) + (share.legendary || 0);
  return share;
}

test('Драфт обычного боя: в основном обычные и редкие плитки', () => {
  const s = draftShare('battle');
  assert.ok(s.common > 0.45, `обычных слишком мало: ${s.common.toFixed(3)}`);
  assert.ok(s.common + s.rare > 0.85, `обычные+редкие: ${(s.common + s.rare).toFixed(3)}`);
  assert.ok(s.epic + s.legendary < 0.15, `эпические+легендарные: ${s.top.toFixed(3)}`);
});

test('Первые два трофея обычного боя гарантируют хотя бы одну редкую плитку', () => {
  const rng = mulberry32(8162);
  for (const wins of [1, 2]) {
    for (let i = 0; i < 300; i++) {
      const offers = rollDraftOffers(BASE_DECK, { random: rng, source: 'battle', act: 1, wins });
      assert.ok(offers.some(id => rarityAtLeast(rarityOf(id), 'rare')),
        `победа ${wins}: ранний трофей должен содержать редкую плитку (${offers.join(', ')})`);
    }
  }
  const later = rollDraftOffers(BASE_DECK, { random: mulberry32(99), source: 'battle', act: 1, wins: 3 });
  assert.equal(later.length, 3, 'после первых двух побед обычный алгоритм остаётся прежним');
});

test('Первый боевой трофей знакомит с «Эхом», не нарушая реролл и лимит копий', () => {
  const first = rollDraftOffers(BASE_DECK, {
    random: mulberry32(4321), source: 'battle', act: 1, wins: 1,
  });
  assert.ok(first.includes('echo'), `первый трофей должен показать «Эхо»: ${first}`);
  assert.ok(first.some(id => rarityAtLeast(rarityOf(id), 'rare')),
    '«Эхо» само выполняет гарантию редкой плитки');

  const rerolled = rollDraftOffers(BASE_DECK, {
    random: mulberry32(4321), source: 'battle', act: 1, wins: 1, exclude: ['echo'],
  });
  assert.ok(!rerolled.includes('echo'), 'реролл не должен возвращать исключённое «Эхо»');
  assert.ok(rerolled.some(id => rarityAtLeast(rarityOf(id), 'rare')),
    'при исключённом «Эхе» сохраняется гарантия редкости');

  const capped = rollDraftOffers([...BASE_DECK, 'echo', 'echo'], {
    random: mulberry32(4321), source: 'battle', act: 1, wins: 1,
  });
  assert.ok(!capped.includes('echo'), 'третья копия «Эха» не предлагается');
  assert.ok(capped.some(id => rarityAtLeast(rarityOf(id), 'rare')),
    'при исчерпанном «Эхе» сохраняется гарантия редкости');
});

test('Драфт элиты и сокровищницы выше по качеству, босс — без обычных и с гарантией', () => {
  const battle = draftShare('battle');
  const elite = draftShare('elite');
  const treasure = draftShare('treasure');
  const boss = draftShare('boss');
  assert.ok(elite.top > battle.top + 0.15, `элита ${elite.top.toFixed(3)} vs бой ${battle.top.toFixed(3)}`);
  assert.ok(treasure.top > battle.top + 0.2, `сокровищница ${treasure.top.toFixed(3)} vs бой ${battle.top.toFixed(3)}`);
  assert.ok(elite.common < 0.35 && treasure.common < 0.3, 'у элиты/сокровищницы мало обычных');
  assert.ok(boss.common === 0, `босс не должен предлагать обычные: ${boss.common}`);
  assert.ok(boss.top > 0.6, `у босса большинство предложений — эпик/легендарка: ${boss.top.toFixed(3)}`);
  assert.ok(boss.legendary > 0.1, `легендарные у босса должны встречаться: ${boss.legendary.toFixed(3)}`);
  assert.ok(boss.top > elite.top + 0.2, `босс ценнее элиты: ${boss.top.toFixed(3)} vs ${elite.top.toFixed(3)}`);

  // Гарантии: элита/сокровищница — минимум редкая плитка, босс — минимум эпическая
  const rng = mulberry32(99);
  for (let i = 0; i < 500; i++) {
    for (const source of ['elite', 'treasure']) {
      const got = rollDraftOffers(BASE_DECK, { random: rng, source, act: 1, wins: 0 });
      assert.ok(got.some(id => rarityAtLeast(rarityOf(id), 'rare')), `${source} без редкой плитки: ${got}`);
    }
    const bossOffers = rollDraftOffers(BASE_DECK, { random: rng, source: 'boss', act: 1, wins: 0 });
    assert.ok(bossOffers.some(id => rarityAtLeast(rarityOf(id), 'epic')),
      `трофей босса без эпической/легендарной: ${bossOffers}`);
    assert.ok(bossOffers.every(id => rarityOf(id) !== 'common'), `у босса обычная плитка: ${bossOffers}`);
  }
});

test('Драфт: без дублей, проклятий и третьих копий; лимит копий учитывается', () => {
  const deck = ['sword', 'sword', 'runes', 'runes', 'meteor', 'meteor', 'crown', 'crown', 'prism', 'prism',
    'heal', 'heal', 'shield', 'ice', 'poison'];
  const rng = mulberry32(7);
  for (let i = 0; i < 600; i++) {
    for (const source of ['battle', 'elite', 'treasure', 'boss']) {
      const offers = rollDraftOffers(deck, { random: rng, source, act: 3, wins: 12 });
      assert.ok(offers.length <= 3);
      assert.equal(new Set(offers).size, offers.length, 'предложения не дублируются');
      for (const id of offers) {
        assert.notEqual(id, 'curse');
        assert.notEqual(id, 'sword', 'третья копия меча');
        assert.notEqual(id, 'runes', 'третья копия рун');
        assert.notEqual(id, 'meteor', 'третья копия метеора (эпик)');
        assert.notEqual(id, 'crown', 'третья копия короны (легендарка)');
        assert.notEqual(id, 'prism', 'третья копия призмы (легендарка)');
        assert.ok(rarityOf(id), `неизвестная плитка ${id}`);
      }
    }
  }
});

test('Драфт: fallback, когда редких/эпических плиток не осталось (лимит копий не нарушается)', () => {
  // В колоде по 2 копии каждой не-обычной плитки → доступны только обычные.
  const noTop = [];
  for (const def of TILES_DEF) {
    if (!def.deckRole || def.rarity === 'common') continue;
    noTop.push(def.id, def.id);
  }
  assert.ok(noTop.length > DECK_SIZE, 'подготовка: в колоде больше 15 записей — это тест границ');
  const rng = mulberry32(3);
  for (let i = 0; i < 200; i++) {
    const offers = rollDraftOffers(noTop, { random: rng, source: 'boss', act: 2, wins: 5 });
    assert.equal(offers.length, 3, 'обычный пул ещё не пуст — предложений 3');
    assert.equal(new Set(offers).size, 3);
    for (const id of offers) assert.equal(rarityOf(id), 'common', `в fallback попалась ${id}`);
  }
  // В колоде по 2 копии ВСЕХ генерабельных плиток → предлагать нечего, откат безопасный (пусто)
  const all = [];
  for (const def of TILES_DEF) {
    if (!def.deckRole) continue;
    all.push(def.id, def.id);
  }
  const empty = rollDraftOffers(all, { random: mulberry32(4), source: 'boss', act: 1, wins: 0 });
  assert.deepEqual(empty, [], 'лимит копий важнее количества предложений');
});

test('Драфт: старый флаг premium = источник elite; глубина забега повышает редкость', () => {
  const deck = BASE_DECK.slice();
  assert.deepEqual(
    rollDraftOffers(deck, { premium: true, random: mulberry32(5) }),
    rollDraftOffers(deck, { source: 'elite', random: mulberry32(5) }),
    'premium должен совпадать с источником elite',
  );
  assert.equal(draftGuarantee('battle'), null);
  assert.equal(draftGuarantee('elite'), 'rare');
  assert.equal(draftGuarantee('boss'), 'epic');

  const topShare = w => {
    const total = w.common + w.rare + w.epic + w.legendary;
    return (w.epic + w.legendary) / total;
  };
  const shallow = draftRarityWeights({ source: 'battle', act: 1, wins: 0 });
  const deep = draftRarityWeights({ source: 'battle', act: 3, wins: 12 });
  assert.ok(topShare(deep) > topShare(shallow) + 0.05, 'в глубине эпик/легендарки чаще');
  assert.ok(deep.common < shallow.common, 'обычных в глубине меньше');
  // сдвиг ограничен потолком
  const crazy = draftRarityWeights({ source: 'battle', act: 50, wins: 500 });
  const capped = draftRarityWeights({ source: 'battle', act: 100, wins: 1000 });
  assert.equal(draftDepth(50, 500), DRAFT_DEPTH_MAX);
  assert.deepEqual(crazy, capped, 'глубина упирается в потолок');
  // у каждого источника таблица весов полная
  for (const source of Object.keys(DRAFT_RARITY_TABLE)) {
    const w = draftRarityWeights({ source, act: 1, wins: 0 });
    for (const r of RARITY_ORDER) assert.ok(w[r] >= 0, `${source}: вес ${r} отрицательный`);
    assert.ok(w.common + w.rare + w.epic + w.legendary > 0, `${source}: нулевые веса`);
  }
});

// ===== 3. Новые механики: прогноз =====

test('«Эхо»: +2 за каждую соседнюю боевую плитку в верхнем ряду', () => {
  const solo = forecastTurn(stateOf({ grid: gridOf(['echo']) }), META);
  assert.equal(solo.tiles[0].effective, 2, 'без соседей — базовая сила');
  const one = forecastTurn(stateOf({ grid: gridOf(['echo', 'sword']) }), META);
  assert.equal(one.tiles[0].effective, 4, 'один сосед-боец +2');
  assert.equal(one.tiles[0].adjacency, 2);
  const two = forecastTurn(stateOf({ grid: gridOf(['sword', 'echo', 'dagger']) }), META);
  assert.equal(two.tiles[1].effective, 6, 'два соседа-бойца +4');
  const vampire = forecastTurn(stateOf({ grid: gridOf(['echo', 'fang']) }), META);
  assert.equal(vampire.tiles[0].effective, 4, 'Клык — тоже боевая плитка');
  const support = forecastTurn(stateOf({ grid: gridOf(['echo', 'shield', 'heal']) }), META);
  assert.equal(support.tiles[0].effective, 2, 'щит и лечение — не боевые плитки');
  // и в бою, и в базовой силе
  const grid = gridOf(['echo', 'sword']);
  assert.equal(adjacentBattleBonus(grid, 0, grid[0]), 2);
  assert.equal(tileBasePower(grid, 0, grid[0], 40, 40), 4);
});

test('«Капкан»: ослабляет следующую атаку врага, складывается, но не ниже 1', () => {
  const none = forecastTurn(stateOf({ grid: gridOf([]), enemyAtk: 5 }), META);
  assert.equal(none.totals.incomingLoss, 5);
  const one = forecastTurn(stateOf({ grid: gridOf(['snare']), enemyAtk: 5 }), META);
  assert.equal(one.enemyAttack.trapCut, 2);
  assert.equal(one.totals.incomingLoss, 3, 'атака 5 − 2 = 3');
  const two = forecastTurn(stateOf({ grid: gridOf(['snare', 'snare']), enemyAtk: 5 }), META);
  assert.equal(two.enemyAttack.trapCut, 4);
  assert.equal(two.enemyAttack.afterTrap, 1, 'атака не опускается ниже 1');
  assert.equal(two.totals.incomingLoss, 1);
  const weak = forecastTurn(stateOf({ grid: gridOf(['snare']), enemyAtk: 1 }), META);
  assert.equal(weak.enemyAttack.trapCut, 0, 'атаку 1 капкан не ослабляет');
  assert.equal(weak.totals.incomingLoss, 1);
  // перенос с прошлого хода учитывается и расходуется
  const carried = forecastTurn(stateOf({ grid: gridOf([]), enemyAtk: 5, enemyAtkCut: 3 }), META);
  assert.equal(carried.enemyAttack.trapCut, 3);
  assert.equal(carried.statuses.enemyAtkCut, 0, 'после атаки капкан израсходован');
  // с обморожением складывается
  const withFrost = forecastTurn(stateOf({
    grid: gridOf(['snare']), enemyAtk: 5, enemyFrost: { amt: 2, turns: 2 },
  }), META);
  assert.equal(withFrost.enemyAttack.frostCut, 2);
  assert.equal(withFrost.enemyAttack.trapCut, 2);
  assert.equal(withFrost.enemyAttack.afterTrap, 1);
});

test('«Призма»: удваивает ↑+ цепочку над собой, сама цепочку не тянет', () => {
  const withPrism = gridOf(['sword'], { 4: 'runes', 8: 'prism' });
  const info = colBoostInfo(withPrism, 0);
  assert.equal(info.base, 3);
  assert.equal(info.boost, 6, '↑+3 удвоен');
  assert.equal(info.amplified, true);
  assert.equal(info.tiles.length, 1, 'сама Призма в цепочку ↑+ не входит');
  const f = forecastTurn(stateOf({ grid: withPrism, enemyHp: 100 }), META);
  assert.equal(f.tiles[0].boost, 6);
  assert.equal(f.tiles[0].effective, 10, 'меч 4 + 6');
  assert.equal(f.tiles[0].amplified, true);

  // без цепочки Призма бесполезна
  const alone = gridOf(['sword'], { 4: 'prism' });
  assert.equal(colBoost(alone, 0), 0);
  assert.equal(forecastTurn(stateOf({ grid: alone }), META).tiles[0].effective, 4);

  // цепочка под Призмой не продолжается
  const cut = gridOf(['sword'], { 4: 'runes', 8: 'prism', 12: 'runes' });
  assert.equal(colBoost(cut, 0), 6, 'руны под Призмой в цепочку не входят');

  // две ↑+-плитки подряд → сумма удваивается
  const two = gridOf(['sword'], { 4: 'runes', 8: 'power', 12: 'prism' });
  assert.equal(colBoostInfo(two, 0).base, 5);
  assert.equal(colBoost(two, 0), 10, '(3 + 2) × 2');
  assert.equal(forecastTurn(stateOf({ grid: two }), META).tiles[0].effective, 14, 'меч 4 + 10');

  // проклятие под верхней плиткой по-прежнему рвёт цепочку
  const cursed = gridOf(['sword'], { 4: 'curse', 8: 'prism' });
  assert.equal(colBoost(cursed, 0), 0);
});

test('«Берсерк»: −2 HP вам за удар, урон ×2 при HP не больше половины', () => {
  const full = forecastTurn(stateOf({ grid: gridOf(['berserk']), playerHp: 40, playerMaxHp: 40 }), META);
  assert.equal(full.tiles[0].effective, 4);
  assert.equal(full.tiles[0].berserkDouble, false);
  assert.equal(full.totals.selfDamage, 2, 'самоурон 2 при любом HP');

  const half = forecastTurn(stateOf({ grid: gridOf(['berserk']), playerHp: 20, playerMaxHp: 40 }), META);
  assert.equal(half.tiles[0].effective, 8, 'ровно половина HP — уже ярость');
  assert.equal(half.tiles[0].berserkDouble, true);

  const above = forecastTurn(stateOf({ grid: gridOf(['berserk']), playerHp: 21, playerMaxHp: 40 }), META);
  assert.equal(above.tiles[0].effective, 4, 'чуть выше половины — без удвоения');

  const boosted = forecastTurn(stateOf({
    grid: gridOf(['berserk'], { 4: 'runes' }), playerHp: 10, playerMaxHp: 40,
  }), META);
  assert.equal(boosted.tiles[0].effective, 11, 'удвоение идёт до ↑+ (4×2 + 3)');
});

test('«Шипы»: тратят часть блока и наносят столько же урона', () => {
  const withBlock = forecastTurn(stateOf({ grid: gridOf(['spikes']), block: 6 }), META);
  assert.equal(withBlock.tiles[0].thorns.converted, 4);
  assert.equal(withBlock.tiles[0].thorns.blockAfter, 2);
  assert.equal(withBlock.totals.damage.expected, 4);
  assert.equal(withBlock.totals.block, 0, 'шипы не добавляют блок');

  const small = forecastTurn(stateOf({ grid: gridOf(['spikes']), block: 2 }), META);
  assert.equal(small.tiles[0].thorns.converted, 2, 'блока меньше силы — тратится сколько есть');
  assert.equal(small.totals.damage.expected, 2);
  assert.equal(small.statuses.block, 0);

  const noBlock = forecastTurn(stateOf({ grid: gridOf(['spikes']), block: 0 }), META);
  assert.equal(noBlock.tiles[0].thorns.converted, 0);
  assert.equal(noBlock.totals.damage.expected, 0, 'без блока шипы не бьют');

  const armored = forecastTurn(stateOf({
    grid: gridOf(['spikes']), block: 6, enemy: { id: 'golem', trait: 'armor', armor: 2 },
  }), META);
  assert.equal(armored.totals.damage.expected, 2, 'броня врага ослабляет шипы как обычный урон');

  // блок, добавленный ранее в этом же ходу, шипы видят
  const sequence = forecastTurn(stateOf({ grid: gridOf(['shield', 'spikes']), block: 0 }), META);
  assert.equal(sequence.tiles[0].block.after, 3);
  assert.equal(sequence.tiles[1].thorns.converted, 3);
});

test('«Чума»: складывается с ядом (не выше 9), «Яд» по-прежнему берёт максимум', () => {
  const add = forecastTurn(stateOf({
    grid: gridOf(['plague']), enemyPoison: { dmg: 3, turns: 2 },
  }), META);
  assert.equal(add.tiles[0].poison.dmg, 5, '3 + 2');
  assert.equal(add.tiles[0].poison.turns, 5, '2 + 3 хода');

  const fresh = forecastTurn(stateOf({ grid: gridOf(['plague']) }), META);
  assert.equal(fresh.tiles[0].poison.dmg, 2);
  assert.equal(fresh.tiles[0].poison.turns, 3);

  const capped = forecastTurn(stateOf({
    grid: gridOf(['plague']), enemyPoison: { dmg: 8, turns: 1 },
  }), META);
  assert.equal(capped.tiles[0].poison.dmg, 9, 'потолок 9 в ход');

  const strong = forecastTurn(stateOf({
    grid: gridOf(['plague']), enemyPoison: { dmg: 11, turns: 1 },
  }), META);
  assert.equal(strong.tiles[0].poison.dmg, 11, 'уже сильный яд чума не ослабляет');

  const max = forecastTurn(stateOf({
    grid: gridOf(['poison']), enemyPoison: { dmg: 3, turns: 2 },
  }), META);
  assert.equal(max.tiles[0].poison.dmg, 3, 'обычный яд не складывается');

  // яд тикает в этом же ходу — сумма видна в уроне
  const tick = forecastTurn(stateOf({
    grid: gridOf(['plague']), enemyPoison: { dmg: 3, turns: 2 },
  }), META);
  assert.equal(tick.poisonTick.dmg, 5, 'тик яда = новая сила яда');
});

test('«Весы»: золото и блок за один ход', () => {
  const f = forecastTurn(stateOf({ grid: gridOf(['scale']) }), META);
  assert.equal(f.totals.gold, 2);
  assert.equal(f.totals.block, 2);
  assert.equal(f.tiles[0].block.after, 2, 'блок копится до атаки врага');
  // с ↑+ обе награды растут
  const boosted = forecastTurn(stateOf({ grid: gridOf(['scale'], { 4: 'runes' }) }), META);
  assert.equal(boosted.totals.gold, 5);
  assert.equal(boosted.totals.block, 5);
});

// ===== 4. Новые механики: реальный бой =====

installDomStub();
const state = await loadStateModule('rarity');

// Детерминированный ход: без критов/уклонений/случайного +1 к атаке врага.
async function endTurnQuiet() {
  const orig = Math.random;
  Math.random = () => 0.99;
  try { await state.endTurn(); } finally { Math.random = orig; }
}

function setupBattle({ top = [], below = {}, enemyAtk = 0, block = 0, playerHp = 40, enemyPoison = null }) {
  state.init();
  const st = state.gameState;
  st.enemy = { id: 'dummy', name: 'Манекен', icon: '🎯', hp: 500, atk: enemyAtk, reward: 0, trait: null, traitDesc: '', armor: 0 };
  st.enemyHp = 500; st.enemyMaxHp = 500; st.enemyAtk = enemyAtk;
  st.turn = 1;
  st.playerHp = playerHp; st.playerMaxHp = 40;
  st.block = block;
  st.enemyStun = false; st.reflectNext = false; st.enemyAtkCut = 0;
  st.enemyPoison = enemyPoison || { dmg: 0, turns: 0 };
  st.enemyFrost = { amt: 0, turns: 0 };
  st.playerPoison = { dmg: 0, turns: 0 };
  st.grid = gridOf(top, below);
  return st;
}

test('Бой: «Капкан» ослабляет атаку врага на 2 (5 → 3) и расходуется', async () => {
  const st = setupBattle({ top: ['snare', null, null, null], enemyAtk: 5 });
  await endTurnQuiet();
  assert.equal(st.playerHp, 37, '40 − (5 − 2)');
  assert.equal(st.enemyAtkCut, 0, 'после атаки капкан израсходован');
});

test('Бой: «Призма» удваивает цепочку ↑+ (меч 4 + 6 = 10)', async () => {
  const st = setupBattle({ top: ['sword', null, null, null], below: { 4: 'runes', 8: 'prism' } });
  await endTurnQuiet();
  assert.equal(500 - st.enemyHp, 10, 'меч 4 + удвоенные руны 6');
});

test('Бой: «Берсерк» бьёт на 4 и снимает 2 HP, при половине HP — на 8', async () => {
  const full = setupBattle({ top: ['berserk', null, null, null], playerHp: 40 });
  await endTurnQuiet();
  assert.equal(500 - full.enemyHp, 4);
  assert.equal(full.playerHp, 38, 'самоурон 2');

  const low = setupBattle({ top: ['berserk', null, null, null], playerHp: 20 });
  await endTurnQuiet();
  assert.equal(500 - low.enemyHp, 8, 'ярость ×2');
  assert.equal(low.playerHp, 18, 'самоурон 2');
});

test('Бой: «Эхо» получает +2 от соседней боевой плитки', async () => {
  const st = setupBattle({ top: ['sword', 'echo', null, null] });
  await endTurnQuiet();
  assert.equal(500 - st.enemyHp, 4 + 4, 'меч 4 + эхо (2 + 2)');
});

test('Бой: «Шипы» превращают блок в урон', async () => {
  const st = setupBattle({ top: ['spikes', null, null, null], block: 6, enemyAtk: 0 });
  await endTurnQuiet();
  assert.equal(500 - st.enemyHp, 4, '4 блока → 4 урона');
  assert.equal(st.block, 2, 'блок уменьшился на 4');
});

test('Бой: «Чума» складывается с ядом, «Весы» дают золото и блок', async () => {
  const plague = setupBattle({ top: ['plague', null, null, null], enemyPoison: { dmg: 2, turns: 1 } });
  await endTurnQuiet();
  assert.equal(plague.enemyPoison.dmg, 4, '2 + 2');
  assert.equal(500 - plague.enemyHp, 4, 'яд тикнул новой силой');
  assert.equal(plague.enemyPoison.turns, 3, '1 + 3 − 1 (тик)');

  const scale = setupBattle({ top: ['scale', null, null, null], enemyAtk: 5 });
  const goldBefore = state.meta.gold;
  await endTurnQuiet();
  assert.equal(state.meta.gold, goldBefore + 2, '+2 золота');
  assert.equal(scale.playerHp, 37, 'блок 2 поглотил 2 из 5 → 40 − 3');
});

test('Карточка трофея показывает название и цвет редкости', async () => {
  state.init();
  const st = state.gameState;
  st.enemy = { id: 'goblin', name: 'Гоблин-мародёр', icon: '👹', hp: 1, atk: 0, reward: 5, trait: null, traitDesc: '', armor: 0 };
  st.enemyHp = 1; st.enemyMaxHp = 1; st.enemyAtk = 0;
  st.grid = gridOf(['sword', null, null, null]);
  await endTurnQuiet();
  assert.equal(st.phase, 'draft');
  const html = document.getElementById('draftOffers').innerHTML;
  assert.ok(html.includes('draft-rarity'), 'карточка трофея содержит подпись редкости');
  assert.ok(html.includes('draft-card rarity-'), 'карточка трофея помечена классом редкости');
  const names = Object.values(RARITIES).map(r => r.name);
  assert.ok(names.some(name => html.includes(name)), 'видно название редкости');
});





