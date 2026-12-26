// Этап «Активные навыки»: 4 слота панели, покупка/уровни, заряды и перезарядка,
// цель (Обмен/Прицел), Escape, запреты (busy/смерть/вне боя), миграция gauntlet.
// Запуск: node tests/skills.test.mjs  (или node --test tests/*.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, loadStateModule, dispatchDocumentEvent, hideOverlayElements } from './dom-stub.mjs';
import * as shop from '../src/game/shop.js';
import { SHOP_GOODS } from '../src/data/shop-items.js';
import {
  SKILLS, SKILL_SLOTS, skillById, SKILL_AIM_BONUS, SKILL_BARRIER_BLOCK,
} from '../src/data/skills.js';
import {
  MAX_SKILL_SLOTS, skillLevel, skillSlots, firstFreeSkillSlot, skillAcquireState, skillStatus,
  skillCharges, skillPerTurn, isValidSkillTarget, migrateLegacySkills, initialSkillUses, swapBudget,
  setSkillLevel, readySkillIds,
} from '../src/game/skills.js';
import { makeTile } from '../src/game/board.js';
import { forecastTurn, tileBasePower } from '../src/game/combat.js';

const goodById = id => shop.shopCatalog().find(g => g.id === id);

/* ===== 1. Чистые правила (src/game/skills.js) ===== */

test('слоты и уровни: 4 слота, первый свободный, повторная покупка — уровень', () => {
  assert.equal(SKILL_SLOTS, 4);
  assert.equal(MAX_SKILL_SLOTS, 4);
  const meta = { skills: {} };
  assert.deepEqual(skillSlots(meta), [null, null, null, null], 'панель всегда 4 слота');
  assert.equal(firstFreeSkillSlot(meta), 0, 'первый свободный слот');
  assert.equal(skillLevel(meta, 'surge'), 0);
  assert.equal(skillAcquireState(meta, skillById('surge')).mode, 'new');

  // Заполняем слоты по одному: каждый новый навык — следующий слот
  for (const [i, id] of ['surge', 'mend', 'ward', 'aim'].entries()) {
    assert.equal(firstFreeSkillSlot(meta), i, `слот ${i} свободен`);
    assert.equal(setSkillLevel(meta, id, 1), 1);
  }
  assert.deepEqual(skillSlots(meta), ['surge', 'mend', 'ward', 'aim'], 'навыки по слотам');
  assert.equal(firstFreeSkillSlot(meta), -1, 'слотов больше нет');
  const blocked = skillAcquireState(meta, skillById('barrier'));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'no-slot', 'новый навык при полной панели не продаётся');
  assert.equal(setSkillLevel(meta, 'barrier', 1), 0, 'лишний навык не занимает слот даже при прямой записи');

  // Повторная покупка уже имеющегося навыка — уровень, слоты не меняются
  const up = skillAcquireState(meta, skillById('surge'));
  assert.equal(up.ok, true);
  assert.equal(up.mode, 'upgrade');
  assert.equal(up.level, 2);
  assert.equal(setSkillLevel(meta, 'surge', 2), 2);
  assert.deepEqual(skillSlots(meta), ['surge', 'mend', 'ward', 'aim'], 'уровень не занимает второй слот');
  assert.equal(skillLevel(meta, 'surge'), 2);
  // Максимум уровня
  assert.equal(setSkillLevel(meta, 'surge', 99), skillById('surge').costs.length, 'уровень не выше максимума');
  const maxed = skillAcquireState(meta, skillById('surge'));
  assert.equal(maxed.ok, false);
  assert.equal(maxed.reason, 'maxed');
});

test('заряды, перезарядка и лимит в ходу растут с уровнем', () => {
  const swap = skillById('swap');
  assert.equal(skillCharges(swap, 1), swap.uses);
  assert.ok(skillCharges(swap, 2) > skillCharges(swap, 1), 'уровень добавляет заряды');
  assert.equal(skillPerTurn(swap, 1), 1, 'обмен: 1 в ходу на 1 уровне (как старая перчатка)');
  assert.equal(skillPerTurn(swap, 2), 2, 'обмен: 2 в ходу на 2 уровне');
  assert.equal(skillPerTurn(skillById('surge'), 2), 0, 'у остальных навыков лимита в ходу нет');
  assert.ok(skillById('shuffle').cooldown >= 1, 'у перемешивания есть перезарядка в ходах');
  assert.ok(skillById('aim').cooldown >= 1, 'у прицела есть перезарядка в ходах');
  // Старый флаг true читается как 1 уровень
  assert.equal(skillLevel({ skills: { surge: true } }, 'surge'), 1);
  assert.deepEqual(initialSkillUses({ skills: { surge: true, aim: 2 } }), { surge: 1, aim: skillCharges(skillById('aim'), 2) });
  assert.equal(swapBudget({ skills: {} }), 0, 'без навыка обмена обменов нет');
  assert.equal(swapBudget({ skills: { swap: 2 } }), 2);
});

