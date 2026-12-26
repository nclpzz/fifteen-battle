// Оценка экономики лавки (этап 5): каталог по группам, реальный доход по маршрутам карты,
// доступность товаров на прилавке и что бот реально покупает.
// Запуск: node tests/economy.mjs   (ничего в игре не меняет; при провале проверок код возврата 1)
// Считает по настоящим данным: map.js (узлы/маршруты), enemies.js (награды), shop.js (прилавок/цены).
import assert from 'node:assert/strict';
import { generateMap, mulberry32, nodeAt } from '../src/game/map.js';
import { makeEnemy } from '../src/data/enemies.js';
import { SHOP_CONFIG, SHOP_GROUPS } from '../src/data/shop-config.js';
import {
  shopCatalog, rollShopOffers, goodCost, goodBaseCost, goodGroup,
} from '../src/game/shop.js';
import {
  treasureGold, hpRewardBonus, ROBBER_LOOT_BONUS, depthMarkup, rerollPrice,
} from '../src/data/balance.js';

const f1 = x => (Math.round(x * 10) / 10).toFixed(1);
const pct = x => (100 * x).toFixed(1) + '%';
const avg = list => (list.length ? list.reduce((s, x) => s + x, 0) / list.length : 0);

console.log('=== 1. Каталог прилавка по группам (цены акта 1 = базовые, без наценки глубины) ===');
const catalog = shopCatalog();
for (const group of SHOP_GROUPS) {
  const goods = catalog.filter(g => goodGroup(g) === group.id);
  console.log(`\n${group.icon} ${group.name} (${goods.length}, срок: ${group.duration}):`);
  for (const good of goods) {
    const price = Array.isArray(good.costs)
      ? good.costs.map((c, i) => `${i + 1}:${c}`).join(' ')
      : String(good.cost);
    console.log(`  ${good.name.padEnd(26)} ${price.padEnd(26)}${good.rare ? ' редкий (компромисс)' : ''}`);
  }
}

console.log('\n=== 2. Доход по маршрутам: полный забег актов 1–3 (400 сидов, случайный маршрут) ===');
console.log('акт  доход/акт  потрачено  остаток  золото_к_лавке(сред/мин)  наценка');

// Маршруты старт → босс по рёбрам карты.
function routes(map) {
  const out = [];
  const walk = (id, trail) => {
    const n = nodeAt(map, id);
    if (!n) return;
    const next = trail.concat(n);
    if (id === map.bossId) { out.push(next); return; }
    for (const to of n.links) walk(to, next);
  };
  walk(map.startId, []);
  return out;
}

// Награда за узел боя: как в victory() — база + прогресс + HP-бонус (+ добыча грабителя).
function battleReward(node, wins) {
  const enemy = makeEnemy(wins, () => 0.5, node);
  let reward = enemy.reward + hpRewardBonus(20);
  if (enemy.trait === 'robber') reward += ROBBER_LOOT_BONUS;
  return reward;
}

// Бот-покупатель: берёт самое ценное из доступного (сначала самые дорогие товары по карману),
// а при избытке золота обновляет прилавок (реролл тоже стоит денег).
const MAX_BUYS_PER_VISIT = 6;
const SEEDS = 400;

const visits = [];
const actStats = {};
for (const act of [1, 2, 3]) {
  actStats[act] = { income: 0, spent: 0, unspent: 0, leftover: 0, visits: [] };
}

