// Автотесты прогноза хода (forecastTurn) — сверка с реальным порядком endTurn() в state.js.
// Запуск: node tests/forecast.test.mjs   (или node --test tests/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { TILES_DEF } from '../src/data/items.js';
import { ENEMIES } from '../src/data/enemies.js';
import { buildDeck, makeTile } from '../src/game/board.js';
import { forecastTurn } from '../src/game/combat.js';

const META = { itemLv: {}, rareBought: {} };
const TILE_CTX = { upgrades: {}, meta: { rareBought: {} } };

function tile(spec) {
  const [id, upgrades] = Array.isArray(spec) ? spec : [spec, {}];
  return makeTile(id, { upgrades: upgrades || {}, meta: { rareBought: {} } });
}
// Верхний ряд: массив из 4 спецификаций (id или [id, upgrades] или null); below — { индекс: спецификация }
function gridOf(top = [], below = {}) {
  const grid = new Array(16).fill(null);
  for (let col = 0; col < 4; col++) if (top[col]) grid[col] = tile(top[col]);
  for (const [idx, spec] of Object.entries(below)) grid[Number(idx)] = tile(spec);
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
    nextMovePenalty: o.nextMovePenalty ?? 0,
    playerHp: o.playerHp ?? 40,
    playerMaxHp: o.playerMaxHp ?? 40,
    turn: o.turn ?? 1,
  };
}
function assertClose(actual, expected, msg, eps = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= eps, `${msg}: получено ${actual}, ожидалось ${expected}`);
}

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

test('Смерть врага в столбце 0: остальные плитки, яд и атака не учитываются', () => {
  const st = stateOf({ grid: gridOf(['sword', 'heal', 'shield', 'chest']), enemyHp: 2, playerHp: 20 });
  const f = forecastTurn(st, META);
  assertClose(f.totals.damage.expected, 4 * 0.85 + 8 * 0.15, 'урон меча с критом');
  assert.equal(f.totals.heal, 0, 'лечение после победы не срабатывает');
  assert.equal(f.totals.block, 0, 'щит после победы не срабатывает');
  assert.equal(f.totals.gold, 0, 'сундук после победы не срабатывает');
  assert.equal(f.totals.incomingLoss, 0, 'враг мёртв — входящего урона нет');
  assert.equal(f.tiles[1].skipped, true);
  assert.equal(f.tiles[1].executedChance, 0);
  assert.equal(f.flags.definitelyDeadBeforeAttack, true);
  assert.equal(f.flags.mayDieBeforeAttack, false);
  assert.equal(f.flags.playerDefeatedBeforeAttack, false);
  assert.equal(f.enemyAttack.type, 'dead');
});

test('Враг выживает: порядок «удар → лечение/блок → атака врага» учитывается', () => {
  const st = stateOf({ grid: gridOf(['sword', 'heal', 'shield', 'chest']), enemyHp: 100, playerHp: 20 });
  const f = forecastTurn(st, META);
  assertClose(f.totals.damage.expected, 4.6, 'урон меча');
  assert.equal(f.totals.heal, 4, 'лечение 4 HP (лимит не достигнут)');
  assert.equal(f.totals.block, 3, 'блок +3');
  assert.equal(f.totals.gold, 4, 'золото +4');
  assert.equal(f.enemyAttack.type, 'attack');
  assert.equal(f.enemyAttack.attackBlocked, 3);
  assert.equal(f.enemyAttack.attackHpLoss, 2);
  assert.equal(f.enemyAttack.blockAfter, 0);
  assertClose(f.totals.incomingLoss, 2, 'входящий урон после блока');
  assertClose(f.totals.playerHpAfter, 20 + 4 - 2, 'HP после хода');
  assert.equal(f.statuses.block, 0);
});

test('Вероятностная смерть: частичный шанс исполнения следующих плиток и атаки', () => {
  // Кинжал: 2 урона (85%) или 4 (15% крит). Враг с 4 HP: крит убивает, обычный удар — нет.
  const st = stateOf({ grid: gridOf(['dagger', 'heal']), enemyHp: 4, playerHp: 20 });
  const f = forecastTurn(st, META);
  assert.equal(f.flags.definitelyDeadBeforeAttack, false);
  assert.equal(f.flags.mayDieBeforeAttack, true);
  assertClose(f.tiles[1].executedChance, 0.85, 'шанс, что враг переживёт кинжал');
  assertClose(f.totals.heal, 4 * 0.85, 'лечение взвешено по шансу исполнения');
  assertClose(f.totals.damage.expected, 3 * 0.85 + 6 * 0.15, 'урон кинжала');
  assertClose(f.enemyAttack.hpLoss, 5 * 0.85, 'атака врага только если он пережил ход');
  assertClose(f.totals.incomingLoss, 5 * 0.85, 'входящий урон взвешен по выживанию врага');
});

