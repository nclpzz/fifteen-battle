// Автотесты генерации колоды Fifteen Battle.
// Запуск: node tests/deck.test.mjs   (или node --test tests/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { TILES_DEF, POOL, DECK_COMPOSITION } from '../src/data/items.js';
import { ENEMIES, ENEMY_DECK_ADAPTATION, makeEnemy } from '../src/data/enemies.js';
import { ENEMY_SCALING } from '../src/data/balance.js';
import {
  buildDeck, makeGrid, makeTile, drawOne, drawReplacementTile, injectCurse,
  deckRoleOf, tilesByRole, DECK_SIZE, MAX_COPIES, shuffle, isUpgradable,
} from '../src/game/board.js';

const N = 10000; // минимум генераций для статистики
const BASE_ROLES = ['attack', 'boost', 'sustain', 'defense', 'status', 'economy'];
const TILE_IDS = new Set(TILES_DEF.map(t => t.id));
const BASE_CONTEXT = { upgrades: {}, meta: { rareBought: {} } };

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

function roleCounts(slots) {
  const c = {};
  for (const s of slots) c[s.role] = (c[s.role] || 0) + 1;
  return c;
}
function idCounts(ids) {
  const c = {};
  for (const id of ids) c[id] = (c[id] || 0) + 1;
  return c;
}
function tileRoleCounts(ids) {
  const c = {};
  for (const id of ids) { const r = deckRoleOf(id); c[r] = (c[r] || 0) + 1; }
  return c;
}

// Инварианты любой колоды: 15 плиток, ≤2 копий одного id, без проклятий/undefined, состав слотов = DECK_COMPOSITION
function checkDeckInvariants(deck, label) {
  assert.equal(deck.ids.length, DECK_SIZE, `${label}: плиток должно быть ${DECK_SIZE}`);
  assert.equal(deck.slots.length, DECK_SIZE, `${label}: слотов должно быть ${DECK_SIZE}`);
  for (let i = 0; i < DECK_SIZE; i++) {
    const id = deck.ids[i];
    assert.ok(id && typeof id === 'string', `${label}: пустой id на позиции ${i}`);
    assert.ok(TILE_IDS.has(id), `${label}: неизвестный id ${id}`);
    assert.equal(deck.slots[i].id, id, `${label}: слот не совпадает с id`);
    assert.notEqual(id, 'curse', `${label}: проклятие в обычной колоде`);
    assert.ok(deckRoleOf(id), `${label}: у ${id} нет deckRole`);
  }
  const byId = idCounts(deck.ids);
  for (const [id, n] of Object.entries(byId)) {
    assert.ok(n <= MAX_COPIES, `${label}: ${id} встречается ${n} раз (> ${MAX_COPIES})`);
  }
  const roles = roleCounts(deck.slots);
  for (const role of Object.keys(DECK_COMPOSITION)) {
    assert.equal(roles[role] || 0, DECK_COMPOSITION[role],
      `${label}: слотов ${role} ${roles[role] || 0}, ожидалось ${DECK_COMPOSITION[role]}`);
  }
  const tr = tileRoleCounts(deck.ids);
  for (const role of BASE_ROLES) {
    assert.ok((tr[role] || 0) >= DECK_COMPOSITION[role], `${label}: плиток ${role} меньше ${DECK_COMPOSITION[role]}`);
    assert.ok((tr[role] || 0) <= DECK_COMPOSITION[role] + DECK_COMPOSITION.wildcard,
      `${label}: плиток ${role} больше нормы`);
  }
  const sumRoles = BASE_ROLES.reduce((s, r) => s + (tr[r] || 0), 0);
  assert.equal(sumRoles, DECK_SIZE, `${label}: сумма категорий плиток должна быть ${DECK_SIZE}`);
}