test('статусы навыка: ready / cooldown / disabled / targeting / empty', () => {
  const meta = { skills: { surge: 1, shuffle: 1, swap: 1 } };
  const base = () => ({
    phase: 'battle', gameOver: false, busy: false, skillTarget: null,
    skillUses: { surge: 1, shuffle: 2, swap: 4 }, skillCooldown: {}, swapsLeft: 1,
  });
  const status = (id, patch = {}) => skillStatus({ skill: skillById(id), meta, state: { ...base(), ...patch } });

  assert.equal(status('surge').status, 'ready');
  assert.equal(status('surge', { busy: true }).status, 'disabled', 'во время расчёта нельзя');
  assert.equal(status('surge', { busy: true }).reason, 'busy');
  assert.equal(status('surge', { gameOver: true }).status, 'disabled', 'после смерти нельзя');
  assert.equal(status('surge', { phase: 'shop' }).status, 'disabled', 'вне боя нельзя');
  assert.equal(status('surge', { skillUses: { surge: 0 } }).status, 'disabled', 'заряды кончились');
  assert.equal(status('surge', { skillUses: { surge: 0 } }).reason, 'no-charges');
  assert.equal(status('shuffle', { skillCooldown: { shuffle: 2 } }).status, 'cooldown');
  assert.equal(status('shuffle', { skillCooldown: { shuffle: 2 } }).cooldownLeft, 2);
  assert.equal(status('surge', { skillTarget: { id: 'surge', level: 1 } }).status, 'targeting');
  assert.equal(status('swap', { swapsLeft: 0 }).status, 'cooldown', 'лимит обменов в ходу исчерпан');
  assert.equal(status('swap', { swapsLeft: 0 }).reason, 'per-turn');
  assert.equal(status('swap').status, 'ready');
  assert.equal(status('swap').perTurnMax, 1);
  const empty = skillStatus({ skill: skillById('barrier'), meta, state: base() });
  assert.equal(empty.status, 'empty', 'некупленный навык — пустой слот');
  assert.equal(empty.owned, false);
  // Прогноз: готовые навыки видны по статусам
  const st = { ...base(), skillCooldown: { shuffle: 1 } };
  assert.deepEqual(readySkillIds(st, meta), ['surge', 'swap']);
});

test('допустимые цели: обмен — две разные плитки, прицел — боевая плитка верхнего ряда', () => {
  const grid = new Array(16).fill(null);
  for (let i = 0; i < 15; i++) grid[i] = makeTile(i === 4 ? 'shield' : 'sword', { upgrades: {}, meta: {} });
  const state = { grid };
  const swap = skillById('swap'), aim = skillById('aim');
  assert.equal(isValidSkillTarget(swap, state, 0), true, 'обмен: любая непустая плитка');
  assert.equal(isValidSkillTarget(swap, state, 15), false, 'обмен: пустую клетку не выбрать');
  assert.equal(isValidSkillTarget(swap, state, 4, 4), false, 'обмен: вторая плитка не та же самая');
  assert.equal(isValidSkillTarget(swap, state, 5, 4), true, 'обмен: другая плитка подходит');
  assert.equal(isValidSkillTarget(aim, state, 1), true, 'прицел: боевая плитка верхнего ряда');
  assert.equal(isValidSkillTarget(aim, state, 4), false, 'прицел: не верхний ряд');
  grid[2] = makeTile('shield', { upgrades: {}, meta: {} });
  assert.equal(isValidSkillTarget(aim, state, 2), false, 'прицел: не боевая плитка');
});

