// Этап 5: лавка и экономика забега.
// Чистые проверки каталога/прилавка (src/game/shop.js) + покупки, уровни, реликвии,
// навыки, рероллы, отдача предметов в бою и сброс после смерти.
// Запуск: node tests/shop.test.mjs  (или node --test tests/*.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { mulberry32, nodeAt } from '../src/game/map.js';
import * as shop from '../src/game/shop.js';
import { SHOP_CONFIG } from '../src/data/shop-config.js';
import { SHOP_GOODS } from '../src/data/shop-items.js';
import { SKILLS } from '../src/data/skills.js';
import { makeTile, rollDraftOffers } from '../src/game/board.js';
import { forecastTurn, compassDeltas } from '../src/game/combat.js';
import {
  MIN_MAX_HP, PHOENIX_REWARD_PENALTY, SEAL_ELITE_BONUS, SEAL_BOSS_BONUS, SEAL_BATTLE_PENALTY,
  CONTRACT_GOLD, CONTRACT_HP_COST, TALISMAN_ABSORB, ELIXIR_HP_BONUS, TALISMAN_HEAL_PENALTY,
  PACT_ATTACK_BONUS, PACT_HP_PENALTY, LUCK_REWARD_BONUS, COMPASS_BOOST_BONUS, COMPASS_OTHER_PENALTY,
  enemyRewardWithProgress, hpRewardBonus,
} from '../src/data/balance.js';

const goodById = id => shop.shopCatalog().find(g => g.id === id);
const emptyMeta = () => ({ itemLv: {}, rareBought: {}, skills: {}, freeRerolls: 0, gold: 0, luck: 0, upgrades: {}, inventory: [] });
const RELIC_IDS = SHOP_GOODS.filter(g => g.group === 'relic').map(g => g.id);
const UPGRADE_IDS = SHOP_GOODS.filter(g => g.group === 'upgrade').map(g => g.id);

/* ===== Каталог и прилавок (чистые функции) ===== */

test('каталог: группы, уникальные покупки и разнообразие ролей', () => {
  const catalog = shop.shopCatalog();
  for (const group of ['upgrade', 'consumable', 'relic', 'skill']) {
    assert.ok(catalog.some(g => g.group === group), `в каталоге есть группа ${group}`);
  }
  // Атака / защита / экономика / утилитарность — все ниши закрыты.
  // Механика обмена плиток перенесена из товара «Перчатка вора» в навык «Обмен».
  for (const id of ['sharpen', 'pact', 'crit', 'armor', 'talisman', 'temper', 'luck', 'greed', 'seal', 'contract',
    'sandglass', 'compass', 'scout', 'surge', 'ward', 'mend', 'swap', 'shuffle', 'aim', 'barrier']) {
    assert.ok(goodById(id), `в каталоге есть ${id}`);
  }
  assert.ok(!goodById('gauntlet'), 'старый товар gauntlet не дублирует навык «Обмен»');
  for (const good of catalog.filter(g => g.group === 'relic' || g.group === 'skill')) {
    assert.equal(good.unique, true, `${good.id}: unique`);
  }
  for (const good of catalog) {
    assert.ok(good.cost > 0 || (good.costs && good.costs.every(c => c > 0)), `${good.id}: цена`);
  }
});

test('rollShopOffers: 3 разных предложения, без повторов и группировка по порядку групп', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const offers = shop.rollShopOffers({ meta: emptyMeta(), random: mulberry32(seed) });
    assert.equal(offers.length, SHOP_CONFIG.offerCount, 'три предложения');
    const ids = offers.map(o => o.id);
    assert.equal(new Set(ids).size, ids.length, `seed ${seed}: без одинаковых товаров (${ids.join(',')})`);
  }
  const a = shop.rollShopOffers({ meta: emptyMeta(), random: mulberry32(42) }).map(o => o.id);
  const b = shop.rollShopOffers({ meta: emptyMeta(), random: mulberry32(42) }).map(o => o.id);
  assert.deepEqual(a, b, 'одинаковый seed → одинаковый прилавок');
  const order = ['upgrade', 'consumable', 'relic', 'skill'];
  for (let seed = 1; seed <= 100; seed++) {
    const offers = shop.rollShopOffers({ meta: emptyMeta(), random: mulberry32(seed * 7) });
    const idx = offers.map(o => order.indexOf(o.group));
    assert.deepEqual(idx, idx.slice().sort((x, y) => x - y), 'предложения сгруппированы по группам');
  }
});