test('Данные: deckRole у всех плиток, состав = 15, type не подменён', () => {
  assert.equal(Object.values(DECK_COMPOSITION).reduce((a, b) => a + b, 0), DECK_SIZE);
  assert.equal(TILES_DEF.length, 34);
  for (const t of TILES_DEF) {
    assert.ok(Object.prototype.hasOwnProperty.call(t, 'deckRole'), `у ${t.id} нет deckRole`);
    if (t.id === 'curse') assert.equal(t.deckRole, null);
    else assert.ok(BASE_ROLES.includes(t.deckRole), `недопустимый deckRole у ${t.id}: ${t.deckRole}`);
  }
  assert.equal(tilesByRole('attack').length, 13);
  assert.equal(tilesByRole('boost').length, 6);
  assert.equal(tilesByRole('sustain').length, 4);
  assert.equal(tilesByRole('defense').length, 5);
  assert.equal(tilesByRole('status').length, 3);
  assert.equal(tilesByRole('economy').length, 2);
  for (const role of BASE_ROLES) {
    const ws = tilesByRole(role).map(t => POOL[t.id]);
    assert.ok(ws.length > 0 && ws.every(w => typeof w === 'number' && w > 0), `категория ${role} без весов POOL`);
  }
  // deckRole — только для генерации, боевой type сохранён
  const byId = id => TILES_DEF.find(t => t.id === id);
  assert.equal(byId('poison').type, 'poison');
  assert.equal(byId('poison').deckRole, 'status');
  assert.equal(byId('ice').type, 'debuff');
  assert.equal(byId('ice').deckRole, 'defense');
  assert.equal(byId('hammer').type, 'attack');
  assert.equal(byId('herb').type, 'cleanse');
  assert.equal(byId('herb').deckRole, 'sustain');
  assert.equal(byId('curse').type, 'curse');
});

test(`10 000 генераций колоды: 15 плиток, лимит копий, точный состав, без проклятий и undefined`, () => {
  const rng = mulberry32(12345);
  const idCount = {};
  const unique = new Set();
  for (let i = 0; i < N; i++) {
    const deck = buildDeck({ random: rng });
    checkDeckInvariants(deck, `итерация ${i}`);
    assert.equal(deck.adaptation, null);
    unique.add(deck.ids.slice().sort().join(','));
    for (const id of deck.ids) idCount[id] = (idCount[id] || 0) + 1;
  }
  assert.ok(unique.size > N * 0.25, `слишком мало уникальных колод: ${unique.size}`);
  assert.ok(!('curse' in idCount), 'проклятие попало в генерацию');
  for (const t of TILES_DEF) {
    if (t.deckRole === null) continue;
    if (t.rarity !== 'common') {
      // старт — только обычные: редкие (синие) добываются трофеями и лавкой
      assert.equal(idCount[t.id] || 0, 0, `плитка ${t.id} (${t.rarity}) не должна попадать в стартовую колоду`);
      continue;
    }
    assert.ok((idCount[t.id] || 0) > 0, `плитка ${t.id} ни разу не выпала за ${N} генераций`);
  }
  const rate = id => (idCount[id] || 0) / N;
  // status: два слота и две обычные плитки (яд/капкан) — состав смешанный
  const statusRate = rate('poison') + rate('snare');
  assert.ok(statusRate >= DECK_COMPOSITION.status - 1e-9 && statusRate <= DECK_COMPOSITION.status + 1,
    `статусных плиток на колоду: ${statusRate}`);
  assert.ok(rate('poison') > 0.5 && rate('snare') > 0.5, `яд ${rate('poison')}, капкан ${rate('snare')}`);
  assert.ok(rate('poison') < 2 && rate('snare') < 2, 'ни одна статусная плитка не забивает оба слота');
  // economy: единственный сундук — основа
  assert.ok(rate('chest') >= 0.7 && rate('chest') <= 2, `сундук: ${rate('chest')}`);
  // стартовая колода — ТОЛЬКО обычные плитки: редкие (синие), эпические и легендарные не стартуют
  assert.ok(rate('scale') === 0 && rate('totem') === 0 && rate('fire') === 0 && rate('bomb') === 0,
    'редкие (синие) плитки не стартуют — их добывают трофеями и лавкой');
  assert.ok(rate('meteor') === 0 && rate('berserk') === 0 && rate('plague') === 0, 'эпические плитки не стартуют');
  assert.ok(rate('crown') === 0 && rate('mirror') === 0 && rate('prism') === 0, 'легендарные плитки не стартуют');
  assert.ok(rate('web') < rate('shield'), 'сеть должна быть реже щита');
  const table = Object.fromEntries(Object.entries(idCount).map(([id, c]) => [id, +(c / N).toFixed(3)]));
  console.log('  уникальных колод:', unique.size, 'из', N);
  console.log('  частота появления плитки:', JSON.stringify(table));
});