test('миграция: старый gauntlet → навык «Обмен», флаг true → 1 уровень, лишние отбрасываются', () => {
  const meta = { skills: { surge: true, nope: 1, ward: 99 }, itemLv: { gauntlet: 2, heart: 1 } };
  assert.equal(migrateLegacySkills(meta), true);
  assert.equal(meta.skills.surge, 1, 'флаг true стал уровнем 1');
  assert.equal(meta.skills.nope, undefined, 'неизвестный навык убран');
  assert.equal(meta.skills.ward, skillById('ward').costs.length, 'уровень ограничен максимумом');
  assert.equal(meta.skills.swap, 2, 'Перчатка вора ур.2 → навык «Обмен» ур.2');
  assert.equal(meta.itemLv.gauntlet, undefined, 'старый gauntlet убран из itemLv');
  assert.equal(meta.itemLv.heart, 1, 'остальные улучшения не тронуты');
  assert.equal(skillSlots(meta).filter(Boolean).length, 3);

  // Уже открытый обмен выше старой перчатки — уровень не понижается
  const meta2 = { skills: { swap: 3 }, itemLv: { gauntlet: 1 } };
  migrateLegacySkills(meta2);
  assert.equal(meta2.skills.swap, 3);
  assert.equal(meta2.itemLv.gauntlet, undefined);

  // Лишние навыки сверх 4 слотов отбрасываются (первые четыре остаются)
  const meta3 = { skills: { surge: 1, mend: 1, ward: 1, swap: 1, aim: 1 } };
  migrateLegacySkills(meta3);
  assert.deepEqual(Object.keys(meta3.skills), ['surge', 'mend', 'ward', 'swap']);
  assert.equal(migrateLegacySkills({ skills: {} }), false, 'чистый профиль не меняется');
});

/* ===== 2. Состояние: покупка, слоты, активация, цель, смерть, новый забег ===== */

installDomStub(); // чистый профиль: сохранения нет
hideOverlayElements(['mapOverlay', 'draftOverlay', 'pickOverlay', 'campfireOverlay',
  'deckOverlay', 'campaignOverlay', 'shopOverlay', 'resultOverlay']);
const state = await loadStateModule('skills1');
const st = () => state.gameState;
state.bindUI(); // клавиши 1–4 и Escape обрабатываются общим обработчиком

// Новая кампания = 3 жизни и чистый забег (изоляция сценариев).
async function freshRun() {
  state.startNewCampaign();
  assert.equal(st().phase, 'battle');
}

function offerOf(id) {
  return shop.offerFromGood(goodById(id), state.meta);
}

function shopWith(ids, gold = 500) {
  state.meta.gold = gold;
  state.openShop();
  assert.equal(st().phase, 'shop');
  st().shopOffers = ids.map(offerOf);
  return st().shopOffers;
}

function buyFirst(act = 1) {
  const o = st().shopOffers[0];
  const cost = shop.goodCost(o, o.lv, act);
  state.purchaseOffer(o, 0, o.lv, cost);
  return cost;
}

async function endTurnFixed() {
  const saved = Math.random;
  Math.random = () => 0.5;
  try { await state.endTurn(); } finally { Math.random = saved; }
}

// Манекен: верхний ряд — 4 меча; full — плюс 11 плиток в нижних рядах (одна пустая клетка).
function dummyBattle({ hp = 9999, atk = 0, full = false } = {}) {
  state.startBattle({ type: 'battle' });
  const s = st();
  s.enemy = { id: 'dummy', name: 'Манекен', icon: '🎯', hp, atk, reward: 10, trait: null, traitDesc: '', armor: 0 };
  s.enemyHp = hp; s.enemyMaxHp = hp; s.enemyAtk = atk;
  s.playerHp = 40; s.playerMaxHp = 40; s.block = 0; s.turn = 1;
  s.enemyStun = false; s.reflectNext = false; s.enemyAtkCut = 0;
  s.enemyPoison = { dmg: 0, turns: 0 }; s.enemyFrost = { amt: 0, turns: 0 }; s.playerPoison = { dmg: 0, turns: 0 };
  s.busy = false; s.gameOver = false;
  s.grid = new Array(16).fill(null);
  const ctx = { upgrades: {}, meta: state.meta };
  for (let c = 0; c < 4; c++) s.grid[c] = makeTile('sword', ctx);
  if (full) {
    const rest = ['shield', 'heal', 'shield', 'heal', 'runes', 'shield', 'heal', 'shield', 'heal', 'runes', 'shield'];
    rest.forEach((id, i) => { s.grid[4 + i] = makeTile(id, ctx); });
  }
  return s;
}