test('Арбалет: второй выстрел не бьёт, если первый убил врага', () => {
  const dead = forecastTurn(stateOf({ grid: gridOf(['xbow']), enemyHp: 2 }), META);
  assertClose(dead.totals.damage.expected, 2 * 0.85 + 4 * 0.15, 'только первый выстрел');
  assert.equal(dead.flags.definitelyDeadBeforeAttack, true);
  assert.equal(dead.enemyAttack.type, 'dead');
  // Враг с 100 HP: оба выстрела независимы
  const alive = forecastTurn(stateOf({ grid: gridOf(['xbow']), enemyHp: 100 }), META);
  const single = 2 * 0.85 + 4 * 0.15;
  assertClose(alive.totals.damage.expected, single * 2, 'оба выстрела');
  assert.equal(alive.enemyAttack.type, 'attack');
});

test('Яд: не тикает после смертельного удара; тикает и добивает, если враг жив', () => {
  const dead = forecastTurn(stateOf({
    grid: gridOf(['sword']), enemyHp: 2, enemyPoison: { dmg: 5, turns: 3 },
  }), META);
  assert.equal(dead.poisonTick, null, 'после победы яд не тикает');
  assertClose(dead.totals.damage.expected, 4.6, 'только урон меча');
  assert.equal(dead.statuses.enemyPoison.turns, 3, 'срок яда не тронут: враг уже мёртв');
  assert.equal(dead.enemyAttack.type, 'dead');

  const tickKills = forecastTurn(stateOf({
    grid: gridOf(['dagger']), enemyHp: 5, enemyPoison: { dmg: 3, turns: 2 },
  }), META);
  assert.ok(tickKills.poisonTick, 'яд тикает');
  assert.equal(tickKills.poisonTick.turnsBefore, 2);
  assertClose(tickKills.totals.damage.expected, 3 * 0.85 + 6 * 0.15 + 3 * 0.85, 'урон кинжала + тик яда (тик только если враг жив)');
  assert.equal(tickKills.statuses.enemyPoison.turns, 1);
  assert.equal(tickKills.flags.definitelyDeadBeforeAttack, true, 'яд добивает врага до его атаки');
  assert.equal(tickKills.enemyAttack.type, 'dead');
  assert.equal(tickKills.totals.incomingLoss, 0);
});

test('Бомба: победа врага приоритетнее гибели игрока; самоурон не идёт, если бомба не сработала', () => {
  const both = forecastTurn(stateOf({ grid: gridOf(['bomb']), enemyHp: 3, playerHp: 2 }), META);
  assertClose(both.totals.damage.expected, 8 * 0.85 + 16 * 0.15, 'урон бомбы с критом');
  assert.equal(both.totals.selfDamage, 2, 'самоурон ограничен текущим HP');
  assert.equal(both.enemyAttack.type, 'dead', 'враг мёртв → победа, не поражение');
  assert.equal(both.flags.playerDefeatedBeforeAttack, false);
  assertClose(both.totals.incomingLoss, 2, 'только самоурон бомбы');

  const skipped = forecastTurn(stateOf({
    grid: gridOf([['sword', { sword: 7 }], 'bomb']), enemyHp: 5,
  }), META);
  assert.equal(skipped.tiles[1].skipped, true);
  assert.equal(skipped.totals.selfDamage, 0, 'бомба после победы не взрывается');
  assertClose(skipped.totals.damage.expected, 11 * 0.85 + 22 * 0.15, 'только меч (меч 4 + заточка 7)');
  assert.equal(skipped.enemyAttack.type, 'dead');
});