test('Адаптация под врагов: состав колоды цел, контр-плитки выпадают чаще, наборы разные', () => {
  const rng = mulberry32(777);
  const M = 5000;
  const baseline = [];
  for (let i = 0; i < M; i++) baseline.push(buildDeck({ random: rng }));
  const unionRate = (decks, prefer) => decks.filter(d => prefer.some(id => d.ids.includes(id))).length / decks.length;
  for (const enemy of ENEMIES) {
    const rule = ENEMY_DECK_ADAPTATION[enemy.id];
    const decks = [];
    let adapted = 0;
    for (let i = 0; i < M; i++) {
      const deck = buildDeck({ enemy, random: rng });
      checkDeckInvariants(deck, `${enemy.id} #${i}`);
      if (deck.adaptation) {
        adapted++;
        assert.equal(deck.adaptation.role, rule.role, `${enemy.id}: заменена не та категория`);
        assert.ok(rule.prefer.includes(deck.adaptation.to), `${enemy.id}: заменено на не-контрплитку`);
        assert.equal(deckRoleOf(deck.adaptation.to), rule.role, `${enemy.id}: категория замены изменилась`);
        assert.notEqual(deck.adaptation.from, deck.adaptation.to, `${enemy.id}: замена на ту же плитку`);
      }
      decks.push(deck);
    }
    const unique = new Set(decks.map(d => d.ids.slice().sort().join(','))).size;
    assert.ok(unique > M * 0.3, `${enemy.id}: слишком мало уникальных колод (${unique})`);
    if (!rule) {
      assert.equal(adapted, 0, `${enemy.id}: адаптация не должна срабатывать`);
      continue;
    }
    const baseRate = unionRate(baseline, rule.prefer);
    const adaptRate = unionRate(decks, rule.prefer);
    assert.ok(adapted > 0, `${enemy.id}: адаптация ни разу не сработала`);
    assert.ok(adapted < M, `${enemy.id}: адаптация срабатывает всегда — наборы стали бы одинаковыми`);
    // фактическая частота <= chance: часть попыток пропускается (нет безопасной жертвы / контр-плитка уже 2 раза)
    assert.ok(adapted / M <= rule.chance + 0.02,
      `${enemy.id}: частота адаптации ${(adapted / M).toFixed(3)} выше шанса ${rule.chance}`);
    assert.ok(adapted / M > 0.1, `${enemy.id}: адаптация почти не срабатывает (${(adapted / M).toFixed(3)})`);
    const minGain = rule.prefer.length === 1 ? 0.08 : 0.05; // у обычных контр-плиток высокая база присутствия
    assert.ok(adaptRate > baseRate + minGain,
      `${enemy.id}: контр-плитки ${rule.prefer.join('/')} выпадают ${adaptRate.toFixed(3)} против ${baseRate.toFixed(3)} без адаптации`);
  }
});

test('Адаптация паука: herb не трогает Лечение/Зелье, заменяет Мясо (или лишнюю копию Мяса); без цели — пропуск', () => {
  const spider = ENEMIES.find(e => e.id === 'spider');
  const rngS = mulberry32(31337);
  const M = 20000;
  let adapted = 0, fromMeat = 0, skippedHealPotion = 0;
  const fromCount = {};
  for (let i = 0; i < M; i++) {
    const deck = buildDeck({ enemy: spider, random: rngS });
    checkDeckInvariants(deck, `spider #${i}`);
    const ids = deck.ids;
    const a = deck.adaptation;
    if (!a) {
      const sus = ids.filter(id => deckRoleOf(id) === 'sustain').sort().join(',');
      if (sus === 'heal,herb') skippedHealPotion++;
      continue;
    }
    adapted++;
    assert.equal(a.to, 'herb', 'паук адаптируется только в herb');
    assert.equal(a.role, 'sustain');
    assert.equal(a.from, 'meat', 'единственная безопасная жертва — Мясо (Лечение и Зелье не трогаем)');
    assert.notEqual(a.from, 'heal');
    assert.notEqual(a.from, 'potion');
    assert.notEqual(a.from, 'herb');
    fromCount[a.from] = (fromCount[a.from] || 0) + 1;
    fromMeat++;
    // herb действительно появился (или его стало больше)
    assert.ok(ids.includes('herb'));
    // состав категории и лимит копий сохранены
    assert.ok(ids.filter(id => deckRoleOf(id) === 'sustain').length >= 2);
  }
  assert.ok(adapted / M > 0.28 && adapted / M < 0.45, `частота адаптации паука: ${(adapted / M).toFixed(3)}`);
  assert.equal(fromMeat, adapted);
  assert.ok(skippedHealPotion > 50, `случаи «только Лечение+Зелье» без замены должны встречаться (${skippedHealPotion})`);
  console.log('  адаптация паука:', Object.entries(fromCount).map(([id, c]) => `${id}=${c}`).join(' '), `| skip(heal+potion)=${skippedHealPotion}`);
});

