// Этап 1: данные разнесены по назначению (tiles / shop-items / upgrades / balance / skills),
// items.js остаётся совместимым фасадом, граф импортов без циклов.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as facade from '../src/data/items.js';
import * as tiles from '../src/data/tiles.js';
import * as shop from '../src/data/shop-items.js';
import * as shopConfig from '../src/data/shop-config.js';
import * as shopLogic from '../src/game/shop.js';
import * as balance from '../src/data/balance.js';
import * as upgrades from '../src/data/upgrades.js';
import * as skills from '../src/data/skills.js';
import { isUpgradable, makeTile } from '../src/game/board.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const srcDir = path.join(root, 'src');
const dataDir = path.join(srcDir, 'data');

function makeBuyContext() {
  const meta = { upgrades: {}, itemLv: {}, gold: 100, rareBought: {} };
  const state = { playerMaxHp: 40, playerHp: 30, maxMoves: 20, movesLeft: 20, block: 0, swapsLeft: 0 };
  const logs = [];
  const ctx = {
    state, meta, upgrades: {}, rnd: () => 0,
    saveMeta() {}, addLog: msg => logs.push(msg), floater() {},
  };
  return { ctx, meta, state, logs, good: id => shop.SHOP_GOODS.find(g => g.id === id) };
}

test('items.js — совместимый фасад: те же объекты, что в новых модулях', () => {
  assert.equal(facade.TILES_DEF, tiles.TILES_DEF);
  assert.equal(facade.DECK_COMPOSITION, tiles.DECK_COMPOSITION);
  assert.equal(facade.POOL, tiles.POOL);
  assert.equal(facade.SHOP_GOODS, shop.SHOP_GOODS);
  assert.equal(facade.levelBonus, balance.levelBonus);
  assert.equal(facade.depthMarkup, balance.depthMarkup);
  assert.equal(facade.shopPrice, balance.shopPrice);

  assert.equal(tiles.TILES_DEF.length, 34);
  // 20 товаров: 8 уровневых улучшений, 3 расходника, 9 реликвий. Старая «Перчатка вора»
  // убрана из прилавка — механика обмена плиток перенесена в навык «Обмен» (skills.js).
  assert.equal(shop.SHOP_GOODS.length, 20);
  assert.ok(!shop.SHOP_GOODS.some(g => g.id === 'gauntlet'), 'gauntlet не дублируется товаром');
  assert.equal(shop.SHOP_GOODS.filter(g => g.group === 'upgrade').length, 8);
  assert.equal(shop.SHOP_GOODS.filter(g => g.rare).length, 9);
  const ids = tiles.TILES_DEF.map(t => t.id);
  assert.equal(new Set(ids).size, ids.length, 'id плиток уникальны');
  assert.equal(Object.values(tiles.DECK_COMPOSITION).reduce((a, b) => a + b, 0), 15);
  // Редкость: поле rarity у всех плиток, уровни из RARITY_ORDER, легендарных немного.
  for (const t of tiles.TILES_DEF) {
    assert.ok(tiles.RARITY_ORDER.includes(t.rarity), `${t.id}: недопустимая редкость ${t.rarity}`);
    assert.ok(Object.prototype.hasOwnProperty.call(tiles.RARITIES, t.rarity), `${t.id}: редкость без описания`);
    assert.ok(tiles.RARITIES[t.rarity].name, `${t.id}: у редкости нет названия`);
  }
  for (const rarity of tiles.RARITY_ORDER) {
    assert.ok(tiles.tilesByRarity(rarity).length > 0, `уровень ${rarity} пуст`);
  }
  assert.ok(tiles.tilesByRarity('legendary').length <= 4, 'легендарных плиток должно быть немного');
  assert.ok(tiles.tilesByRarity('legendary').length < tiles.tilesByRarity('common').length);
  assert.equal(tiles.rarityOf('sword'), 'common');
  assert.equal(tiles.rarityOf('crown'), 'legendary');
  assert.equal(tiles.rarityOf('nope'), null);
});