test('«Обмен»: появляется в первой лавке и заметно чаще выпадает в следующих', () => {
  const meta = emptyMeta();
  const firstShop = shop.rollShopOffers({ meta, random: mulberry32(17), guaranteedSkill: 'swap' });
  assert.ok(firstShop.some(o => o.id === 'swap'), 'первая лавка показывает «Обмен»');
  assert.equal(shop.goodBaseCost(goodById('swap'), 1), 12, 'навык доступен по цене ранней награды');
  assert.equal(firstShop.length, 3);
  assert.equal(new Set(firstShop.map(o => o.id)).size, 3);

  let appearances = 0;
  const visits = 1200;
  for (let seed = 1; seed <= visits; seed++) {
    const offers = shop.rollShopOffers({ meta, random: mulberry32(seed * 19) });
    if (offers.some(o => o.id === 'swap')) appearances++;
  }
  assert.ok(appearances / visits > 0.08,
    `после гарантированной первой лавки «Обмен» должен встречаться минимум в 8% лавок; сейчас ${(appearances / visits * 100).toFixed(1)}%`);
});

test('rollShopOffers: купленное не предлагается, уровень не выше предела', () => {
  const meta = emptyMeta();
  for (const id of RELIC_IDS) meta.rareBought[id] = true;
  // Навык предлагается до максимума уровня (повторная покупка = уровень, не второй слот),
  // поэтому «не предлагается» = уровень на максимуме.
  for (const skill of SKILLS) meta.skills[skill.id] = skill.costs.length;
  for (const id of UPGRADE_IDS) meta.itemLv[id] = shop.goodMaxLv(goodById(id));
  for (let seed = 1; seed <= 200; seed++) {
    const offers = shop.rollShopOffers({ meta, random: mulberry32(seed) });
    for (const offer of offers) {
      assert.ok(!RELIC_IDS.includes(offer.id), `реликвия ${offer.id} уже куплена`);
      assert.ok(!SKILLS.some(s => s.id === offer.id), `навык ${offer.id} на максимуме уровня`);
      assert.ok(!UPGRADE_IDS.includes(offer.id), `улучшение ${offer.id} на максимуме`);
      assert.equal(offer.group, 'consumable', 'остались только расходники');
    }
  }
  // Навык 1 уровня ещё улучшается: он остаётся в продаже как следующий уровень
  const upgradable = emptyMeta();
  upgradable.skills.aim = 1;
  assert.equal(shop.goodAvailable(goodById('aim'), upgradable), true, 'навык до максимума предлагается для улучшения');
  assert.equal(shop.goodLevel(goodById('aim'), upgradable), 2, 'следующая покупка — уровень 2');
  upgradable.skills.aim = goodById('aim').costs.length;
  assert.equal(shop.goodAvailable(goodById('aim'), upgradable), false, 'навык на максимуме не предлагается');
  const capped = emptyMeta();
  capped.freeRerolls = SHOP_CONFIG.maxFreeRerolls;
  assert.equal(shop.goodAvailable(goodById('scout'), capped), false, 'запас карт на максимуме');
  for (let seed = 1; seed <= 100; seed++) {
    const offers = shop.rollShopOffers({ meta: capped, random: mulberry32(seed) });
    assert.ok(!offers.some(o => o.id === 'scout'), 'карта не предлагается сверх запаса');
  }
});

test('rollShopOffers: на прилавке всегда есть товар по карману (первый магазин ~11 золота)', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const offers = shop.rollShopOffers({ meta: emptyMeta(), random: mulberry32(seed * 13) });
    const costs = offers.map(o => shop.goodCost(o, o.lv, 1));
    const min = Math.min(...costs);
    assert.ok(min <= SHOP_CONFIG.cheapOfferCost, `seed ${seed}: самый дешёвый ${min} > ${SHOP_CONFIG.cheapOfferCost}`);
    assert.ok(min <= 11, 'первый магазин акта: хотя бы один товар доступен');
  }
});