test('makeGrid: 16 клеток, одна пустая, уникальные объекты, модификаторы makeTile', () => {
  const rng = mulberry32(2024);
  const ctx = { ...BASE_CONTEXT, random: rng };
  for (let i = 0; i < 300; i++) {
    const grid = makeGrid(ctx);
    assert.equal(grid.length, 16);
    const tiles = grid.filter(t => t !== null);
    assert.equal(tiles.length, 15);
    assert.equal(grid.filter(t => t === null).length, 1);
    assert.equal(new Set(tiles).size, 15, 'ссылки на объекты плиток должны быть уникальны');
    const ids = tiles.map(t => t.id);
    assert.ok(!ids.includes('curse'));
    const counts = idCounts(ids);
    for (const [id, n] of Object.entries(counts)) assert.ok(n <= MAX_COPIES, `${id}: ${n} копий`);
    const tr = tileRoleCounts(ids);
    for (const role of BASE_ROLES) {
      assert.ok((tr[role] || 0) >= DECK_COMPOSITION[role], `makeGrid: ${role} меньше нормы`);
      assert.ok((tr[role] || 0) <= DECK_COMPOSITION[role] + 1, `makeGrid: ${role} больше нормы`);
    }
  }
  const t1 = makeTile('sword', { upgrades: { sword: 2 }, meta: { rareBought: { pact: true } } });
  assert.equal(t1.power, 4 + 2 + 2, 'заточка и пакт складываются');
  assert.equal(makeTile('heal', { upgrades: {}, meta: { rareBought: { alchemist: true } } }).power, 4 + 2);
  assert.equal(makeTile('herb', { upgrades: {}, meta: { rareBought: { alchemist: true } } }).power, 3 + 2);
  assert.equal(makeTile('poison', { upgrades: {}, meta: { rareBought: { pact: true } } }).power, 2, 'пакт не усиливает яд');
  const a = makeTile('sword', { upgrades: {}, meta: { rareBought: {} } });
  const b = makeTile('sword', { upgrades: {}, meta: { rareBought: {} } });
  assert.notEqual(a, b, 'плитки должны быть независимыми объектами');
  assert.equal(a.power, 4);
});