for (let seed = 1; seed <= SEEDS; seed++) {
  // Золото, победы и покупки переносятся между актами — как в настоящем забеге.
  const meta = { itemLv: {}, rareBought: {}, skills: {}, freeRerolls: 0 };
  let gold = 0, wins = 0, shopRerolls = 0;
  for (const act of [1, 2, 3]) {
    const map = generateMap({ act, random: mulberry32(seed * 7919 + act) });
    const list = routes(map);
    // Игрок идёт по карте осознанно: из маршрутов выбирает тот, где больше лавок (лавка — главный
    // способ потратить золото), при равенстве — по жребию сида.
    const score = r => r.filter(n => n.type === 'shop').length * 10 + r.filter(n => n.type === 'treasure').length;
    const best = Math.max(...list.map(score));
    const candidates = list.filter(r => score(r) === best);
    const route = candidates[Math.floor(mulberry32(seed + act * 101)() * candidates.length) % candidates.length];
    let earned = 0, actSpent = 0;
    for (const node of route) {
      if (node.type === 'shop') {
        const goldBefore = gold;
        let bought = 0, affordable = 0, round = 0;
        const groups = [];
        let offers = rollShopOffers({ meta, random: mulberry32(seed * 31 + gold + visits.length) });
        affordable = offers.filter(o => goodCost(o, o.lv, act) <= gold).length;
        // Покупает, что по карману (сначала самое ценное), затем при избытке золота обновляет прилавок.
        for (;;) {
          while (offers.length && bought < MAX_BUYS_PER_VISIT) {
            const pick = offers
              .map((o, i) => ({ o, i, cost: goodCost(o, o.lv, act) }))
              .filter(x => x.cost <= gold)
              .sort((a, b) => b.cost - a.cost)[0];
            if (!pick) break;
            gold -= pick.cost;
            actSpent += pick.cost;
            bought += 1;
            groups.push(goodGroup(pick.o));
            // Навык — уровневая покупка (meta.skills[id] = уровень), обычные улучшения — meta.itemLv.
            if (pick.o.group === 'skill') meta.skills[pick.o.id] = pick.o.lv;
            else if (Array.isArray(pick.o.costs)) meta.itemLv[pick.o.id] = pick.o.lv;
            else if (pick.o.unique) meta.rareBought[pick.o.id] = true;
            offers = offers.filter((_, i) => i !== pick.i);
          }
          const rerollCost = rerollPrice(shopRerolls, act);
          if (round >= 3 || gold < rerollCost + 12) break;
          gold -= rerollCost;
          actSpent += rerollCost;
          shopRerolls += 1;
          round += 1;
          offers = rollShopOffers({ meta, random: mulberry32(seed * 71 + gold + visits.length + round) });
        }
        const v = { act, goldBefore, affordable, bought, spent: goldBefore - gold, groups };
        visits.push(v);
        actStats[act].visits.push(v);
      } else if (node.type === 'treasure') {
        const g = treasureGold(act, wins);
        gold += g; earned += g;
      } else if (node.type === 'campfire') {
        // костёр золота не даёт
      } else {
        const r = battleReward(node, wins);
        gold += r; earned += r;
        wins += 1;
      }
    }
    actStats[act].income += earned;
    actStats[act].spent += actSpent;
    actStats[act].unspent += earned - actSpent;
    actStats[act].leftover += gold;
  }
}

for (const act of [1, 2, 3]) {
  const s = actStats[act];
  s.income /= SEEDS; s.spent /= SEEDS; s.unspent /= SEEDS; s.leftover /= SEEDS;
  s.avgGoldAtShop = avg(s.visits.map(v => v.goldBefore));
  s.minGoldAtShop = Math.min(...s.visits.map(v => v.goldBefore));
  console.log(`${act}      ${f1(s.income).padStart(6)}      ${f1(s.spent).padStart(6)}   ${f1(s.unspent).padStart(6)}` +
    `         ${f1(s.avgGoldAtShop).padStart(6)} / ${String(s.minGoldAtShop).padStart(3)}           ×${depthMarkup(act).toFixed(1)}`);
}
console.log('(золото к лавке — до покупок в этом визите; минимум — первый магазин акта 1 сразу после стартового боя)');

console.log('\n=== 3. Прилавок по визитам ===');
console.log('акт  лавок  золото_до(сред)  доступно(из 3)  %лавок_с_покупкой  куплено/лавку  %лавок_где_доступно_всё');
for (const act of [1, 2, 3]) {
  const vs = actStats[act].visits;
  const withBuy = vs.filter(v => v.bought > 0).length;
  console.log(`${act}    ${String(vs.length).padStart(4)}      ${f1(avg(vs.map(v => v.goldBefore))).padStart(6)}` +
    `            ${f1(avg(vs.map(v => v.affordable))).padStart(4)}              ${pct(withBuy / Math.max(1, vs.length)).padStart(6)}` +
    `            ${f1(avg(vs.map(v => v.bought))).padStart(4)}              ${pct(vs.filter(v => v.affordable >= SHOP_CONFIG.offerCount).length / Math.max(1, vs.length)).padStart(6)}`);
}
console.log(`всего визитов в лавку: ${visits.length}`);

console.log('\n=== 4. Что покупает бот (доля покупок по группам) ===');
const boughtGroups = visits.flatMap(v => v.groups);
for (const group of SHOP_GROUPS) {
  const n = boughtGroups.filter(g => g === group.id).length;
  console.log(`  ${group.icon} ${group.name.padEnd(22)} ${String(n).padStart(5)} (${pct(n / Math.max(1, boughtGroups.length))})`);
}