test('goodAvailable/goodCost: предел уровня, уникальность и наценка глубины', () => {
  const meta = emptyMeta();
  const heart = goodById('heart');
  assert.equal(shop.goodMaxLv(heart), 3);
  assert.equal(shop.goodLevel(heart, meta), 1);
  assert.equal(shop.goodCost(heart, 1, 1), 22);
  assert.equal(shop.goodCost(heart, 2, 2), 65); // 36 × 1.8 = 64.8 → 65
  meta.itemLv.heart = 2;
  assert.equal(shop.goodLevel(heart, meta), 3);
  meta.itemLv.heart = 3;
  assert.equal(shop.goodAvailable(heart, meta), false, 'уровень на максимуме — не предлагается');
  meta.rareBought.pact = true;
  assert.equal(shop.goodAvailable(goodById('pact'), meta), false, 'купленная реликвия не предлагается');
  // Навык: 1 уровень — можно улучшить до 2 (тот же слот), максимум — не предлагается.
  meta.skills.surge = 1;
  assert.equal(shop.goodAvailable(goodById('surge'), meta), true, 'навык 1 уровня предлагается как улучшение');
  assert.equal(shop.goodLevel(goodById('surge'), meta), 2, 'следующий уровень навыка');
  meta.skills.surge = goodById('surge').costs.length;
  assert.equal(shop.goodAvailable(goodById('surge'), meta), false, 'навык на максимуме не предлагается');
});

test('rollDraftOffers с exclude: реролл трофея даёт другой набор', () => {
  const deck = ['sword', 'sword', 'shield', 'heal', 'runes', 'runes', 'ice', 'chest', 'snare', 'poison', 'axe', 'dagger', 'meat', 'star', 'power'];
  const first = rollDraftOffers(deck, { source: 'battle', act: 1, wins: 0, random: mulberry32(5) });
  const next = rollDraftOffers(deck, { source: 'battle', act: 1, wins: 0, random: mulberry32(5), exclude: first });
  assert.equal(next.length, 3);
  assert.equal(new Set(next).size, 3, 'разные плитки');
  assert.ok(next.some(id => !first.includes(id)), 'набор обновился');
});

/* ===== Состояние: покупки, рюкзак, рероллы, навыки, бой и сброс ===== */

installDomStub(); // чистый профиль: сохранения нет
const state = await loadStateModule('shop1');
const st = () => state.gameState;

// Новая кампания = 3 жизни и чистый забег (изоляция сценариев друг от друга).
async function freshRun() {
  state.startNewCampaign();
  assert.equal(st().phase, 'battle');
}

test('первая открытая лавка забега действительно выставляет «Обмен», включая старое состояние', async () => {
  await freshRun();
  // Имитируем run-профиль, созданный до добавления счётчика посещений лавки.
  delete state.runStats.shopsVisited;
  state.openShop();
  assert.ok(st().shopOffers.some(o => o.id === 'swap'));
  assert.equal(state.runStats.shopsVisited, 1);
  state.startNewCampaign();
});

function offerOf(id) {
  return shop.offerFromGood(goodById(id), state.meta);
}

// Открыть лавку с заданным золотом и подменить прилавок нужными товарами.
function shopWith(ids, gold = 100) {
  state.meta.gold = gold;
  state.openShop();
  assert.equal(st().phase, 'shop');
  st().shopOffers = ids.map(offerOf);
  return st().shopOffers;
}

// Купить первый товар прилавка по его настоящей цене (акт 1 — без наценки).
function buyFirst(act = 1) {
  const o = st().shopOffers[0];
  const cost = shop.goodCost(o, o.lv, act);
  state.purchaseOffer(o, 0, o.lv, cost);
  return cost;
}

// Детерминированный конец хода: без критов, уклонений и случайного роста атаки врага.
async function endTurnFixed() {
  const saved = Math.random;
  Math.random = () => 0.5;
  try { await state.endTurn(); } finally { Math.random = saved; }
}

// Бой с манекеном: верхний ряд — четыре меча, управления нет.
function dummyBattle({ hp = 9999, atk = 10, trait = null } = {}) {
  state.startBattle({ type: 'battle' });
  const s = st();
  s.enemy = { id: 'dummy', name: 'Манекен', icon: '🎯', hp, atk, reward: 10, trait, traitDesc: '', armor: 0 };
  s.enemyHp = hp; s.enemyMaxHp = hp; s.enemyAtk = atk;
  s.playerHp = 40; s.playerMaxHp = 40; s.block = 0; s.turn = 1;
  s.enemyStun = false; s.reflectNext = false; s.enemyAtkCut = 0;
  s.enemyPoison = { dmg: 0, turns: 0 }; s.enemyFrost = { amt: 0, turns: 0 }; s.playerPoison = { dmg: 0, turns: 0 };
  s.busy = false; s.gameOver = false;
  s.grid = new Array(16).fill(null);
  for (let c = 0; c < 4; c++) s.grid[c] = makeTile('sword', { upgrades: state.meta.upgrades, meta: state.meta });
  return s;
}