test('покупка занимает первый свободный слот, повторная — уровень, полная панель блокирует', async () => {
  await freshRun();
  for (const id of ['surge', 'mend', 'ward', 'aim']) {
    shopWith([id], 500);
    buyFirst();
  }
  assert.deepEqual(skillSlots(state.meta), ['surge', 'mend', 'ward', 'aim'], 'первые 4 покупки — 4 слота');
  assert.equal(state.meta.skills.surge, 1);

  // 5-й навык при полной панели: золото не списано, купленные навыки на месте
  shopWith(['barrier'], 500);
  const goldBefore = state.meta.gold;
  buyFirst();
  assert.equal(state.meta.gold, goldBefore, 'золото не списано при полной панели');
  assert.equal(state.meta.skills.barrier, undefined, 'навык не вытеснил другой');
  assert.deepEqual(skillSlots(state.meta), ['surge', 'mend', 'ward', 'aim'], 'панель не изменилась');
  assert.ok(!state.meta.inventory.some(it => it.id === 'barrier'), 'в рюкзак не попал');

  // Повторная покупка имеющегося навыка — уровень в том же слоте
  shopWith(['surge'], 500);
  const upgradeCost = buyFirst();
  assert.equal(upgradeCost, skillById('surge').costs[1], 'цена 2 уровня');
  assert.equal(state.meta.skills.surge, 2, 'уровень навыка вырос');
  assert.deepEqual(skillSlots(state.meta), ['surge', 'mend', 'ward', 'aim'], 'слот тот же, копии нет');
  assert.equal(state.meta.inventory.filter(it => it.id === 'surge').length, 1, 'одна запись в рюкзаке');

  // Сверх максимума не продаётся и не покупается
  state.meta.skills.surge = skillById('surge').costs.length;
  shopWith(['surge'], 500);
  const goldMax = state.meta.gold;
  buyFirst();
  assert.equal(state.meta.gold, goldMax, 'золото не списано сверх максимума');
  assert.equal(state.meta.skills.surge, skillById('surge').costs.length, 'уровень не превышен');
});

test('активация: эффект, заряд за бой, запреты busy/вне боя/без заряда', async () => {
  await freshRun();
  shopWith(['surge'], 500); buyFirst();
  shopWith(['ward'], 500); buyFirst();
  let s = dummyBattle();
  assert.equal(s.skillUses.surge, 1, 'заряд на бой');
  assert.equal(s.skillUses.ward, 1);
  const movesBefore = s.movesLeft;
  state.useSkill('surge');
  assert.equal(s.movesLeft, movesBefore + 3, 'рывок дал +3 сдвига');
  assert.equal(s.skillUses.surge, 0, 'заряд израсходован');
  state.useSkill('surge');
  assert.equal(s.movesLeft, movesBefore + 3, 'без заряда навык не срабатывает');

  // busy / вне боя / gameOver — блокировка
  s.block = 0;
  s.busy = true;
  state.useSkill('ward');
  assert.equal(s.block, 0, 'во время расчёта хода навык не срабатывает');
  assert.equal(s.skillUses.ward, 1, 'заряд не потрачен');
  s.busy = false;
  s.phase = 'shop';
  state.useSkill('ward');
  assert.equal(s.block, 0, 'вне боя навык не срабатывает');
  s.phase = 'battle';
  s.gameOver = true;
  state.useSkill('ward');
  assert.equal(s.block, 0, 'после конца боя навык не срабатывает');
  s.gameOver = false;
  state.useSkill('ward');
  assert.equal(s.block, 4, 'стойка дала +4 блока');
  assert.equal(s.skillUses.ward, 0);

  // Новый бой — заряды восстановлены
  dummyBattle();
  assert.equal(st().skillUses.surge, 1, 'в новом бою заряд снова есть');
  assert.equal(st().skillUses.ward, 1);
});