console.log('\n=== 5. Проверки согласованности «цена ↔ доход» ===');
const noAffordable = visits.filter(v => v.affordable === 0).length;
const avgAffordable = avg(visits.map(v => v.affordable));
const allAffordable = visits.filter(v => v.affordable >= SHOP_CONFIG.offerCount).length;
const purchasesPerVisit = avg(visits.map(v => v.bought));
const cheap = catalog.filter(g => goodBaseCost(g, 1) <= SHOP_CONFIG.cheapOfferCost);
const prices = catalog.map(g => (Array.isArray(g.costs) ? Math.max(...g.costs) : g.cost));
const minPrice = Math.min(...prices), maxPrice = Math.max(...prices);
const leftoverShare = avg([1, 2, 3].map(act => actStats[act].unspent / Math.max(1, actStats[act].income)));
const purchasesPerAct = avg([1, 2, 3].map(act => actStats[act].visits.reduce((s, v) => s + v.bought, 0) / SEEDS));
const affordableByAct = act => avg(actStats[act].visits.map(v => v.affordable));

console.log(`лавок без доступного товара: ${noAffordable} из ${visits.length} (${pct(noAffordable / Math.max(1, visits.length))})`);
console.log(`в среднем доступно товаров из ${SHOP_CONFIG.offerCount}: ${f1(avgAffordable)} (акт 1: ${f1(affordableByAct(1))}, акт 2: ${f1(affordableByAct(2))}, акт 3: ${f1(affordableByAct(3))})`);
console.log(`доступно всё: ${pct(allAffordable / Math.max(1, visits.length))}`);
console.log(`покупок за визит: ${f1(purchasesPerVisit)}; покупок за акт: ${f1(purchasesPerAct)}`);
console.log(`непотрачено за акт: ${pct(leftoverShare)} дохода (первый магазин акта 1 открывается всего на ~11 золота)`);
console.log(`дешёвых позиций (≤ ${SHOP_CONFIG.cheapOfferCost}): ${cheap.length} из ${catalog.length}; базовые цены: ${minPrice}…${maxPrice}`);
console.log(`доход акта 1 ≈ ${f1(actStats[1].income)}, акта 2 ≈ ${f1(actStats[2].income)}, акта 3 ≈ ${f1(actStats[3].income)}`);

assert.ok(noAffordable / Math.max(1, visits.length) <= 0.05,
  `лавок, где всё недоступно даже после честной игры, почти нет (${noAffordable} из ${visits.length})`);
assert.ok(avgAffordable < SHOP_CONFIG.offerCount,
  `игрок не должен покупать всё подряд (доступно в среднем ${f1(avgAffordable)} из ${SHOP_CONFIG.offerCount})`);
assert.ok(avgAffordable >= 1.2, 'на прилавке всегда есть из чего выбрать');
assert.ok(allAffordable / Math.max(1, visits.length) < 0.8, `обычно доступна лишь часть прилавка (${pct(allAffordable / Math.max(1, visits.length))})`);
assert.ok(affordableByAct(1) < 2.5, 'в первом акте прилавок заставляет выбирать');
assert.ok(affordableByAct(2) >= 2 && affordableByAct(3) >= 2, 'в поздних актах магазин не выглядит пустым');
assert.ok(purchasesPerVisit > 0.8 && purchasesPerVisit <= 3, 'в среднем 0.8–3 покупки за визит');
assert.ok(purchasesPerAct >= 2 && purchasesPerAct <= 6, 'за акт — несколько покупок, а не скупка всего');
assert.ok(leftoverShare < 0.55, `непотраченного золота за акт не слишком много (${pct(leftoverShare)})`);
assert.ok(minPrice <= SHOP_CONFIG.cheapOfferCost, 'есть стартовые товары по карману');
assert.ok(maxPrice <= actStats[1].income * 0.8, 'самый дорогой товар достижим уже в первом акте');
assert.ok(cheap.length >= 4, 'дешёвых позиций достаточно для ранних магазинов');
assert.ok(actStats[2].income > actStats[1].income && actStats[3].income > actStats[2].income,
  'доход растёт с актом (как и наценка глубины)');
assert.ok(depthMarkup(2) > 1.5 && depthMarkup(3) > 2.4, 'наценка глубины следует за ростом дохода');

console.log('\nЭкономика согласована: прилавок доступен на всех этапах, но не скупается целиком.');