test('покупка улучшения: золото, уровень, рюкзак и эффект в бою', async () => {
  await freshRun();
  shopWith(['temper'], 100);
  const cost = buyFirst();
  assert.equal(cost, 7, 'цена «Укрепления» ур.1');
  assert.equal(state.meta.gold, 93, 'золото списано');
  assert.equal(state.meta.itemLv.temper, 1, 'уровень записан');
  assert.equal(state.meta.upgrades.shield, 1, 'заточка щита в meta.upgrades');
  const entry = state.meta.inventory.find(it => it.id === 'temper');
  assert.ok(entry, 'запись в рюкзаке есть');
  assert.equal(entry.group, 'upgrade', 'группа в рюкзаке');
  assert.equal(entry.duration, 'до конца забега', 'срок действия в рюкзаке');
  assert.match(entry.effect, /\+1/, 'эффект в рюкзаке');
  assert.equal(makeTile('shield', { upgrades: state.meta.upgrades, meta: state.meta }).power, 4, 'щит +1 к силе');
  assert.equal(st().shopOffers.length, 0, 'товар ушёл с прилавка');
});

test('уровни: описание совпадает с эффектом, предел maxLv и отказ сверх предела', async () => {
  await freshRun();
  shopWith(['temper'], 200);
  buyFirst(); // ур.1: +1
  shopWith(['temper'], 200);
  const second = offerOf('temper');
  assert.equal(second.lv, 2, 'следующий уровень');
  assert.match(second.lvText(2), /\+3/, 'описание уровня 2');
  buyFirst();
  assert.equal(state.meta.itemLv.temper, 2);
  assert.equal(state.meta.upgrades.shield, 3, 'итог уровня (+3), а не сумма дельт');
  assert.equal(makeTile('shield', { upgrades: state.meta.upgrades, meta: state.meta }).power, 6);
  shopWith(['temper'], 300); buyFirst(); // ур.3: +5
  shopWith(['temper'], 300); buyFirst(); // ур.4: +8
  assert.equal(state.meta.itemLv.temper, 4);
  assert.equal(makeTile('shield', { upgrades: state.meta.upgrades, meta: state.meta }).power, 11);
  assert.equal(shop.goodAvailable(goodById('temper'), state.meta), false, 'максимум достигнут — не предлагается');
  // попытка купить уровень выше предела отклоняется
  const goldBefore = state.meta.gold;
  state.openShop();
  st().shopOffers = [{ ...offerOf('temper'), lv: 5 }];
  state.purchaseOffer(st().shopOffers[0], 0, 5, 1);
  assert.equal(state.meta.gold, goldBefore, 'золото не списано');
  assert.equal(state.meta.itemLv.temper, 4, 'уровень не превышен');
});

test('расходники: применяются сразу, копятся в рюкзаке, не занимают уровень', async () => {
  await freshRun();
  const hp0 = st().playerMaxHp;
  shopWith(['elixir'], 100);
  assert.equal(buyFirst(), 11);
  assert.equal(st().playerMaxHp, hp0 + ELIXIR_HP_BONUS, 'эликсир применился сразу');
  shopWith(['elixir'], 100);
  buyFirst();
  assert.equal(st().playerMaxHp, hp0 + 2 * ELIXIR_HP_BONUS);
  const entries = state.meta.inventory.filter(it => it.id === 'elixir');
  assert.equal(entries.length, 1, 'одна запись на расходник');
  assert.equal(entries[0].count, 2, 'счётчик повторных покупок');
  assert.equal(entries[0].group, 'consumable');
  assert.equal(entries[0].duration, 'сразу');
  assert.deepEqual(state.meta.itemLv, {}, 'расходник не пишется в уровни');
});