test('shop-items.js: цены, группы, пределы уровней и уникальность', () => {
  const byId = Object.fromEntries(shop.SHOP_GOODS.map(g => [g.id, g]));
  const costs = {
    sharpen: [9, 15, 22, 30], temper: [7, 16, 27, 40], venom: [9, 15, 22, 30],
    sandglass: [19, 30, 43], heart: [22, 36, 54], luck: [15, 24, 35],
    crit: [12, 22, 32, 47], armor: [11, 20, 31],
  };
  for (const [id, arr] of Object.entries(costs)) assert.deepEqual(byId[id].costs, arr, id);
  // Обмен плиток — теперь навык «Обмен» с ценами бывшей «Перчатки вора» (уровни 1–3).
  assert.deepEqual(skills.skillById('swap').costs, [12, 22, 34]);
  const singles = {
    elixir: 11, fullheal: 12, scout: 13,
    pact: 24, charm: 21, greed: 18, phoenix: 29, alchemist: 24,
    talisman: 26, compass: 26, seal: 21, contract: 6,
  };
  for (const [id, cost] of Object.entries(singles)) assert.equal(byId[id].cost, cost, id);
  // Редкие = реликвии: уникальные покупки забега с компромиссом (золотая рамка).
  for (const id of ['pact', 'charm', 'greed', 'phoenix', 'alchemist', 'talisman', 'compass', 'seal', 'contract']) {
    assert.equal(byId[id].rare, true, id);
    assert.equal(byId[id].unique, true, `${id}: уникальная покупка`);
    assert.equal(byId[id].group, 'relic', `${id}: группа «реликвия»`);
  }
  for (const id of ['pact', 'charm', 'greed', 'phoenix', 'alchemist', 'talisman', 'compass', 'seal', 'contract']) {
    assert.match(byId[id].desc, /Минус:/, `${id}: у реликвии описан компромисс`);
  }
  // Группы: все товары разнесены по известным группам с описанием и сроком действия.
  const groupIds = shopConfig.SHOP_GROUPS.map(g => g.id);
  assert.deepEqual(groupIds, ['upgrade', 'consumable', 'relic', 'skill']);
  for (const good of shop.SHOP_GOODS) {
    assert.ok(groupIds.includes(good.group), `${good.id}: группа ${good.group}`);
    assert.ok(good.name, `${good.id}: имя`);
    assert.ok(good.group === 'upgrade' ? typeof good.lvText === 'function' : typeof good.desc === 'string',
      `${good.id}: описание эффекта`);
    assert.equal(typeof good.apply, 'function', `${good.id}: эффект`);
    assert.ok(shopConfig.groupInfo(good.group).duration, `${good.id}: срок действия группы`);
  }
  // Уровневые улучшения имеют явный предел maxLv = длине списка цен (после максимума не предлагаются).
  for (const good of shop.SHOP_GOODS.filter(g => g.group === 'upgrade')) {
    assert.equal(good.maxLv, good.costs.length, `${good.id}: предел уровня`);
    assert.ok(good.maxLv >= 3 && good.maxLv <= 4, `${good.id}: разумный предел уровней`);
  }
  const ids = shop.SHOP_GOODS.map(g => g.id);
  assert.equal(new Set(ids).size, ids.length, 'id товаров уникальны');
  // Каталог прилавка добавляет активные навыки из отдельного каталога skills.js.
  const catalog = shopLogic.shopCatalog();
  assert.equal(catalog.length, shop.SHOP_GOODS.length + skills.SKILLS.length);
  const catalogIds = catalog.map(g => g.id);
  assert.equal(new Set(catalogIds).size, catalogIds.length, 'id каталога уникальны');
  for (const good of shopLogic.skillGoods()) {
    assert.equal(good.group, 'skill', good.id);
    assert.equal(good.unique, true, `${good.id}: навык покупается один раз за забег`);
    assert.ok(skills.skillById(good.id), `${good.id}: товар ссылается на каталог навыков`);
  }
});