test('Сеть и Зеркало: шансы и взвешенный входящий урон', () => {
  const web = forecastTurn(stateOf({ grid: gridOf(['web']), enemyHp: 100, enemyAtk: 5, playerHp: 40 }), META);
  assertClose(web.enemyAttack.stunChance, 0.4, 'шанс оглушения');
  assertClose(web.enemyAttack.attackChance, 0.6, 'шанс атаки');
  assert.equal(web.enemyAttack.attackHpLoss, 5);
  assertClose(web.enemyAttack.hpLoss, 3, 'ожидаемый урон = 5 × 0.6');
  assertClose(web.totals.incomingLoss, 3);
  assertClose(web.totals.playerHpAfter, 37);
  assert.equal(web.enemyAttack.type, 'mixed');

  const mirror = forecastTurn(stateOf({ grid: gridOf(['mirror']), enemyHp: 100, enemyAtk: 5 }), META);
  assertClose(mirror.enemyAttack.reflectChance, 0.4);
  assert.ok(mirror.enemyAttack.reflect, 'отражение рассчитано');
  assertClose(mirror.enemyAttack.reflect.expected, 5, 'отражённый удар = атака врага');
  assertClose(mirror.totals.damage.expected, 0.4 * 5, 'ожидаемый урон от отражения');
  assertClose(mirror.totals.incomingLoss, 5 * 0.6, 'игрок получает урон только без отражения');
  assert.equal(mirror.statuses.reflectNext, false);

  const mirrored = forecastTurn(stateOf({
    grid: gridOf(['mirror'], { 4: 'totem' }), enemyHp: 100, enemyAtk: 5,
  }), META);
  assert.equal(mirrored.tiles[0].effective, 4, '↑+4 под зеркалом');
  assertClose(mirrored.enemyAttack.reflectBonus, 4, '↑+ под зеркалом (условно на успех)');
  assertClose(mirrored.enemyAttack.reflect.expected, 9, 'отражение = атака врага + ↑+4');
  assertClose(mirrored.totals.damage.expected, 0.4 * 9);

  // Перенесённое Зеркало: отражает гарантированно, а ↑+ добавляется лишь при успехе зеркала (40%)
  const carriedMirror = forecastTurn(stateOf({
    reflectNext: true, grid: gridOf(['mirror'], { 4: 'totem' }), enemyHp: 100, enemyAtk: 5,
  }), META);
  assertClose(carriedMirror.enemyAttack.reflectBonus, 1.6, 'ожидаемый ↑+ = 0.4 × 4');
  assertClose(carriedMirror.totals.damage.expected, 5 + 1.6, 'отражение 5 + ожидаемый ↑+');
  assertClose(carriedMirror.totals.incomingLoss, 0, 'перенесённое зеркало не бьёт по игроку');

  // Перенесённое Зеркало + Сеть: при оглушении (40%) зеркало сохраняется на следующий ход
  const carriedWeb = forecastTurn(stateOf({
    reflectNext: true, grid: gridOf(['web']), enemyHp: 100, enemyAtk: 5,
  }), META);
  assert.equal(carriedWeb.statuses.reflectNext, false, 'не гарантировано');
  assertClose(carriedWeb.statuses.reflectNextChance, 0.4, 'шанс переноса = шанс оглушения');
  assertClose(carriedWeb.totals.incomingLoss, 0, 'атака врага не проходит');

  const carried = forecastTurn(stateOf({ enemyStun: true, enemyHp: 100, enemyAtk: 5 }), META);
  assert.equal(carried.enemyAttack.type, 'stun');
  assert.equal(carried.enemyAttack.stunChance, 1);
  assert.equal(carried.totals.incomingLoss, 0);
  assert.equal(carried.statuses.enemyStun, false, 'оглушение тратится');
});

test('Обморожение режет атаку врага, но оставляет минимум 1', () => {
  const f = forecastTurn(stateOf({
    enemyAtk: 3, enemyFrost: { amt: 4, turns: 2 }, enemyHp: 100,
  }), META);
  assert.equal(f.enemyAttack.frostCut, 2);
  assert.equal(f.enemyAttack.afterFrost, 1);
  assertClose(f.totals.incomingLoss, 1, 'атака 1');
  assert.equal(f.statuses.enemyFrost.turns, 1, 'обморожение тает после хода врага');
  assert.equal(f.statuses.enemyFrost.amt, 4);
});

test('Броня и крит: голем, молот, Меткость', () => {
  const golem = { id: 'golem', name: 'Голем', trait: 'armor', armor: 3 };
  const fire = forecastTurn(stateOf({ grid: gridOf(['fire']), enemy: golem, enemyHp: 100 }), META);
  assertClose(fire.totals.damage.expected, 0.85 * 1 + 0.05 * 5 + 0.05 * 9 + 0.05 * 13, 'огонь по броне');
  const hammer = forecastTurn(stateOf({ grid: gridOf(['hammer']), enemy: golem, enemyHp: 100 }), META);
  assertClose(hammer.totals.damage.expected, 0.85 * 4 + 0.15 * 8, 'молот игнорирует броню');
  const customMeta = { itemLv: { crit: 4 }, rareBought: {} }; // +20% крита → 35%
  const crit = forecastTurn(stateOf({ grid: gridOf(['sword']), enemyHp: 100 }), customMeta);
  assertClose(crit.totals.damage.expected, 4 * 0.65 + 8 * 0.35, 'шанс крита из Меткости');
});