test('рискованный контракт: золото сейчас в обмен на макс. HP (не ниже минимума)', async () => {
  await freshRun();
  const hp0 = st().playerMaxHp;
  shopWith(['contract'], 20);
  const cost = buyFirst();
  assert.equal(cost, 6, 'цена контракта');
  assert.equal(state.meta.gold, 20 - cost + CONTRACT_GOLD, 'золото выдано сразу');
  assert.equal(st().playerMaxHp, hp0 - CONTRACT_HP_COST, 'макс. HP снижено');
  assert.equal(state.meta.rareBought.contract, true, 'контракт — уникальная покупка');
  // HP не опускается ниже MIN_MAX_HP (проверяем сам эффект на «хрупком» герое)
  const good = goodById('contract');
  const fakeState = { playerMaxHp: MIN_MAX_HP + 2, playerHp: MIN_MAX_HP + 2 };
  const fakeMeta = { gold: 0, rareBought: {} };
  good.apply({ state: fakeState, meta: fakeMeta, run: { goldEarned: 0 }, addLog() {}, floater() {} });
  assert.equal(fakeState.playerMaxHp, MIN_MAX_HP, 'ниже минимума макс. HP не падает');
  assert.equal(fakeState.playerHp, MIN_MAX_HP, 'текущее HP подрезано по максимуму');
  assert.equal(fakeMeta.gold, CONTRACT_GOLD, 'золото начислено');
});

test('реликвия: покупка один раз, компромисс применяется, повтор не проходит', async () => {
  await freshRun();
  const hp0 = st().playerMaxHp;
  shopWith(['pact'], 100);
  const cost = buyFirst();
  assert.equal(cost, 24, 'цена «Кровавого пакта»');
  assert.equal(state.meta.rareBought.pact, true, 'реликвия отмечена купленной');
  assert.equal(st().playerMaxHp, hp0 - PACT_HP_PENALTY, 'минус макс. HP применён');
  assert.equal(makeTile('sword', { upgrades: {}, meta: state.meta }).power, 4 + PACT_ATTACK_BONUS, 'боевые плитки усилены');
  const entry = state.meta.inventory.find(it => it.id === 'pact');
  assert.equal(entry.group, 'relic');
  assert.equal(entry.duration, 'до конца забега');
  // повторная покупка той же реликвии отклоняется
  const goldBefore = state.meta.gold;
  state.openShop();
  st().shopOffers = [offerOf('pact')];
  state.purchaseOffer(st().shopOffers[0], 0, 1, 24);
  assert.equal(state.meta.gold, goldBefore, 'золото не списано');
  assert.equal(state.meta.inventory.filter(it => it.id === 'pact').length, 1, 'запись одна');
});

test('разведывательная карта: бесплатный реролл прилавка и трофея', async () => {
  await freshRun();
  shopWith(['scout'], 20);
  assert.equal(buyFirst(), 13, 'цена карты');
  assert.equal(state.meta.freeRerolls, 1, 'карта даёт бесплатный реролл');
  // бесплатный реролл прилавка: золото не тратится, цена платного не растёт
  state.meta.gold = 0;
  const offersBefore = st().shopOffers.map(o => o.id).join(',');
  state.shopReroll();
  assert.equal(state.meta.freeRerolls, 0, 'заряд карты израсходован');
  assert.equal(state.meta.gold, 0, 'золото не списано');
  assert.equal(st().shopRerolls, 0, 'счётчик платных рероллов не вырос');
  assert.notEqual(st().shopOffers.map(o => o.id).join(','), offersBefore, 'прилавок обновился');
  // без карты и без золота реролл не срабатывает
  state.shopReroll();
  assert.equal(state.meta.gold, 0);
  assert.equal(shop.goodAvailable(goodById('scout'), { freeRerolls: SHOP_CONFIG.maxFreeRerolls }), false, 'лимит запаса карт');
});

test('реролл прилавка за золото: цена растёт, при нехватке золота ничего не меняется', async () => {
  await freshRun();
  state.meta.gold = 100;
  state.openShop();
  state.shopReroll();
  assert.equal(state.meta.gold, 96, 'первый реролл — 4 золота');
  assert.equal(st().shopRerolls, 1);
  state.shopReroll();
  assert.equal(state.meta.gold, 89, 'второй реролл — 7 золота');
  assert.equal(st().shopRerolls, 2);
  const offers = st().shopOffers.map(o => o.id).join(',');
  state.meta.gold = 0;
  state.shopReroll();
  assert.equal(state.meta.gold, 0, 'недостаток золота');
  assert.equal(st().shopRerolls, 2, 'счётчик не вырос');
  assert.equal(st().shopOffers.map(o => o.id).join(','), offers, 'прилавок не менялся');
});