test('Замена плитки (drawReplacementTile/drawOne): та же категория, лимит копий, без проклятий', () => {
  const rng = mulberry32(4242);
  const ctx = { ...BASE_CONTEXT, random: rng };
  const REPLACE_N = 5000;
  for (let i = 0; i < REPLACE_N; i++) {
    const grid = makeGrid(ctx);
    const idxs = grid.map((t, i) => (t ? i : -1)).filter(i => i >= 0);
    const idx = idxs[Math.floor(rng() * idxs.length) % idxs.length];
    const old = grid[idx];
    const oldRole = deckRoleOf(old.id);
    const next = drawReplacementTile(grid, idx, BASE_CONTEXT, rng);
    assert.ok(next, 'замена не должна быть null');
    assert.ok(next.id && next.id !== 'curse', 'проклятие не должно выпадать при замене');
    assert.equal(deckRoleOf(next.id), oldRole, 'замена должна быть той же категории');
    assert.notEqual(next, old, 'должен вернуться новый объект');
    // пул стартовых обычных плиток мал (у роли 1–3 id), замена может вернуть ту же плитку,
    // когда копии остальных исчерпаны — инварианты: та же категория, новый объект, лимит копий.
    if (oldRole === 'boost') assert.notEqual(next.id, old.id, 'у буста 3 id — другая плитка доступна почти всегда');
    const counts = idCounts(grid.filter(t => t).map(t => t.id));
    counts[old.id] -= 1;
    counts[next.id] = (counts[next.id] || 0) + 1;
    for (const [id, n] of Object.entries(counts)) assert.ok(n <= MAX_COPIES, `после замены ${id}: ${n} копий`);
    // drawOne без сетки (старая сигнатура) тоже безопасен
    const solo = drawOne(old.id, BASE_CONTEXT, null, rng);
    assert.ok(solo && solo.id && solo.id !== 'curse');
    assert.equal(deckRoleOf(solo.id), oldRole);
    // drawOne с сеткой (старый API + grid): учитывает копии
    const grid2 = grid.slice();
    const viaGrid = drawOne(old.id, BASE_CONTEXT, grid2, rng);
    assert.ok(viaGrid && viaGrid.id !== 'curse');
    assert.equal(deckRoleOf(viaGrid.id), oldRole);
  }
  // лечащие плитки не исчезают: sustain заменяется только на sustain
  const grid = makeGrid(ctx);
  const sustainIdx = grid.findIndex(t => t && deckRoleOf(t.id) === 'sustain');
  assert.ok(sustainIdx >= 0);
  const sustainCountBefore = grid.filter(t => t && deckRoleOf(t.id) === 'sustain').length;
  const replaced = drawReplacementTile(grid, sustainIdx, BASE_CONTEXT, mulberry32(9));
  assert.equal(deckRoleOf(replaced.id), 'sustain');
  const sustainCountAfter = grid.filter((t, i) => (i === sustainIdx ? replaced : t))
    .filter(t => t && deckRoleOf(t.id) === 'sustain').length;
  assert.equal(sustainCountAfter, sustainCountBefore, 'количество лечащих плиток должно сохраняться');
});

test('injectCurse: не больше одного проклятия, верхний ряд и лечащие плитки не трогает', () => {
  const rng = mulberry32(999);
  const ctx = { ...BASE_CONTEXT, random: rng };
  for (let i = 0; i < 500; i++) {
    const grid = makeGrid(ctx);
    const info = injectCurse(grid, rng, { rows: [1, 2, 3] });
    assert.ok(info, 'проклятие должно вставиться в чистую сетку');
    assert.ok(info.index >= 4, 'верхний ряд трогать нельзя');
    assert.ok(deckRoleOf(info.oldId) !== 'sustain', 'лечащие плитки не заменяются, пока есть другие');
    assert.equal(grid[info.index].id, 'curse');
    assert.equal(grid.filter(t => t && t.id === 'curse').length, 1);
    const nonNull = grid.filter(t => t);
    assert.equal(nonNull.length, 15);
    assert.equal(new Set(nonNull).size, 15, 'объекты плиток уникальны');
    assert.equal(injectCurse(grid, rng, { rows: [1, 2, 3] }), null, 'второе проклятие запрещено');
    assert.equal(grid.filter(t => t && t.id === 'curse').length, 1);
  }
  // если в нижних рядах есть другие плитки — проклятие берёт не лечащую
  const grid = new Array(16).fill(null);
  for (let i = 0; i < 4; i++) grid[i] = makeTile('sword', BASE_CONTEXT);
  grid[4] = makeTile('heal', BASE_CONTEXT);
  grid[5] = makeTile('herb', BASE_CONTEXT);
  for (let i = 6; i < 16; i++) grid[i] = makeTile('dagger', BASE_CONTEXT);
  const info = injectCurse(grid, mulberry32(1), { rows: [1, 2, 3] });
  assert.ok(info);
  assert.notEqual(info.index, 4, 'лечащая плитка не заменяется');
  assert.notEqual(info.index, 5, 'лечащая плитка не заменяется');
});