test('shop-config.js: конфиг прилавка и цены с наценкой глубины', () => {
  assert.equal(shopConfig.SHOP_CONFIG.offerCount, 3);
  assert.equal(shopConfig.SHOP_CONFIG.maxInventory, 30);
  assert.ok(shopConfig.SHOP_CONFIG.cheapOfferCost > 0, 'гарантия дешёвого товара');
  assert.equal(shopLogic.goodCost(shopLogic.shopCatalog().find(g => g.id === 'temper'), 1, 1), 7);
  assert.equal(shopLogic.goodCost(shopLogic.shopCatalog().find(g => g.id === 'temper'), 2, 2), 29); // 16 × 1.8 = 28.8 → 29
  assert.equal(shopLogic.goodMaxLv(shopLogic.shopCatalog().find(g => g.id === 'heart')), 3);
  assert.equal(shopLogic.inventoryDuration(shopLogic.shopCatalog().find(g => g.id === 'elixir')), 'сразу');
  assert.match(shopLogic.inventoryDuration(shopLogic.shopCatalog().find(g => g.id === 'surge')), /раз за бой/);
});

test('shop-items.js: эффекты применяют данные из balance/upgrades', () => {
  // Заточка: rnd() = 0 → первая цель из SHARPEN_TARGET_IDS (sword)
  {
    const { ctx, meta, logs, good } = makeBuyContext();
    const result = good('sharpen').apply(ctx);
    assert.equal(ctx.upgrades.sword, 1);
    assert.equal(meta.upgrades.sword, 1);
    assert.match(result, /Меч/);
    assert.equal(logs.length, 1);
  }
  // Укрепление ур.2: +3 к силе щитов
  {
    const { ctx, meta, good } = makeBuyContext();
    const temper = good('temper');
    assert.match(temper.lvText(2), /\+3/);
    assert.match(temper.apply(ctx, 2), /\+3/);
    assert.equal(ctx.upgrades.shield, 3);
    assert.equal(meta.upgrades.shield, 3);
  }
  // Меткость ур.2: +10% (база 15% → 25%)
  {
    const { ctx, logs, good } = makeBuyContext();
    const crit = good('crit');
    assert.match(crit.lvText(2), /\+10%/);
    assert.match(crit.apply(ctx, 2), /\+10%/);
    assert.ok(logs.some(line => line.includes('25%')));
  }
  // Сердце гиганта: +10 макс. HP и лечение
  {
    const { ctx, state, good } = makeBuyContext();
    good('heart').apply(ctx);
    assert.equal(state.playerMaxHp, 50);
    assert.equal(state.playerHp, 40);
  }
  // Корона жадности: −1 сдвиг, но не ниже 10
  {
    const { ctx, meta, state, good } = makeBuyContext();
    state.maxMoves = 10;
    state.movesLeft = 10;
    good('greed').apply(ctx);
    assert.equal(meta.rareBought.greed, true);
    assert.equal(state.maxMoves, 10);
    assert.equal(state.movesLeft, 10);
  }
});

test('board.js: заточка и редкие предметы используют общие данные', () => {
  const baseMeta = { rareBought: {} };
  assert.equal(makeTile('totem', { upgrades: { totem: 1 }, meta: baseMeta }).boost, 5);
  assert.equal(makeTile('chaos', { upgrades: { chaos: 1 }, meta: baseMeta }).power, 1);
  assert.equal(makeTile('sword', { upgrades: {}, meta: { rareBought: { pact: true } } }).power, 6); // меч 4 + пакт 2
  assert.equal(makeTile('heal', { upgrades: {}, meta: { rareBought: { alchemist: true } } }).power, 6);
  assert.equal(makeTile('herb', { upgrades: {}, meta: { rareBought: { alchemist: true } } }).power, 5);
  assert.equal(makeTile('shield', { upgrades: {}, meta: { rareBought: { alchemist: true } } }).power, 3);
  // Компромиссы реликвий: «Алхимик» ослабляет бой, «Талисман» — лечение.
  assert.equal(makeTile('sword', { upgrades: {}, meta: { rareBought: { alchemist: true } } }).power, 3);
  assert.equal(makeTile('sword', { upgrades: {}, meta: { rareBought: { pact: true, alchemist: true } } }).power, 5);
  assert.equal(makeTile('heal', { upgrades: {}, meta: { rareBought: { talisman: true } } }).power, 3);
  assert.equal(makeTile('sword', { upgrades: {}, meta: { rareBought: { talisman: true } } }).power, 4);
  assert.equal(makeTile('chaos', { upgrades: {}, meta: { rareBought: { alchemist: true } } }).power, 0, 'сила не уходит в минус');
});