test('нехватка золота и не-лавка: покупка не проходит и ничего не меняется', async () => {
  await freshRun();
  shopWith(['heart'], 0);
  state.purchaseOffer(st().shopOffers[0], 0, 1, 22);
  assert.equal(state.meta.gold, 0);
  assert.equal(state.meta.itemLv.heart, undefined, 'уровень не записан');
  assert.deepEqual(state.meta.inventory, [], 'рюкзак пуст');
  assert.equal(state.runStats.itemsBought, 0, 'счётчик покупок не вырос');
  // вне фазы лавки покупка игнорируется
  state.openMap();
  state.meta.gold = 50;
  state.purchaseOffer(offerOf('elixir'), 0, 1, 0);
  assert.equal(state.meta.gold, 50, 'золото не списано вне лавки');
  assert.deepEqual(state.meta.inventory, []);
});

test('активный навык: покупка, кнопка в бою, запас использований на бой', async () => {
  await freshRun();
  shopWith(['surge'], 100);
  assert.equal(buyFirst(), 13, 'цена «Рывка»');
  assert.equal(state.meta.skills.surge, 1, 'навык открыт (уровень 1)');
  const entry = state.meta.inventory.find(it => it.id === 'surge');
  assert.equal(entry.group, 'skill');
  assert.match(entry.duration, /раз за бой/, 'в рюкзаке указан запас на бой');
  state.useSkill('surge'); // вне боя навык не работает
  // Повторная покупка — улучшение уровня в том же слоте, а не второй слот
  assert.equal(shop.goodAvailable(goodById('surge'), state.meta), true, 'навык можно улучшить');
  assert.equal(shop.goodLevel(goodById('surge'), state.meta), 2, 'следующая покупка — уровень 2');
  // бой: у навыка запас использований
  const s = dummyBattle({ hp: 9999, atk: 0 });
  assert.equal(s.skillUses.surge, 1, 'запас на бой');
  const movesBefore = s.movesLeft;
  state.useSkill('surge');
  assert.equal(s.movesLeft, movesBefore + 3, 'рывок дал +3 сдвига');
  assert.equal(s.skillUses.surge, 0, 'заряд израсходован');
  state.useSkill('surge');
  assert.equal(s.movesLeft, movesBefore + 3, 'без заряда навык не срабатывает');
  // новый бой — запас восстановлен
  dummyBattle({ hp: 9999, atk: 0 });
  assert.equal(st().skillUses.surge, 1, 'в новом бою запас снова есть');
});

test('защитный талисман: первая атака врага в бою слабее на 5, прогноз совпадает', async () => {
  await freshRun();
  state.meta.rareBought.talisman = true;
  assert.equal(makeTile('heal', { upgrades: {}, meta: state.meta }).power, 4 - TALISMAN_HEAL_PENALTY, 'компромисс: лечение −1');
  let s = dummyBattle({ atk: 10 });
  s.playerMaxHp = 60; s.playerHp = 60;
  let fc = forecastTurn(s, state.meta);
  assert.equal(fc.enemyAttack.talismanCut, TALISMAN_ABSORB, 'прогноз видит талисман');
  assert.equal(fc.enemyAttack.attackHpLoss, 10 - TALISMAN_ABSORB, 'урон снижен на 5');
  await endTurnFixed();
  assert.equal(s.playerHp, 60 - (10 - TALISMAN_ABSORB), 'талисман погасил часть удара');
  assert.equal(s.talismanUsed, true, 'талисман израсходован на бой');
  // второй ход: талисман уже не помогает
  s.enemyAtk = 10; s.busy = false; s.enemyHp = 9999; s.playerHp = 60; s.block = 0;
  s.grid = new Array(16).fill(null);
  for (let c = 0; c < 4; c++) s.grid[c] = makeTile('sword', { upgrades: state.meta.upgrades, meta: state.meta });
  fc = forecastTurn(s, state.meta);
  assert.equal(fc.enemyAttack.talismanCut, 0, 'второй удар талисман не режет');
  assert.equal(fc.enemyAttack.attackHpLoss, 10);
  await endTurnFixed();
  assert.equal(s.playerHp, 60 - 10, 'второй удар прошёл полностью');
  // новый бой — талисман снова готов
  s = dummyBattle({ atk: 10 });
  assert.equal(s.talismanUsed, false, 'в новом бою талисман готов');
});