test('перезарядка уменьшается в начале нового хода, а не в текущем', async () => {
  await freshRun();
  shopWith(['shuffle'], 500); buyFirst();
  const s = dummyBattle({ full: true });
  assert.equal(s.skillUses.shuffle, 2, 'заряды перемешивания на бой');
  const idsBefore = s.grid.filter(Boolean).map(t => t.id).sort().join(',');
  state.useSkill('shuffle');
  assert.equal(s.skillUses.shuffle, 1, 'заряд израсходован');
  assert.equal(s.skillCooldown.shuffle, skillById('shuffle').cooldown, 'перезарядка взведена');
  assert.equal(s.grid.filter(t => t === null).length, 1, 'одна пустая клетка');
  assert.equal(s.grid.filter(Boolean).map(t => t.id).sort().join(','), idsBefore, 'состав плиток тот же');
  // В этом же ходу повторно нельзя
  state.useSkill('shuffle');
  assert.equal(s.skillUses.shuffle, 1, 'перезарядка не дала применить навык дважды в ходу');
  await endTurnFixed();
  assert.equal(s.turn, 2);
  assert.equal(s.skillCooldown.shuffle, 1, 'новый ход уменьшил перезарядку до 1');
  state.useSkill('shuffle');
  assert.equal(s.skillUses.shuffle, 1, 'на 2-м ходу ещё рано');
  await endTurnFixed();
  assert.equal(s.skillCooldown.shuffle, undefined, 'перезарядка сгорела');
  state.useSkill('shuffle');
  assert.equal(s.skillUses.shuffle, 0, 'на 3-м ходу навык снова сработал');
  assert.equal(s.skillCooldown.shuffle, skillById('shuffle').cooldown, 'перезарядка снова взведена');
  // Новый бой — перезарядка с нуля, заряды полные
  dummyBattle({ full: true });
  assert.deepEqual(st().skillCooldown, {}, 'перезарядка сброшена');
  assert.equal(st().skillUses.shuffle, 2, 'заряды восстановлены');
});

test('Обмен: две плитки, лимит в ходу, запреты и Escape', async () => {
  await freshRun();
  shopWith(['swap'], 500); buyFirst();
  const s = dummyBattle({ full: true });
  assert.equal(s.swapsLeft, 1, 'обменов в ходу на 1 уровне');
  assert.equal(s.skillUses.swap, skillById('swap').uses, 'заряды обмена за бой');
  const a = s.grid[0], b = s.grid[4];

  // busy / после смерти — нельзя войти в режим выбора цели
  s.busy = true;
  state.useSkill('swap');
  assert.equal(s.skillTarget, null, 'во время расчёта хода обмен не включается');
  s.busy = false;
  s.gameOver = true;
  state.useSkill('swap');
  assert.equal(s.skillTarget, null, 'после конца боя обмен не включается');
  s.gameOver = false;

  // Вход в режим цели: заряд и обмен в ходу ещё не потрачены
  state.useSkill('swap');
  assert.deepEqual(s.skillTarget, { id: 'swap', level: 1 });
  assert.equal(s.swapMode, true, 'режим обмена включён');
  assert.equal(s.skillUses.swap, skillById('swap').uses, 'заряд не потрачен до выбора цели');

  // Пустая клетка не выбирается
  state.onTileClick(s.grid.indexOf(null));
  assert.equal(s.grid[0], a, 'плитки не тронуты');
  // Первая плитка → повторный клик снимает выбор → выбираем другую и меняем местами
  state.onTileClick(0);
  state.onTileClick(0);
  state.onTileClick(4);
  assert.equal(s.grid[0], a, 'после снятия выбора обмена не было');
  assert.equal(s.grid[4], b);
  state.onTileClick(0);
  assert.equal(s.grid[0], b, 'плитка с клетки 4 встала на 0');
  assert.equal(s.grid[4], a, 'плитка с клетки 0 встала на 4');
  assert.equal(s.swapsLeft, 0, 'лимит обмена в ходу израсходован');
  assert.equal(s.skillUses.swap, skillById('swap').uses - 1, 'заряд за бой израсходован');
  assert.equal(s.skillTarget, null, 'лимит хода исчерпан — режим цели закрыт');

  // В этом же ходу обменов больше нет
  state.useSkill('swap');
  assert.equal(s.skillTarget, null, 'лимит хода не даёт снова включить цель');
  assert.equal(s.skillUses.swap, skillById('swap').uses - 1, 'заряд не потрачен');

  // Новый ход — обмены в ходу восстановлены
  await endTurnFixed();
  assert.equal(s.swapsLeft, 1, 'обмены в ходу восстановлены');
  state.useSkill('swap');
  assert.equal(s.skillTarget && s.skillTarget.id, 'swap', 'режим цели снова доступен');

  // Escape отменяет выбор цели и не тратит заряд/обмен
  const usesBefore = s.skillUses.swap;
  const esc = dispatchDocumentEvent('keydown', { key: 'Escape' });
  assert.equal(esc.defaultPrevented, true, 'Escape обработан');
  assert.equal(s.skillTarget, null, 'Escape отменил выбор цели');
  assert.equal(s.skillUses.swap, usesBefore, 'заряд не потрачен');
  assert.equal(s.swapsLeft, 1, 'обмен в ходу не потрачен');

  // Повторный клик по тому же навыку — тоже отмена
  state.useSkill('swap');
  assert.equal(s.skillTarget && s.skillTarget.id, 'swap');
  state.useSkill('swap');
  assert.equal(s.skillTarget, null, 'повторный клик по навыку отменил режим');
  assert.equal(s.skillUses.swap, usesBefore);
});