test('Призрак: уклон 30% режет урон, но Жало всё равно вешает яд', () => {
  const ghost = { id: 'ghost', name: 'Призрак', trait: 'phase' };
  const f = forecastTurn(stateOf({ grid: gridOf(['sting']), enemy: ghost, enemyHp: 100 }), META);
  assertClose(f.totals.damage.expected, 0.7 * 3.45 + 0.7 * 2, 'урон Жала + тик яда с уклоном');
  assert.ok(f.poisonTick, 'яд тикает');
  assertClose(f.poisonTick.expected, 0.7 * 2, 'тик яда тоже может быть уклонившимся');
  assert.deepEqual(f.statuses.enemyPoison, { dmg: 2, turns: 1 });
  assertClose(f.totals.incomingLoss, 5, 'атака призрака');
});

test('Паук: яд на игроке тикает в тот же ход; Травы снимают яд', () => {
  const spider = { id: 'spider', name: 'Паук', trait: 'venom' };
  const f = forecastTurn(stateOf({ enemy: spider, enemyAtk: 4, playerHp: 40 }), META);
  assert.equal(f.enemyAttack.venom, true);
  assert.ok(f.playerPoisonTick, 'яд на игроке тикает');
  assert.equal(f.playerPoisonTick.dmg, 2);
  assertClose(f.playerPoisonTick.hpLoss, 2);
  assertClose(f.totals.incomingLoss, 4 + 2, 'удар + яд');
  assertClose(f.totals.playerHpAfter, 34);
  assert.equal(f.statuses.playerPoison.turns, 1);

  // Травы снимают старый яд; но паук в этом же ходу вешает новый (2/2), и он тикает сразу
  const withHerbVsSpider = forecastTurn(stateOf({
    enemy: spider, enemyAtk: 4, playerHp: 30, grid: gridOf(['herb']),
    playerPoison: { dmg: 3, turns: 3 },
  }), META);
  assert.equal(withHerbVsSpider.tiles[0].cleansed, true, 'Травы снимают яд');
  assert.equal(withHerbVsSpider.playerPoisonTick.dmg, 2, 'тикает уже новый яд паука');
  assert.equal(withHerbVsSpider.playerPoisonTick.turnsBefore, 2);
  assert.equal(withHerbVsSpider.statuses.playerPoison.turns, 1);

  // Против обычного врага снятый яд не тикает вовсе
  const withHerb = forecastTurn(stateOf({
    enemyAtk: 4, playerHp: 30, grid: gridOf(['herb']),
    playerPoison: { dmg: 3, turns: 3 },
  }), META);
  assert.equal(withHerb.tiles[0].cleansed, true, 'Травы снимают яд');
  assert.equal(withHerb.playerPoisonTick, null, 'снятый яд не тикает');
  assert.equal(withHerb.statuses.playerPoison.turns, 0);
});

test('Регенерация и сглаз: только если враг пережил ход; сглаз на 4-м ходу', () => {
  const zombie = { id: 'zombie', name: 'Зомби', trait: 'regen' };
  const necro = { id: 'necro', name: 'Некромант', trait: 'hex' };
  const deadZ = forecastTurn(stateOf({ grid: gridOf(['sword']), enemy: zombie, enemyHp: 2 }), META);
  assert.equal(deadZ.enemyAttack.regen, false);
  const aliveZ = forecastTurn(stateOf({ grid: gridOf(['sword']), enemy: zombie, enemyHp: 100 }), META);
  assert.equal(aliveZ.enemyAttack.regen, true);

  const deadN = forecastTurn(stateOf({ grid: gridOf(['sword']), enemy: necro, enemyHp: 2, turn: 4 }), META);
  assert.equal(deadN.enemyAttack.hex, false);
  assert.equal(deadN.statuses.nextMovePenalty, 0);
  const aliveN = forecastTurn(stateOf({ enemy: necro, enemyHp: 100, turn: 4 }), META);
  assert.equal(aliveN.enemyAttack.hex, true);
  assert.equal(aliveN.statuses.nextMovePenalty, 2);
  const turn3 = forecastTurn(stateOf({ enemy: necro, enemyHp: 100, turn: 3 }), META);
  assert.equal(turn3.enemyAttack.hex, false);
});