test('рунический компас: сильнейшая цепочка ↑+ +2, остальные −1; бой и прогноз совпадают', async () => {
  await freshRun();
  const buildGrid = () => {
    const g = new Array(16).fill(null);
    const ctx = { upgrades: state.meta.upgrades, meta: state.meta };
    g[0] = makeTile('sword', ctx); // столбец 0: 3 + (Руны 3) + (Кулак 2)
    g[4] = makeTile('runes', ctx);
    g[8] = makeTile('power', ctx);
    g[1] = makeTile('sword', ctx); // столбец 1: 3 + (Тотем 4)
    g[5] = makeTile('totem', ctx);
    return g;
  };
  let s = dummyBattle({ hp: 9999, atk: 0 });
  s.grid = buildGrid();
  let fc = forecastTurn(s, state.meta);
  assert.equal(fc.tiles[0].effective, 4 + 3 + 2, 'без компаса: 9');
  assert.equal(fc.tiles[1].effective, 4 + 4, 'без компаса: 8');
  state.meta.rareBought.compass = true;
  assert.deepEqual(compassDeltas(s.grid, state.meta), [COMPASS_BOOST_BONUS, -COMPASS_OTHER_PENALTY, 0, 0]);
  fc = forecastTurn(s, state.meta);
  assert.equal(fc.tiles[0].effective, 4 + 3 + 2 + COMPASS_BOOST_BONUS, 'сильнейшая цепочка +2');
  assert.equal(fc.tiles[1].effective, 4 + 4 - COMPASS_OTHER_PENALTY, 'остальные цепочки −1');
  s = dummyBattle({ hp: 9999, atk: 0 });
  s.grid = buildGrid();
  const hpBefore = s.enemyHp;
  await endTurnFixed();
  assert.equal(hpBefore - s.enemyHp,
    (4 + 3 + 2 + COMPASS_BOOST_BONUS) + (4 + 4 - COMPASS_OTHER_PENALTY), 'бой повторяет прогноз');
});

// Победа над манекеном на узле заданного типа: возвращает прибавку золота.
async function victoryDelta(nodeType, withSeal) {
  await freshRun();
  const run = state.runStats;
  const s = st();
  const node = nodeType === 'battle'
    ? nodeAt(run.map, run.map.startId)
    : run.map.nodes.find(n => n.type === nodeType);
  assert.ok(node, `на карте есть узел ${nodeType}`);
  node.visited = true;
  run.map.currentId = node.id;
  s.enemy = { id: 'dummy', name: 'Манекен', icon: '', hp: 1, atk: 0, reward: 10, trait: null, traitDesc: '', armor: 0 };
  s.enemyHp = 1; s.enemyMaxHp = 1; s.enemyAtk = 0;
  s.playerHp = 34; s.playerMaxHp = 40;
  s.phase = 'battle'; s.turn = 1; s.gameOver = false;
  state.meta.luck = 0;
  if (withSeal) state.meta.rareBought.seal = true;
  const gold0 = state.meta.gold;
  state.victory();
  return state.meta.gold - gold0;
}

test('трофейная печать: +8 за элиту, +12 за босса и −2 за обычный бой', async () => {
  const plain = await victoryDelta('battle', false);
  assert.equal(plain, enemyRewardWithProgress(10, 0) + hpRewardBonus(34), 'базовая награда');
  assert.equal((await victoryDelta('battle', true)) - plain, -SEAL_BATTLE_PENALTY, 'обычный бой дешевле');
  assert.equal((await victoryDelta('elite', true)) - plain, SEAL_ELITE_BONUS, 'элита платит больше');
  assert.equal((await victoryDelta('boss', true)) - plain, SEAL_BOSS_BONUS, 'босс платит больше');
});

test('перо Феникса: возрождение с 1 HP раз за бой, награда за спасённый бой меньше', async () => {
  await freshRun();
  state.meta.rareBought.phoenix = true;
  const s = dummyBattle({ hp: 9999, atk: 0 });
  s.playerHp = 0;
  s.enemyHp = 1;
  state.defeat('тест');
  assert.equal(s.playerHp, 1, 'феникс оставляет 1 HP');
  assert.equal(s.phoenixUsed, true, 'возрождение израсходовано');
  assert.equal(s.phase, 'battle', 'бой продолжается');
  const run = state.runStats;
  run.map.currentId = run.map.startId;
  state.meta.luck = 0;
  const gold0 = state.meta.gold;
  state.victory();
  assert.equal(state.meta.gold - gold0,
    enemyRewardWithProgress(10, 0) + hpRewardBonus(1) - PHOENIX_REWARD_PENALTY, 'награда снижена на 3');
});