const render = await import('../src/ui/render.js');

test('Прицел: цель — боевая плитка верхнего ряда, бонус в прогнозе и расход после хода', async () => {
  await freshRun();
  shopWith(['aim'], 500); buyFirst();
  const s = dummyBattle();
  const swordPower = s.grid[0].power;
  state.useSkill('aim');
  assert.deepEqual(s.skillTarget, { id: 'aim', level: 1 });
  assert.equal(s.skillUses.aim, 1, 'заряд ждёт выбора цели');
  // Недопустимая цель (нижний ряд) — навык не применён
  s.grid[5] = makeTile('sword', { upgrades: {}, meta: state.meta });
  state.onTileClick(5);
  assert.equal(s.skillTarget && s.skillTarget.id, 'aim', 'режим цели сохранился');
  assert.equal(s.skillUses.aim, 1, 'заряд не потрачен');
  assert.equal(s.grid[5].aimBonus || 0, 0, 'нижняя плитка не усилена');
  // Допустимая цель — боевая плитка верхнего ряда
  const forecastBefore = forecastTurn(s, state.meta);
  state.onTileClick(0);
  assert.equal(s.grid[0].aimBonus, SKILL_AIM_BONUS, 'выбранная плитка усилена');
  assert.equal(s.skillTarget, null, 'режим цели закрыт');
  assert.equal(s.skillUses.aim, 0, 'заряд израсходован');
  assert.equal(s.skillCooldown.aim, skillById('aim').cooldown, 'перезарядка взведена');
  assert.equal(tileBasePower(s.grid, 0, s.grid[0], 40, 40), swordPower + SKILL_AIM_BONUS, 'сила плитки с прицелом');
  const forecastAfter = forecastTurn(s, state.meta);
  assert.equal(forecastAfter.tiles[0].aimBonus, SKILL_AIM_BONUS, 'прогноз видит бонус прицела');
  assert.equal(forecastAfter.tiles[0].effective, forecastBefore.tiles[0].effective + SKILL_AIM_BONUS,
    'ожидаемый урон вырос на бонус прицела');
  // Бонус действует только до конца хода
  await endTurnFixed();
  assert.ok(s.grid.every(t => !t || !t.aimBonus), 'после конца хода прицел снят');
});

test('прогноз: неактивированный навык явно не входит в прогноз, применённый — входит', async () => {
  await freshRun();
  shopWith(['barrier'], 500); buyFirst();
  const s = dummyBattle();
  assert.match(render.previewTipHtml(), /не входят в прогноз/, 'прогноз честно говорит о неактивированных навыках');
  state.useSkill('barrier');
  assert.equal(s.block, SKILL_BARRIER_BLOCK, 'аварийный щит дал блок');
  assert.doesNotMatch(render.previewTipHtml(), /не входят в прогноз/, 'применённый навык уже в прогнозе');
});