test('balance.js: формулы, цены и коэффициенты', () => {
  assert.equal(balance.levelBonus(0), 0);
  assert.equal(balance.levelBonus(1), 1);
  assert.equal(balance.levelBonus(2), 3);
  assert.equal(balance.levelBonus(3), 5);
  assert.equal(balance.levelBonus(4), 7);

  assert.equal(balance.depthMarkup(1), 1);
  assert.equal(balance.depthMarkup(2), 1.8);
  assert.equal(balance.depthMarkup(3), 2.6);
  assert.equal(balance.shopPrice(10, 1), 10);
  assert.equal(balance.shopPrice(10, 2), 18);
  assert.equal(balance.shopPrice(12, 2), 22); // 21.6 → 22
  assert.equal(balance.shopPrice(0, 1), 1, 'минимум 1 золото');

  assert.equal(balance.smithPrice(0, 1), 12);
  assert.equal(balance.smithPrice(1, 1), 16);
  assert.equal(balance.smithPrice(0, 2), 22); // 12 × 1.8 = 21.6 → 22
  assert.equal(balance.rerollPrice(0, 1), 4);
  assert.equal(balance.rerollPrice(2, 1), 10);

  assert.ok(Math.abs(balance.critChance(0) - 0.15) < 1e-12);
  assert.ok(Math.abs(balance.critChance(2) - 0.25) < 1e-12);
  assert.equal(balance.critChancePercent(4), 35);

  assert.equal(balance.playerMaxBaseHp(0), 40);
  assert.equal(balance.playerMaxBaseHp(2), 60);
  assert.equal(balance.BASE_MAX_MOVES, 20);

  assert.equal(balance.enemyRewardWithProgress(10, 3), 16);
  assert.equal(balance.hpRewardBonus(34), 3);
  assert.equal(balance.campfireHeal(40), 18);
  assert.equal(balance.campfireHeal(41), 19);
  assert.equal(balance.treasureGold(1, 0), 20);
  assert.equal(balance.treasureGold(2, 3), 32);
});

test('upgrades.js: параметры согласованы с плитками', () => {
  assert.deepEqual(upgrades.TEMPER_BONUS, [1, 3, 5, 8]);
  const byId = new Map(tiles.TILES_DEF.map(t => [t.id, t]));
  for (const id of upgrades.SHARPEN_TARGET_IDS) {
    const def = byId.get(id);
    assert.ok(def, `плитка ${id} существует`);
    assert.ok(tiles.POOL[id] > 0, `у ${id} есть вес`);
    assert.ok(def.type === 'attack' || def.type === 'vampire', `${id} — боевая плитка`);
  }
  const combatIds = tiles.TILES_DEF
    .filter(t => t.type === 'attack' || t.type === 'vampire')
    .map(t => t.id)
    .sort();
  assert.deepEqual(upgrades.SHARPEN_TARGET_IDS.slice().sort(), combatIds, 'заточка покрывает все боевые плитки');
  for (const def of tiles.TILES_DEF) {
    assert.equal(isUpgradable(def.id), !upgrades.NON_UPGRADABLE_TYPES.includes(def.type), def.id);
  }
  assert.deepEqual(upgrades.NON_UPGRADABLE_TYPES.slice().sort(), ['amplify', 'curse', 'stun']);
  assert.deepEqual(upgrades.HEALING_TYPES, ['heal', 'cleanse']);
});