test('реролл трофея: карта тратится, один раз за драфт, без карты не срабатывает', async () => {
  await freshRun();
  const s = dummyBattle({ hp: 1 });
  s.enemyHp = 1;
  await endTurnFixed();
  assert.equal(st().phase, 'draft', 'победа открыла трофей');
  const offers0 = st().draft.offers.slice();
  state.rerollDraft(); // карты нет — набор не меняется
  assert.deepEqual(st().draft.offers, offers0, 'без разведывательной карты реролл не работает');
  assert.equal(st().draft.rerolled, false);
  state.meta.freeRerolls = 1;
  state.rerollDraft();
  assert.equal(state.meta.freeRerolls, 0, 'карта израсходована');
  assert.equal(st().draft.rerolled, true, 'реролл отмечен');
  assert.equal(st().draft.offers.length, 3, 'снова три предложения');
  assert.notDeepEqual(st().draft.offers, offers0, 'набор обновился');
  const after = st().draft.offers.slice();
  state.meta.freeRerolls = 2;
  state.rerollDraft(); // второй раз в этом же драфте нельзя
  assert.deepEqual(st().draft.offers, after, 'трофей обновляется один раз за драфт');
  assert.equal(state.meta.freeRerolls, 2, 'лишняя карта не списана');
});

test('смерть: −1 жизнь и −30% золота, покупки/навыки/карты при герое, бой заново с тем же врагом', async () => {
  await freshRun();
  shopWith(['heart', 'pact', 'scout', 'ward', 'elixir'], 300);
  while (st().shopOffers.length) {
    const o = st().shopOffers[0];
    state.purchaseOffer(o, 0, o.lv, shop.goodCost(o, o.lv, 1));
  }
  assert.equal(state.meta.itemLv.heart, 1, 'улучшение куплено');
  assert.equal(state.meta.rareBought.pact, true, 'реликвия куплена');
  assert.equal(state.meta.skills.ward, 1, 'навык открыт (уровень 1)');
  assert.equal(state.meta.freeRerolls, 1, 'карта в запасе');
  assert.ok(state.meta.inventory.length >= 4, 'рюкзак заполнен');
  assert.ok(st().playerMaxHp > 40, 'макс. HP выросло');
  // гибель: верхний ряд пуст, враг бьёт на 999
  const s = dummyBattle({ hp: 9999, atk: 999 });
  s.grid = new Array(16).fill(null);
  s.block = 0;
  s.playerHp = 1;
  s.enemyAtk = 999;
  const goldBefore = state.meta.gold;
  await endTurnFixed();
  assert.equal(s.phase, 'gameover', 'поражение');
  assert.equal(state.campaign.lives, 2, 'жизнь кампании потрачена');
  assert.equal(state.meta.gold, Math.floor(goldBefore * 0.7), 'со счёта снято 30% золота');
  state.resultAction(); // «Продолжить — бой заново»
  const fresh = st();
  assert.equal(fresh.phase, 'battle', 'бой с тем же врагом начат заново');
  assert.equal(fresh.enemy.id, 'dummy', 'враг — тот самый манекен, от которого погибли');
  assert.equal(fresh.enemyHp, fresh.enemyMaxHp, 'враг с полным HP');
  assert.equal(fresh.playerHp, fresh.playerMaxHp, 'герой с полным HP');
  assert.equal(state.meta.gold, Math.floor(goldBefore * 0.7), 'остаток золота при герое');
  assert.equal(state.meta.itemLv.heart, 1, 'уровни предметов сохранены');
  assert.equal(state.meta.rareBought.pact, true, 'реликвии сохранены');
  assert.equal(state.meta.skills.ward, 1, 'навыки сохранены');
  assert.equal(state.meta.freeRerolls, 1, 'карты сохранены');
  assert.ok(state.meta.inventory.length >= 4, 'рюкзак при герое');
  assert.equal(fresh.skillUses && Object.keys(fresh.skillUses).length, 1, 'заряды навыка восстановлены на бой');
  assert.equal(state.runStats.lifeSpent, false, 'следующая смерть снова спишет жизнь');
});