test('смерть и продолжение боя: режим цели сброшен, навыки и слоты при герое', async () => {
  await freshRun();
  for (const id of ['surge', 'swap', 'aim', 'barrier']) {
    shopWith([id], 500); buyFirst();
  }
  const s = dummyBattle({ full: true });
  state.useSkill('swap');
  assert.equal(s.skillTarget && s.skillTarget.id, 'swap');
  state.defeat('тест: смерть');
  assert.equal(s.phase, 'gameover');
  assert.equal(s.skillTarget, null, 'смерть отменяет режим цели');
  assert.equal(s.swapMode, false);
  const blockBefore = s.block;
  state.useSkill('barrier');
  assert.equal(s.block, blockBefore, 'после смерти навыки не работают');
  assert.equal(state.campaign.lives, 2, 'жизнь кампании списана');
  state.resultAction(); // «Продолжить — бой заново»
  const fresh = st();
  assert.equal(fresh.phase, 'battle', 'бой начат заново');
  assert.equal(fresh.enemy, s.enemy, 'враг — тот самый, от которого погибли');
  assert.deepEqual(state.meta.skills, { surge: 1, swap: 1, aim: 1, barrier: 1 }, 'навыки при герое');
  assert.deepEqual(skillSlots(state.meta), ['surge', 'swap', 'aim', 'barrier'], 'слоты при герое');
  assert.equal(Object.keys(fresh.skillUses).length, 4, 'заряды всех навыков восстановлены на бой');
  assert.deepEqual(fresh.skillCooldown, {}, 'перезарядки нет');
  assert.equal(fresh.skillTarget, null);
  assert.ok(fresh.swapsLeft >= 1, '«Обмен» снова даёт обмены в ходу');
  assert.equal(state.runStats.lifeSpent, false, 'следующая смерть снова спишет жизнь');
});