test('skills.js: каталог активных навыков с валидной структурой', () => {
  assert.ok(Array.isArray(skills.SKILLS));
  assert.equal(skills.SKILL_SLOTS, 4, '4 слота навыков на экране');
  assert.ok(skills.SKILLS.length >= 4, 'в каталоге минимум 4 разных навыка');
  assert.equal(skills.skillById('nope'), null);
  const ids = skills.SKILLS.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length, 'id навыков уникальны');
  // Идеи этапа закрыты: обмен, перемешивание, прицел, аварийный щит (+ прежние рывок/перевязка/стойка).
  for (const id of ['swap', 'shuffle', 'aim', 'barrier', 'surge', 'mend', 'ward']) {
    assert.ok(skills.skillById(id), `в каталоге есть ${id}`);
  }
  for (const skill of skills.SKILLS) {
    assert.ok(skill.name, `${skill.id}: имя`);
    assert.ok(skill.cost > 0, `${skill.id}: цена`);
    assert.ok(Array.isArray(skill.costs) && skill.costs.length >= 1, `${skill.id}: цены уровней`);
    assert.equal(skill.cost, skill.costs[0], `${skill.id}: cost = цена 1 уровня`);
    assert.ok(skill.costs.every(c => c > 0), `${skill.id}: цены уровней положительны`);
    assert.ok(skill.uses >= 1, `${skill.id}: использований за бой`);
    assert.ok(skill.cooldown >= 0, `${skill.id}: перезарядка в ходах`);
    assert.ok([null, 'pair', 'topBattle'].includes(skill.target), `${skill.id}: вид цели`);
    assert.ok(skill.desc, `${skill.id}: описание`);
    assert.equal(typeof skill.lvText, 'function', `${skill.id}: описание уровня`);
    assert.equal(typeof skill.apply, 'function', `${skill.id}: эффект`);
    for (let lv = 1; lv <= skill.costs.length; lv++) {
      assert.ok(skills.skillUsesAtLevel(skill, lv) >= 1, `${skill.id}: заряды на уровне ${lv}`);
      assert.ok(skill.lvText(lv).length > 0, `${skill.id}: текст уровня ${lv}`);
    }
  }
  // Навыки с целью: обмен — две плитки, прицел — боевая плитка верхнего ряда.
  assert.equal(skills.skillById('swap').target, 'pair');
  assert.equal(skills.skillById('aim').target, 'topBattle');
  assert.ok(skills.skillById('swap').perTurn >= 1, 'у обмена есть лимит в ходу');
  assert.ok(skills.skillById('shuffle').cooldown >= 1, 'перемешивание — перезарядка в ходах');
});

// ===== Граф импортов: без циклов, данные не тянут игру/UI =====
function listJs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJs(p));
    else if (entry.name.endsWith('.js')) out.push(p);
  }
  return out;
}

test('граф импортов src: нет циклов, data импортирует только data', () => {
  const files = listJs(srcDir);
  const graph = new Map();
  const re = /from\s+['"]([^'"]+)['"]/g;
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const deps = [];
    let m;
    while ((m = re.exec(src))) {
      if (!m[1].startsWith('.')) continue;
      deps.push(path.resolve(path.dirname(file), m[1]));
    }
    graph.set(file, deps);
  }

  const state = new Map(); // 0 — в процессе, 1 — готово
  const stack = [];
  const visit = file => {
    if (state.get(file) === 1) return;
    if (state.get(file) === 0) {
      const cycle = stack.slice(stack.indexOf(file)).concat(file).map(f => path.relative(root, f));
      assert.fail('Циклический импорт: ' + cycle.join(' → '));
    }
    state.set(file, 0);
    stack.push(file);
    for (const dep of graph.get(file) || []) visit(dep);
    stack.pop();
    state.set(file, 1);
  };
  for (const file of files) visit(file);

  for (const [file, deps] of graph) {
    if (!file.startsWith(dataDir + path.sep)) continue;
    for (const dep of deps) {
      assert.ok(dep.startsWith(dataDir + path.sep),
        `${path.relative(root, file)} не должен импортировать ${path.relative(root, dep)}`);
    }
  }
});

test('src использует новые модули данных, а не фасад items.js', () => {
  const files = listJs(srcDir);
  const itemsFile = path.join(dataDir, 'items.js');
  for (const file of files) {
    if (file === itemsFile) continue;
    const src = fs.readFileSync(file, 'utf8');
    assert.ok(!/from\s+['"][^'"]*\/items\.js['"]/.test(src),
      `${path.relative(root, file)}: импортируй данные из tiles/shop-items/balance/upgrades`);
  }
});