test('Случайные состояния (2000 прогнозов): нет NaN, отрицательных значений и противоречий', () => {
  const rng = mulberry32(31337);
  const enemies = [{ id: 'dummy', name: 'Манекен', trait: null, armor: 0 }, ...ENEMIES];
  for (let i = 0; i < 2000; i++) {
    const enemy = enemies[Math.floor(rng() * enemies.length)];
    const deck = buildDeck({ random: rng });
    const cells = deck.ids.map(id => makeTile(id, TILE_CTX));
    cells.push(null);
    for (let k = cells.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      [cells[k], cells[j]] = [cells[j], cells[k]];
    }
    const hpMax = 40 + Math.floor(rng() * 30);
    const st = stateOf({
      grid: cells,
      enemy,
      enemyHp: 1 + Math.floor(rng() * 150),
      enemyAtk: Math.floor(rng() * 13),
      block: Math.floor(rng() * 10),
      enemyPoison: { dmg: Math.floor(rng() * 6), turns: Math.floor(rng() * 5) },
      enemyFrost: { amt: Math.floor(rng() * 5), turns: Math.floor(rng() * 4) },
      playerPoison: { dmg: Math.floor(rng() * 4), turns: Math.floor(rng() * 4) },
      enemyStun: rng() < 0.2,
      reflectNext: rng() < 0.2,
      playerHp: 1 + Math.floor(rng() * hpMax),
      playerMaxHp: hpMax,
      turn: 1 + Math.floor(rng() * 8),
    });
    const f = forecastTurn(st, META);
    const nums = [
      f.totals.damage.expected, f.totals.damage.min, f.totals.damage.max,
      f.totals.directDamage.expected, f.totals.heal, f.totals.block, f.totals.selfDamage,
      f.totals.incomingLoss, f.totals.gold, f.totals.playerHpStart, f.totals.playerHpAfter,
      f.totals.playerMaxHp, f.enemyAttack.hpLoss, f.enemyAttack.blocked,
      f.statuses.block, f.statuses.enemyPoison.dmg, f.statuses.enemyPoison.turns,
      f.statuses.enemyFrost.amt, f.statuses.enemyFrost.turns,
      f.statuses.playerPoison.dmg, f.statuses.playerPoison.turns, f.statuses.nextMovePenalty,
    ];
    for (const v of nums) assert.ok(Number.isFinite(v), `не число: ${v}`);
    assert.ok(f.totals.damage.expected >= 0);
    assert.ok(f.totals.heal >= 0 && f.totals.block >= 0 && f.totals.selfDamage >= 0);
    assert.ok(f.totals.incomingLoss >= 0);
    assert.ok(f.totals.playerHpAfter >= -1e-9, `HP после хода не может быть отрицательным: ${f.totals.playerHpAfter}`);
    assert.ok(f.statuses.block >= 0);
    assert.ok(f.statuses.enemyPoison.turns >= 0);
    assert.ok(f.statuses.playerPoison.turns >= 0);
    assert.ok(f.statuses.enemyFrost.turns >= 0);
    assert.ok(f.totals.damage.min <= f.totals.damage.expected + 1e-9);
    assert.ok(f.totals.damage.expected <= f.totals.damage.max + 1e-9);
    assert.equal(f.tiles.length, 4);
    if (f.flags.definitelyDeadBeforeAttack) assertClose(f.totals.incomingLoss, f.totals.selfDamage, 'мёртвый враг не бьёт');
    if (f.poisonTick) assert.ok(f.poisonTick.chance > 0 && f.poisonTick.chance <= 1);
    if (f.playerPoisonTick) assert.ok(f.playerPoisonTick.chance > 0 && f.playerPoisonTick.chance <= 1);
  }
});

test('Все плитки TILES_DEF против всех врагов: прогноз считается без ошибок', () => {
  for (const def of TILES_DEF) {
    for (const enemy of [{ id: 'dummy', trait: null, armor: 0 }, ...ENEMIES]) {
      const st = stateOf({
        grid: gridOf([def.id], { 4: 'runes', 8: 'power' }),
        enemy, enemyHp: 50, playerHp: 30,
        enemyPoison: { dmg: 3, turns: 2 }, playerPoison: { dmg: 2, turns: 2 },
        enemyFrost: { amt: 2, turns: 2 }, turn: 4,
      });
      const f = forecastTurn(st, META);
      assert.ok(Number.isFinite(f.totals.damage.expected), `${def.id} / ${enemy.id}: урон не число`);
      assert.ok(f.tiles[0] && f.tiles[0].tile && f.tiles[0].tile.id === def.id);
    }
  }
});