test('панель: 4 слота со статусами, клавиши 1–4, модальные окна и поля ввода', async () => {
  await freshRun();
  for (const id of ['surge', 'shuffle', 'swap']) {
    shopWith([id], 500); buyFirst();
  }
  const s = dummyBattle({ full: true });
  const barHtml = () => document.getElementById('skillBar').innerHTML;

  let html = barHtml();
  assert.equal((html.match(/class="skill-slot/g) || []).length, 4, 'на панели всегда 4 слота');
  assert.ok(html.includes('skill-ready'), 'готовые навыки видны');
  assert.ok(html.includes('skill-empty'), 'свободный 4-й слот на экране');
  assert.ok(html.includes('data-skill="surge"') && html.includes('data-skill="swap"'));
  assert.ok(html.includes('aria-label='), 'у кнопок есть подсказки (aria-label)');
  // Подсказка навыка теперь всплывает при наведении (пергамент #skillTip), строки под панелью нет
  assert.ok(document.getElementById('skillTip'), 'тултип навыков на месте');

  // Клавиша 1 — применяет навык первого слота (Рывок)
  const movesBefore = s.movesLeft;
  dispatchDocumentEvent('keydown', { key: '1' });
  assert.equal(s.movesLeft, movesBefore + 3, 'клавиша 1 применила Рывок');
  assert.equal(s.skillUses.surge, 0);

  // Клавиша 2 — перемешивание: взводит перезарядку и показывает статус cooldown
  dispatchDocumentEvent('keydown', { key: '2' });
  assert.equal(s.skillCooldown.shuffle, skillById('shuffle').cooldown);
  assert.equal(s.skillUses.shuffle, 1);
  assert.ok(barHtml().includes('skill-cooldown'), 'перезарядка видна на панели');

  // Клавиша 3 — обмен: режим выбора цели виден (targeting) и подсвечивает плитки
  dispatchDocumentEvent('keydown', { key: '3' });
  assert.equal(s.skillTarget && s.skillTarget.id, 'swap');
  assert.ok(barHtml().includes('skill-targeting'), 'режим выбора цели виден на панели');
  const board = document.getElementById('board');
  const targetTiles = board.children.filter(el => el.classList.contains('skill-target'));
  assert.equal(targetTiles.length, 15, 'подсвечены все плитки, доступные для обмена');

  // Escape снимает режим цели
  dispatchDocumentEvent('keydown', { key: 'Escape' });
  assert.equal(s.skillTarget, null);
  assert.ok(!barHtml().includes('skill-targeting'), 'подсветка режима цели снята');
  const afterCancel = document.getElementById('board').children.filter(el => el.classList.contains('skill-target'));
  assert.equal(afterCancel.length, 0, 'плитки больше не подсвечены');

  // Слот 4 пуст — клавиша ничего не делает
  const movesBefore4 = s.movesLeft;
  dispatchDocumentEvent('keydown', { key: '4' });
  assert.equal(s.movesLeft, movesBefore4, 'пустой слот не срабатывает');

  // Модальное окно (просмотр колоды) поверх боя: клавиши навыков не применяются
  const deckOv = document.getElementById('deckOverlay');
  deckOv.classList.remove('hidden');
  s.skillUses.surge = 1; // дадим заряд, чтобы проверить именно блокировку вводом
  const movesInModal = s.movesLeft;
  dispatchDocumentEvent('keydown', { key: '1' });
  assert.equal(s.movesLeft, movesInModal, 'в модальном окне клавиша 1 не применяет навык');
  assert.equal(s.skillUses.surge, 1, 'заряд не потрачен');
  deckOv.classList.add('hidden');

  // Поле ввода: цифра не перехватывается
  const movesInInput = s.movesLeft;
  dispatchDocumentEvent('keydown', { key: '1', target: { tagName: 'INPUT', closest: () => null } });
  assert.equal(s.movesLeft, movesInInput, 'в поле ввода клавиша не перехватывается');
  assert.equal(s.skillUses.surge, 1, 'заряд в поле ввода не потрачен');
});

test('лавка: навык при полной панели заблокирован и объясняет причину', async () => {
  await freshRun();
  for (const id of ['surge', 'mend', 'ward', 'aim']) {
    shopWith([id], 500); buyFirst();
  }
  shopWith(['barrier'], 500);
  st().shopOffers = [offerOf('barrier')];
  render.renderShop(); // карточка товара: полная панель блокирует покупку
  const box = document.getElementById('shopOffers');
  assert.equal(box.children.length, 1);
  const btn = box.children[0];
  assert.equal(btn.disabled, true, 'кнопка покупки 5-го навыка заблокирована');
  assert.match(btn.title, /слота навыков заняты/, 'подсказка объясняет причину');
  // А уже открытый навык в лавке доступен как улучшение уровня
  st().shopOffers = [offerOf('surge')];
  render.renderShop();
  const upBtn = box.children[0];
  assert.equal(upBtn.disabled, false, 'уровень имеющегося навыка можно купить');
  assert.match(upBtn.innerHTML, /ур\. 2\/2/, 'на карточке указан следующий уровень');
});

test('старый gauntlet в профиле забега мигрирует в навык «Обмен» к новому бою', async () => {
  await freshRun();
  state.meta.itemLv.gauntlet = 2; // как в старом профиле/сохранении до этапа навыков
  assert.equal(state.meta.itemLv.gauntlet, 2);
  const s = dummyBattle({ full: true });
  assert.equal(state.meta.itemLv.gauntlet, undefined, 'старая перчатка убрана из itemLv');
  assert.equal(state.meta.skills.swap, 2, 'навык «Обмен» уровня 2');
  assert.equal(s.swapsLeft, 2, 'обменов в ходу — как у перчатки ур.2');
  assert.equal(s.skillUses.swap, skillCharges(skillById('swap'), 2), 'заряды за бой по уровню');
  assert.equal(skillSlots(state.meta)[0], 'swap', 'навык занял первый слот');
  // Совместимость: старый вызов setSwapMode включает режим цели навыка «Обмен»
  state.setSwapMode(true);
  assert.equal(s.skillTarget && s.skillTarget.id, 'swap');
  state.setSwapMode(false);
  assert.equal(s.skillTarget, null);
});

test('модуль навыков остаётся без DOM: правила не импортируют render/state', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, '..');
  for (const rel of ['src/game/skills.js', 'src/data/skills.js']) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(!/from\s+['"][^'"]*state\.js['"]/.test(src), `${rel}: без импорта state.js`);
    assert.ok(!/from\s+['"][^'"]*render\.js['"]/.test(src), `${rel}: без импорта render.js`);
    assert.ok(!/document\.|window\./.test(src), `${rel}: без DOM`);
  }
  // Каталог навыков не тянет игровые модули (data → только data)
  const dataSkills = fs.readFileSync(path.join(root, 'src/data/skills.js'), 'utf8');
  assert.ok(!/from\s+['"]\.\.\/game\//.test(dataSkills), 'data/skills.js не импортирует game/');
  // Все товары-навыки ссылаются на каталог
  for (const good of shop.skillGoods()) {
    assert.ok(skillById(good.id), `${good.id}: товар ссылается на каталог навыков`);
    assert.equal(good.group, 'skill');
    assert.equal(good.unique, true);
    assert.ok(good.maxLv >= 1);
  }
  assert.equal(shop.shopCatalog().length, SHOP_GOODS.length + SKILLS.length);
});