test('makeEnemy: масштабирование по прогрессу забега; правила адаптации ссылаются на реальные плитки', () => {
  const e0 = makeEnemy(0);
  assert.equal(e0.id, 'goblin');
  assert.equal(e0.hp, ENEMIES[0].hp); assert.equal(e0.atk, ENEMIES[0].atk); assert.equal(e0.reward, ENEMIES[0].reward);
  const e1 = makeEnemy(1);
  assert.equal(e1.id, 'zombie');
  assert.equal(e1.hp, ENEMIES[1].hp + ENEMY_SCALING.hpPerWin);
  assert.equal(e1.atk, ENEMIES[1].atk + Math.floor(1 / ENEMY_SCALING.atkWinsStep) * ENEMY_SCALING.atkPerWins);
  assert.equal(e1.reward, ENEMIES[1].reward + ENEMY_SCALING.rewardPerWin);
  const e3 = makeEnemy(3);
  assert.equal(e3.id, 'vamp');
  assert.equal(e3.hp, ENEMIES[3].hp + ENEMY_SCALING.hpPerWin * 3);
  assert.equal(e3.atk, ENEMIES[3].atk + Math.floor(3 / ENEMY_SCALING.atkWinsStep) * ENEMY_SCALING.atkPerWins);
  assert.equal(e3.reward, ENEMIES[3].reward + ENEMY_SCALING.rewardPerWin * 3);
  // За пределами списка враг выбирается случайно; масштабирование — от прогресса забега
  const beyond = ENEMIES.length + 2;
  const eBig = makeEnemy(beyond, () => 0.01);
  assert.equal(eBig.id, ENEMIES[0].id);
  assert.equal(eBig.hp, ENEMIES[0].hp + ENEMY_SCALING.hpPerWin * beyond);
  assert.equal(eBig.atk, ENEMIES[0].atk + Math.floor(beyond / ENEMY_SCALING.atkWinsStep) * ENEMY_SCALING.atkPerWins);
  assert.equal(eBig.reward, ENEMIES[0].reward + ENEMY_SCALING.rewardPerWin * beyond);
  for (const [enemyId, rule] of Object.entries(ENEMY_DECK_ADAPTATION)) {
    assert.ok(ENEMIES.some(e => e.id === enemyId), `правило для неизвестного врага ${enemyId}`);
    assert.ok(BASE_ROLES.includes(rule.role), `${enemyId}: недопустимая категория ${rule.role}`);
    for (const id of rule.prefer) {
      const def = TILES_DEF.find(t => t.id === id);
      assert.ok(def, `${enemyId}: неизвестная плитка ${id}`);
      assert.equal(def.deckRole, rule.role, `${enemyId}: ${id} не из категории ${rule.role}`);
    }
    assert.ok(rule.chance > 0 && rule.chance < 1, `${enemyId}: шанс адаптации должен быть в (0,1)`);
  }
});

test('shuffle сохраняет элементы', () => {
  const arr = Array.from({ length: 16 }, (_, i) => i);
  shuffle(arr);
  assert.deepEqual(arr.slice().sort((a, b) => a - b), Array.from({ length: 16 }, (_, i) => i));
});

test('Честная заточка: ↑+-плитки растят бонус, Хаос сдвигает диапазон, Сеть не точится', () => {
  const up = (id, n) => makeTile(id, { upgrades: { [id]: n }, meta: { rareBought: {} } });
  // ↑+-плитки: +1 уходит в бонус цепочки, а не в мёртвую силу
  const totem = up('totem', 1);
  assert.equal(totem.boost, 5, 'Тотем +4 → +5 при заточке +1');
  assert.equal(totem.power, 0, 'сила ↑+-плитки не растёт');
  const crown = up('crown', 2);
  assert.equal(crown.boost, 7, 'Корона +5 → +7 при заточке +2');
  const star = up('star', 1);
  assert.equal(star.boost, 3, 'Звезда +2 → +3');
  // обычные плитки: растёт сила
  const sword = up('sword', 2);
  assert.equal(sword.power, 6, 'Меч 4 + 2 = 6');
  assert.equal(sword.boost, 0);
  // Хаос: +1 сдвигает диапазон броска 1–7 → 2–8 (power используется как смещение)
  const chaos = up('chaos', 1);
  assert.equal(chaos.power, 1, 'Хаос +1: диапазон 2–8');
  const chaos2 = up('chaos', 3);
  assert.equal(chaos2.power, 3, 'Хаос +3: диапазон 4–10');
  // Что можно точить
  assert.equal(isUpgradable('sword'), true);
  assert.equal(isUpgradable('totem'), true);
  assert.equal(isUpgradable('chaos'), true);
  assert.equal(isUpgradable('mirror'), true);
  assert.equal(isUpgradable('web'), false, '«Сеть» от заточки ничего не получает');
  assert.equal(isUpgradable('curse'), false, 'проклятие не точится');
});
