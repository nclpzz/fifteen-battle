/* Чистые расчёты боя. Не читают DOM и не меняют переданные объекты. */
import {
  critChance as calcCritChance, PHASE_DODGE_CHANCE, RAGE_TURN_PERIOD, HEX_TURN_PERIOD,
  HEX_MOVE_PENALTY, MAX_STATUS_TURNS, POISON_TURNS, POISON_MAX_DMG, STING_POISON_DMG, STING_POISON_TURNS,
  FROST_MAX, FROST_TURNS, ENEMY_VENOM_DMG, ENEMY_VENOM_TURNS,
  ECHO_BONUS_BY_NEIGHBOR, BERSERK_SELF_DAMAGE, BERSERK_DOUBLE_RATIO, AMPLIFY_MULTIPLIER,
  WARDEN_SHIELD_GAIN, WARDEN_SHIELD_CAP, ROBBER_STEAL,
  HUNTER_MOVE_THRESHOLD, HUNTER_ATTACK_BONUS,
  TALISMAN_ABSORB, COMPASS_BOOST_BONUS, COMPASS_OTHER_PENALTY,
} from '../data/balance.js';

// Шанс успеха «Сети» (оглушение) и «Зеркала» (отражение)
export const MIRROR_WEB_CHANCE = 0.4;

// Индексы ↑+ плиток в цепочке ВПЛОТНУЮ под верхней плиткой столбца.
export function colBoostTiles(grid, col) {
  const idxs = [];
  for (let r = 1; r < 4; r++) {
    const i = 4 * r + col;
    const t = grid[i];
    if (!t || t.type !== 'boost') break;
    idxs.push(i);
  }
  return idxs;
}

// Цепочка ↑+ и «Призма» сразу под ней: { tiles, base, ampIdx, amplified, boost }.
// «Призма» (type: 'amplify') умножает сумму цепочки над собой на AMPLIFY_MULTIPLIER,
// сама цепочку не продолжает (tiles — только настоящие ↑+).
export function colBoostInfo(grid, col) {
  const tiles = colBoostTiles(grid, col);
  let base = 0;
  for (const i of tiles) base += grid[i].boost;
  const nextRow = 1 + tiles.length;                 // ряд сразу под цепочкой (0 — верхний ряд)
  const nextIdx = nextRow < 4 ? 4 * nextRow + col : -1;
  const ampIdx = nextIdx >= 0 && grid[nextIdx] && grid[nextIdx].type === 'amplify' ? nextIdx : -1;
  const amplified = ampIdx >= 0 && base > 0;
  return { tiles, base, ampIdx, amplified, boost: amplified ? base * AMPLIFY_MULTIPLIER : base };
}

// Проклятие ослабляет верхнюю плитку, только если стоит ВПЛОТНУЮ под ней.
export function colCurse(grid, col, meta) {
  if (meta.rareBought.charm) return 0;
  const below = grid[4 + col];
  return below && below.id === 'curse' ? 3 : 0;
}

export function colBoost(grid, col) {
  return colBoostInfo(grid, col).boost;
}

/* Событие «зарядки» цепочки ↑+ — для анимации баффа плиток (state.js → render.js).
   Сравнивает сетку ДО и ПОСЛЕ сдвига/обмена и возвращает столбцы, где цепочка
   выросла (под верхней плиткой встала новая ↑+) или верхняя плитка села на готовую цепочку:
   [{ col, chain, startIdx, total, amplified }].
   - chain — индексы ↑+-плиток цепочки сверху вниз (ряд 1 → ряд 3);
   - startIdx — откуда летит заряд: самая глубокая НОВАЯ плитка цепочки
     (корона +5 под стрелкой +2), а при смене верхней плитки — низ цепочки;
   - total — сумма цепочки (с учётом «Призмы»), как показывает colBoostInfo. */
export function boostChargeEvents(before, after) {
  const events = [];
  if (!Array.isArray(before) || !Array.isArray(after)) return events;
  for (let col = 0; col < 4; col++) {
    const a = colBoostInfo(after, col);
    if (!a.tiles.length || a.boost <= 0) continue;
    const afterTop = after[col];
    if (!afterTop) continue; // пустая клетка сверху — заряжать нечего
    const b = colBoostInfo(before, col);
    const added = a.tiles.filter(i => !b.tiles.includes(i));
    const beforeTop = before[col];
    const newTop = !beforeTop || beforeTop.id !== afterTop.id;
    // событие: цепочка выросла или верхняя плитка теперь сидит на готовой цепочке
    if (!added.length && !newTop) continue;
    const startIdx = added.length ? Math.max(...added) : Math.max(...a.tiles);
    events.push({
      col, chain: a.tiles.slice(), startIdx,
      total: a.boost, amplified: a.amplified,
    });
  }
  return events;
}

// «Рунический компас» (реликвия): САМАЯ СИЛЬНАЯ цепочка ↑+ в верхнем ряду получает
// +COMPASS_BOOST_BONUS, остальные непустые цепочки слабеют на COMPASS_OTHER_PENALTY.
// Возвращает [d0, d1, d2, d3] — поправку к сумме ↑+ каждого столбца (без реликвии — нули).
// Считается по целой сетке, поэтому используется и в бою (state.js), и в прогнозе (forecastTurn).
export function compassDeltas(grid, meta = {}) {
  const deltas = [0, 0, 0, 0];
  if (!(meta && meta.rareBought && meta.rareBought.compass)) return deltas;
  const sums = [0, 1, 2, 3].map(col => colBoostInfo(grid, col).boost);
  let best = -1;
  for (let col = 0; col < 4; col++) {
    if (sums[col] <= 0) continue;
    if (best < 0 || sums[col] > sums[best]) best = col;
  }
  if (best < 0) return deltas;
  for (let col = 0; col < 4; col++) {
    if (sums[col] <= 0) continue;
    deltas[col] = col === best
      ? COMPASS_BOOST_BONUS
      : -Math.min(COMPASS_OTHER_PENALTY, sums[col]);
  }
  return deltas;
}

// «Защитный талисман»: сколько урона он гасит у первой атаки врага в бою (0 — если уже израсходован).
export function talismanCutFor(state, meta = {}, incoming = 0) {
  if (!(meta && meta.rareBought && meta.rareBought.talisman)) return 0;
  if (state && state.talismanUsed) return 0;
  return Math.min(TALISMAN_ABSORB, Math.max(0, incoming));
}

export function effectivePower(power, boost = 0, penalty = 0) {
  return Math.max(0, power + boost - penalty);
}

// «Эхо»: +ECHO_BONUS_BY_NEIGHBOR за каждую соседнюю (слева/справа) боевую плитку в верхнем ряду.
export function adjacentBattleBonus(grid, col, tile) {
  if (!tile || tile.id !== 'echo') return 0;
  let n = 0;
  for (const c of [col - 1, col + 1]) {
    if (c < 0 || c > 3) continue;
    const t = grid[c];
    if (t && (t.type === 'attack' || t.type === 'vampire')) n += 1;
  }
  return n * ECHO_BONUS_BY_NEIGHBOR;
}

// Сила верхней плитки с учётом её собственных правил (до ↑+ и проклятия):
// «Эхо» прибавляет за соседей, «Берсерк» удваивается при HP не больше половины,
// навык «Прицел» добавляет плитке aimBonus до конца хода.
export function tileBasePower(grid, col, tile, playerHp = 0, playerMaxHp = 0) {
  if (!tile) return 0;
  let power = tile.power + adjacentBattleBonus(grid, col, tile) + (tile.aimBonus || 0);
  if (tile.id === 'berserk' && playerMaxHp > 0 && playerHp <= playerMaxHp * BERSERK_DOUBLE_RATIO) power *= 2;
  return power;
}

// Сколько HP «Берсерк» снимет с игрока (0 — если это не он).
export function berserkSelfDamage(tile) {
  return tile && tile.id === 'berserk' ? BERSERK_SELF_DAMAGE : 0;
}

function addProbability(map, damage, probability) {
  if (probability <= 0) return;
  map.set(damage, (map.get(damage) || 0) + probability);
}

function convolve(left, right) {
  const result = new Map();
  for (const [damageA, probabilityA] of left) {
    for (const [damageB, probabilityB] of right) {
      addProbability(result, damageA + damageB, probabilityA * probabilityB);
    }
  }
  return result;
}

function distributionSummary(distribution) {
  let expected = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const [damage, probability] of distribution) {
    if (probability <= 1e-12) continue;
    expected += damage * probability;
    if (damage < min) min = damage;
    if (damage > max) max = damage;
  }
  if (!Number.isFinite(min)) return { expected: 0, min: 0, max: 0 };
  return { expected, min, max };
}

// Удар/эффект «состоялся» с вероятностью chance; иначе вклад 0.
function mixWithZero(distribution, chance) {
  const p = Math.max(0, Math.min(1, chance));
  const mixed = new Map();
  addProbability(mixed, 0, 1 - p);
  if (p > 0) for (const [damage, probability] of distribution) addProbability(mixed, damage, probability * p);
  return mixed;
}

// Распределение HP врага после урона: hp <= 0 остаётся 0 (мёртвый враг не воскресает).
function hpDistributionAfterDamage(hpDist, damageDist) {
  const next = new Map();
  for (const [hp, hpProb] of hpDist) {
    if (hpProb <= 0) continue;
    if (hp <= 0) { addProbability(next, 0, hpProb); continue; }
    for (const [damage, damageProb] of damageDist) {
      if (damageProb <= 0) continue;
      addProbability(next, Math.max(0, hp - damage), hpProb * damageProb);
    }
  }
  return next;
}

function aliveMass(hpDist) {
  let p = 0;
  for (const [hp, hpProb] of hpDist) if (hp > 0) p += hpProb;
  return p;
}

// Смесь двух распределений: первое с весом (1-w), второе с весом w (вероятностная ветка).
function mixDistributions(first, second, weightSecond) {
  const w = Math.max(0, Math.min(1, weightSecond));
  if (w <= 0) return first;
  if (w >= 1) return second;
  const mixed = new Map();
  for (const [value, probability] of first) addProbability(mixed, value, probability * (1 - w));
  for (const [value, probability] of second) addProbability(mixed, value, probability * w);
  return mixed;
}

function hitDistribution({ baseValues, critChance = 0, critMax = 2, dodgeChance = 0, armor = 0, pierce = false }) {
  const pCrit = Math.max(0, Math.min(1, critChance));
  const critOutcomes = [{ mult: 1, prob: 1 - pCrit }];
  if (pCrit > 0) {
    const maxMult = Math.max(2, critMax || 2);
    for (let mult = 2; mult <= maxMult; mult++) {
      critOutcomes.push({ mult, prob: pCrit / (maxMult - 1) });
    }
  }
  const dodge = Math.max(0, Math.min(1, dodgeChance));
  const distribution = new Map();
  const baseProb = baseValues.length ? 1 / baseValues.length : 1;
  for (const base of baseValues) {
    for (const crit of critOutcomes) {
      const weight = baseProb * crit.prob;
      if (weight <= 0) continue;
      if (dodge > 0) addProbability(distribution, 0, weight * dodge);
      const raw = base * crit.mult;
      const finalDamage = pierce ? raw : Math.max(0, raw - Math.max(0, armor));
      addProbability(distribution, finalDamage, weight * (1 - dodge));
    }
  }
  return distribution;
}

function attackDamageProfile(tile, { effective, boost, penalty, meta, enemy }) {
  const critChance = Math.max(0, Math.min(1, calcCritChance((meta && meta.itemLv && meta.itemLv.crit) || 0)));
  const critMax = tile.id === 'fire' ? 4 : 2;
  const dodgeChance = enemy.trait === 'phase' ? PHASE_DODGE_CHANCE : 0;
  const armor = enemy.trait === 'armor' ? (enemy.armor || 0) : 0;
  const pierce = tile.id === 'hammer';
  // Хаос: 1–7 плюс заточка (power), сдвиг диапазона от «Прицела» — при +1 диапазон становится 2–8
  const chaosBonus = tile.aimBonus || 0;
  const baseValues = tile.id === 'chaos'
    ? Array.from({ length: 7 }, (_, i) => effectivePower(tile.power + chaosBonus + i + 1, boost, penalty))
    : [effective];
  const hits = tile.id === 'xbow' ? 2 : 1;
  let distribution = new Map([[0, 1]]);
  const singleHit = hitDistribution({ baseValues, critChance, critMax, dodgeChance, armor, pierce });
  for (let i = 0; i < hits; i++) distribution = convolve(distribution, singleHit);
  return {
    ...distributionSummary(distribution),
    distribution, singleDistribution: singleHit, hits, critChance, critMax, dodgeChance, armor, pierce,
    baseMin: Math.min(...baseValues), baseMax: Math.max(...baseValues),
  };
}

function flatDamageProfile(base, enemy) {
  const damage = Math.max(0, base);
  const armor = enemy.trait === 'armor' ? (enemy.armor || 0) : 0;
  const dodgeChance = enemy.trait === 'phase' ? PHASE_DODGE_CHANCE : 0;
  const distribution = hitDistribution({ baseValues: [damage], critChance: 0, dodgeChance, armor, pierce: false });
  return {
    ...distributionSummary(distribution), distribution, hits: 1,
    critChance: 0, critMax: 2, dodgeChance, armor, pierce: false, baseMin: damage, baseMax: damage,
  };
}

function previewState(source, extra = {}) {
  if (!Array.isArray(source)) return { ...source, ...extra };
  const enemy = extra.enemy || { trait: null, armor: 0 };
  const enemyHp = extra.enemyHp ?? 100;
  return {
    grid: source,
    enemy,
    enemyHp,
    enemyMaxHp: extra.enemyMaxHp ?? enemyHp,
    enemyAtk: extra.enemyAtk ?? 0,
    enemyShield: extra.enemyShield ?? 0,
    block: extra.block ?? 0,
    enemyPoison: extra.enemyPoison ?? { dmg: 0, turns: 0 },
    enemyFrost: extra.enemyFrost ?? { amt: 0, turns: 0 },
    playerPoison: extra.playerPoison ?? { dmg: 0, turns: 0 },
    enemyStun: extra.enemyStun ?? false,
    reflectNext: extra.reflectNext ?? false,
    enemyAtkCut: extra.enemyAtkCut ?? 0,
    playerHp: extra.playerHp ?? 40,
    playerMaxHp: extra.playerMaxHp ?? 40,
    movesLeft: extra.movesLeft ?? 0,
    maxMoves: extra.maxMoves ?? 0,
    turn: extra.turn ?? 1,
    talismanUsed: extra.talismanUsed ?? false,
  };
}

// Полный прогноз текущего хода: верхний ряд, тик яда, атака врага и статусы.
// Учитывает реальный порядок endTurn(): смерть врага посреди обработки столбцов прекращает
// дальнейшие плитки/яд/атаку, а вероятностные исходы взвешиваются по своим шансам.
// Щит стража (enemyShield) поглощает урон до HP, поэтому «прочность» врага в распределении —
// это HP + щит: смерть наступает при V <= 0, а HP-урон = max(0, hp0 − V).
// Одна выбранная руна за залп. Цель определяется по расстановке до первого удара.
export const RUNES = [
  { id: 'blade', name: 'Натиск', icon: 'sword', base: 2, hint: 'Из двух соседних атак в верхнем ряду сильнее левая.', effect: 'к урону левого оружия в первой паре' },
  { id: 'guard', name: 'Оплот', icon: 'shield', base: 2, hint: 'Щит или Весы сильнее, если вверху есть оружие.', effect: 'к силе первого щита или весов' },
  { id: 'moon', name: 'Затмение', icon: 'gem', base: 4, hint: 'В верхнем ряду только одно оружие. Под ним плитка ↑+.', effect: 'к урону единственного оружия над усилителем ↑+' },
];
export const RUNE_STEPS = [0, 3, 8];

export function runePlan(state, id = state.rune) {
  const rune = RUNES.find(r => r.id === id);
  if (!rune) return { col: -1, bonus: 0 };
  const xp = Math.max(0, Math.min(8, Math.trunc(state.runeXP?.[id]) || 0));
  const level = RUNE_STEPS.filter(step => xp >= step).length;
  const row = state.grid.slice(0, 4);
  const fighter = tile => tile?.type === 'attack' || tile?.type === 'vampire';
  let col = -1;
  if (id === 'blade') col = row.findIndex((t,i) => fighter(t) && fighter(row[i+1]));
  if (id === 'guard' && row.some(fighter)) col = row.findIndex(t => t?.type === 'block' || t?.type === 'trade');
  if (id === 'moon' && row.filter(fighter).length === 1) {
    const i = row.findIndex(fighter);
    if (colBoostInfo(state.grid, i).boost > 0) col = i;
  }
  const power = rune.base + level - 1;
  return { ...rune, xp, level, power, col, bonus: col < 0 ? 0 : power };
}

export function forecastTurn(state, meta = {}) {
  const rune = runePlan(state);
  const grid = state.grid || [];
  const enemy = state.enemy || { trait: null, armor: 0 };
  const enemyTrait = enemy.trait || null;
  const playerMaxHp = state.playerMaxHp ?? 0;
  const playerHpStart = state.playerHp ?? 0;
  const enemyHpStart = Math.max(0, state.enemyHp ?? 0);
  const enemyShieldStart = Math.max(0, state.enemyShield || 0);
  let playerHp = playerHpStart;
  let block = state.block || 0;
  let enemyPoison = { dmg: 0, turns: 0, ...(state.enemyPoison || {}) };
  let enemyFrost = { amt: 0, turns: 0, ...(state.enemyFrost || {}) };
  let playerPoison = { dmg: 0, turns: 0, ...(state.playerPoison || {}) };
  const carriedStun = !!state.enemyStun;      // оглушение с прошлого хода — сработает гарантированно
  const carriedReflect = !!state.reflectNext; // «Зеркало» с прошлого хода — сработает гарантированно
  let webTries = 0;                           // «Сеть» в верхнем ряду: каждая плитка — попытка с шансом 40%
  let mirrorTries = 0;                        // «Зеркало» в верхнем ряду
  const mirrorBonuses = [];                   // ↑+ под каждым «Зеркалом»
  let attackCut = Math.max(0, state.enemyAtkCut || 0); // «Капкан» с прошлого хода + новые капканы этого хода

  let healTotal = 0;
  let blockGain = 0;
  let selfDamage = 0;
  let goldGain = 0;
  const tiles = [];

  // Распределение прочности врага (HP + щит -> вероятность): позволяет корректно учитывать
  // смерть врага посреди обработки столбцов и прекращение дальнейших эффектов (как в endTurn).
  let hpDist = new Map([[enemyHpStart + enemyShieldStart, 1]]);
  const aliveProbability = () => Math.min(1, Math.max(0, aliveMass(hpDist)));
  let damageDistribution = new Map([[0, 1]]); // маргинальное распределение нанесённого урона
  const compass = compassDeltas(grid, meta);  // поправки «Рунического компаса» к суммам ↑+

  for (let col = 0; col < 4; col++) {
    const top = grid[col];
    const tileForecast = { col, tile: top || null };
    tiles.push(tileForecast);
    if (!top) continue;

    const boostInfo = colBoostInfo(grid, col);
    tileForecast.rune = rune.col === col ? rune.bonus : 0;
    const boost = boostInfo.boost + (compass[col] || 0) + tileForecast.rune;
    const penalty = colCurse(grid, col, meta);
    // Сила с учётом правил самой плитки («Эхо» — соседи, «Берсерк» — половина HP), затем ↑+ и проклятие.
    const basePower = tileBasePower(grid, col, top, playerHp, playerMaxHp);
    const effective = effectivePower(basePower, boost, penalty);
    tileForecast.boost = boost;
    tileForecast.compass = compass[col] || 0;
    tileForecast.amplified = boostInfo.amplified;
    tileForecast.adjacency = adjacentBattleBonus(grid, col, top);
    tileForecast.aimBonus = top.aimBonus || 0; // навык «Прицел» уже учтён в силе плитки
    tileForecast.berserkDouble = top.id === 'berserk' && basePower > top.power;
    tileForecast.penalty = penalty;
    tileForecast.effective = effective;

    // Шанс, что столбец вообще сработает: в реальном бою цикл прерывается, если враг уже мёртв
    const execChance = aliveProbability();
    tileForecast.executedChance = execChance;
    if (execChance <= 0) { tileForecast.skipped = true; continue; }

    if (top.type === 'attack' || top.type === 'vampire') {
      const damage = attackDamageProfile(top, { effective, boost, penalty, meta, enemy });
      tileForecast.damage = damage;
      // Каждый удар (у Арбалета их два) наносится, только пока враг жив: второй выстрел не бьёт по трупу
      let hitAlive = execChance;
      for (let h = 0; h < damage.hits && hitAlive > 0; h++) {
        hpDist = hpDistributionAfterDamage(hpDist, damage.singleDistribution);
        damageDistribution = convolve(damageDistribution, mixWithZero(damage.singleDistribution, hitAlive));
        hitAlive = aliveProbability();
      }
      if (top.type === 'vampire') {
        const hpBefore = playerHp;
        const room = Math.max(0, playerMaxHp - hpBefore);
        let expectedRaw = 0, expectedHeal = 0, minHeal = Infinity, maxHeal = -Infinity;
        for (const [dealt, probability] of damage.distribution) {
          if (probability <= 1e-12) continue;
          const raw = vampHeal(dealt);
          const actual = Math.min(raw, room);
          expectedRaw += raw * probability;
          expectedHeal += actual * probability;
          if (raw < minHeal) minHeal = raw;
          if (raw > maxHeal) maxHeal = raw;
        }
        if (!Number.isFinite(minHeal)) { minHeal = 0; maxHeal = 0; }
        // Лечение «Клыка» тоже выполняется, только если плитка сработала
        const weightedRaw = expectedRaw * execChance;
        const weightedHeal = expectedHeal * execChance;
        playerHp = hpBefore + weightedHeal;
        healTotal += weightedHeal;
        tileForecast.heal = {
          effective: weightedRaw, actual: weightedHeal, min: minHeal, max: maxHeal,
          hpBefore, hpAfter: playerHp, capped: weightedHeal < weightedRaw - 1e-9, fromDamage: true,
        };
      }
      if (top.id === 'bomb') {
        // Самоурон бомбы — только если бомба действительно сработала (враг был жив до столбца)
        const exact = Math.min(3, Math.max(0, playerHp));
        const actual = exact * execChance;
        playerHp = Math.max(0, playerHp - actual);
        selfDamage += actual;
        tileForecast.selfDamage = actual;
      }
      if (top.id === 'berserk') {
        // «Берсерк» тоже бьёт по своим: −2 HP, если плитка сработала
        const exact = Math.min(BERSERK_SELF_DAMAGE, Math.max(0, playerHp));
        const actual = exact * execChance;
        playerHp = Math.max(0, playerHp - actual);
        selfDamage += actual;
        tileForecast.selfDamage = actual;
      }
      if (top.id === 'sting') {
        enemyPoison.dmg = Math.max(enemyPoison.dmg, STING_POISON_DMG);
        enemyPoison.turns = Math.min(MAX_STATUS_TURNS, enemyPoison.turns + STING_POISON_TURNS);
        tileForecast.poison = { ...enemyPoison };
      }
    } else if (top.type === 'heal' || top.type === 'cleanse') {
      const hpBefore = playerHp;
      const room = Math.max(0, playerMaxHp - hpBefore);
      const actual = Math.min(room, effective * execChance);
      playerHp = hpBefore + actual;
      healTotal += actual;
      tileForecast.heal = { effective, actual, hpBefore, hpAfter: playerHp, capped: actual < effective * execChance - 1e-9 };
      if (top.type === 'cleanse') {
        tileForecast.cleansed = playerPoison.turns > 0;
        if (tileForecast.cleansed) playerPoison = { dmg: 0, turns: 0 };
      }
    } else if (top.type === 'block') {
      const before = block;
      const amount = effective * execChance;
      block = gainBlock(block, amount);
      blockGain += amount;
      tileForecast.block = { amount, before, after: block };
    } else if (top.type === 'poison') {
      // «Чума» складывается с уже висящим ядом (но не выше POISON_MAX_DMG); «Яд» — правило «максимум».
      enemyPoison.dmg = top.id === 'plague'
        ? Math.max(enemyPoison.dmg, Math.min(POISON_MAX_DMG, enemyPoison.dmg + effective))
        : Math.max(enemyPoison.dmg, effective);
      enemyPoison.turns = Math.min(MAX_STATUS_TURNS, enemyPoison.turns + POISON_TURNS);
      tileForecast.poison = { ...enemyPoison };
    } else if (top.type === 'debuff') {
      enemyFrost.amt = Math.min(FROST_MAX, Math.max(enemyFrost.amt, effective));
      enemyFrost.turns = Math.min(MAX_STATUS_TURNS, enemyFrost.turns + FROST_TURNS);
      tileForecast.frost = { ...enemyFrost };
    } else if (top.type === 'trap') {
      // «Капкан»: ослабляет следующую атаку врага (складывается, но атака не ниже 1).
      // Если плитка сработала (враг был жив), капкан срабатывает целиком — без веса execChance:
      // при смерти врага атаки не будет вовсе, и вклад в входящий урон всё равно нулевой.
      const amount = effective;
      attackCut += amount;
      tileForecast.trap = { amount, total: attackCut };
    } else if (top.type === 'thorns') {
      // «Шипы»: тратит часть блока и наносит ровно столько же урона врагу
      const blockBefore = block;
      const converted = Math.min(effective, blockBefore) * execChance;
      if (converted > 0) {
        block = Math.max(0, blockBefore - converted);
        const profile = flatDamageProfile(converted, enemy);
        tileForecast.damage = profile;
        tileForecast.thorns = { converted, blockBefore, blockAfter: block };
        hpDist = hpDistributionAfterDamage(hpDist, profile.distribution);
        damageDistribution = convolve(damageDistribution, mixWithZero(profile.distribution, execChance));
      } else {
        tileForecast.thorns = { converted: 0, blockBefore, blockAfter: block };
      }
    } else if (top.type === 'stun') {
      webTries += 1;
      tileForecast.stun = true;
      tileForecast.chance = MIRROR_WEB_CHANCE;
    } else if (top.type === 'reflect') {
      mirrorTries += 1;
      mirrorBonuses.push(effective);
      tileForecast.reflect = true;
      tileForecast.reflectBonus = effective;
      tileForecast.chance = MIRROR_WEB_CHANCE;
    } else if (top.type === 'gold') {
      goldGain += effective * execChance;
      tileForecast.gold = effective * execChance;
    } else if (top.type === 'trade') {
      // «Весы»: и золото, и блок (блок сохраняется между ходами)
      const gained = effective * execChance;
      goldGain += gained;
      const before = block;
      block = gainBlock(block, gained);
      blockGain += gained;
      tileForecast.gold = gained;
      tileForecast.block = { amount: gained, before, after: block };
    } else if (top.type === 'boost' || top.type === 'curse' || top.type === 'amplify') {
      tileForecast.passive = true;
    }
  }

  const playerHpAfterColumns = playerHp;
  const directDamage = distributionSummary(damageDistribution);
  const aliveAfterColumns = aliveProbability(); // шанс, что враг жив после верхнего ряда
  let enemyPoisonAfter = { ...enemyPoison };
  let poisonTick = null;
  // Тик яда: только если враг пережил верхний ряд (иначе победа и выход из endTurn) и игрок жив
  if (playerHpAfterColumns > 0 && enemyPoison.turns > 0 && aliveAfterColumns > 0) {
    const tick = flatDamageProfile(enemyPoison.dmg, enemy);
    poisonTick = { ...tick, dmg: enemyPoison.dmg, turnsBefore: enemyPoison.turns, chance: aliveAfterColumns };
    hpDist = hpDistributionAfterDamage(hpDist, tick.distribution);
    damageDistribution = convolve(damageDistribution, mixWithZero(tick.distribution, aliveAfterColumns));
    enemyPoisonAfter = { dmg: enemyPoison.dmg, turns: enemyPoison.turns - 1 };
  }

  const enemyHp = state.enemyHp ?? 0;
  const enemyMaxHp = state.enemyMaxHp ?? enemyHp;
  const aliveAfterPoison = aliveProbability(); // шанс, что враг дожил до своей атаки
  const definitelyDeadBeforeAttack = aliveAfterPoison <= 1e-12;
  const mayDieBeforeAttack = !definitelyDeadBeforeAttack && aliveAfterPoison < 1 - 1e-9;

  const attackBase = state.enemyAtk || 0;
  const rage = enemyTrait === 'rage' && state.turn % RAGE_TURN_PERIOD === 0;
  // «Охотник»: наказывает за долгую подготовку хода (потрачено много сдвигов)
  const spentMoves = Math.max(0, (state.maxMoves || 0) - (state.movesLeft || 0));
  const hunterBonus = enemyTrait === 'hunter' && spentMoves >= HUNTER_MOVE_THRESHOLD ? HUNTER_ATTACK_BONUS : 0;
  const afterRage = (rage ? attackBase * 2 : attackBase) + hunterBonus;
  const frostCutAmount = frostCut(afterRage, enemyFrost);
  const afterFrost = afterRage - frostCutAmount;
  // «Капкан»: ослабляет атаку этого хода, но не ниже 1 (как и обморожение)
  const trapCutAmount = Math.min(attackCut, Math.max(0, afterFrost - 1));
  const afterTrap = afterFrost - trapCutAmount;
  // «Защитный талисман»: первая атака врага в бою слабее на TALISMAN_ABSORB (расходуется на ней).
  // Оглушение и «Зеркало» удар отменяют — талисман в этом ходу не тратится (как в endTurn).
  const talismanCutAmount = talismanCutFor(state, meta, afterTrap);
  const afterTalisman = afterTrap - talismanCutAmount;
  const enemyAttack = {
    type: 'none',
    base: attackBase,
    rage,
    hunter: hunterBonus > 0,
    hunterBonus,
    afterRage,
    frostCut: frostCutAmount,
    afterFrost,
    trapCut: trapCutAmount,
    afterTrap,
    talismanCut: talismanCutAmount,
    afterTalisman,
    blocked: 0,
    damage: 0,
    hpLoss: 0,
    blockBefore: block,
    blockAfter: block,
    drain: false,
    venom: false,
    steal: false,
    stealMax: 0,
    stealChance: 0,
    stealGold: 0,
    reflect: null,
    reflectBonus: 0,
    reflectKills: false,
    reflectMayKill: false,
    stunChance: 0,
    reflectChance: 0,
    attackChance: 0,
    attackBlocked: 0,
    attackDamage: 0,
    attackBlockAfter: 0,
    attackHpLoss: 0,
    regen: false,
    hex: false,
    wardenGain: 0,
  };

  // Шансы: «Сеть» оглушает, «Зеркало» отражает — по 40% на плитку; несколько плиток повышают шанс
  const stunChance = carriedStun ? 1 : (webTries > 0 ? 1 - Math.pow(1 - MIRROR_WEB_CHANCE, webTries) : 0);
  const reflectRollChance = carriedReflect ? 1 : (mirrorTries > 0 ? 1 - Math.pow(1 - MIRROR_WEB_CHANCE, mirrorTries) : 0);
  const pStun = stunChance;
  const pReflect = (1 - pStun) * reflectRollChance;
  const pAttack = (1 - pStun) * (1 - reflectRollChance);
  // Ожидаемый ↑+-бонус к отражению при условии, что «Зеркало» сработало.
  // Без округления: при перенесённом «Зеркале» бонус ↑+ срабатывает только с шансом 40% (в среднем 0.4×бонус).
  const reflectBonus = mirrorTries > 0
    ? mirrorBonuses.reduce((s, b) => s + b * MIRROR_WEB_CHANCE, 0) / Math.max(1e-9, reflectRollChance)
    : 0;

  let playerHpAfter = playerHpAfterColumns;
  let blockAfter = block;
  let enemyStunAfter = carriedStun;
  let reflectNextAfter = carriedReflect;
  let reflectNextChance = carriedReflect ? 1 : 0; // шанс, что «Зеркало» сохранится на следующий ход
  let playerPoisonAfter = { ...playerPoison };
  let frostAfter = { ...enemyFrost };
  let nextMovePenalty = state.nextMovePenalty || 0;
  let playerPoisonTick = null;
  // Распределение прочности врага после отражённого удара (для HP-урона и щита в итогах)
  let reflectDurability = null;

  // Победа приоритетнее поражения: если враг мёртв (даже вместе с игроком от бомбы) — бой выигран
  if (definitelyDeadBeforeAttack) {
    enemyAttack.type = 'dead';
  } else if (playerHpAfterColumns <= 0) {
    enemyAttack.type = 'player-dead';
  } else {
    const survive = aliveAfterPoison; // шанс, что враг дожил до фазы атаки
    enemyAttack.stunChance = pStun;
    enemyAttack.reflectChance = pReflect;
    enemyAttack.attackChance = pAttack;
    enemyAttack.type = pStun >= 1 - 1e-9 ? 'stun'
      : (pReflect >= 1 - 1e-9 ? 'reflect' : (pAttack >= 1 - 1e-9 ? 'attack' : 'mixed'));

    // Отражение: с шансом pReflect враг получает свой же удар (+ ↑+ под «Зеркалом»)
    if (pReflect > 0) {
      enemyAttack.reflectBonus = reflectBonus;
      enemyAttack.reflect = flatDamageProfile(afterTrap + reflectBonus, enemy);
      damageDistribution = convolve(damageDistribution, mixWithZero(enemyAttack.reflect.distribution, pReflect * survive));
      const reflectHpDist = hpDistributionAfterDamage(hpDist, enemyAttack.reflect.distribution);
      reflectDurability = reflectHpDist;
      const aliveAfterReflect = Math.min(1, Math.max(0, aliveMass(reflectHpDist)));
      enemyAttack.reflectKills = pReflect >= 1 - 1e-9 && aliveAfterPoison > 1e-12 && aliveAfterReflect <= 1e-12;
      enemyAttack.reflectMayKill = !enemyAttack.reflectKills && aliveAfterReflect < aliveAfterPoison - 1e-12;
    }

    // Атака врага: возможна с шансом pAttack и только если враг дожил до атаки; урон и блок взвешены
    const exchange = applyBlock(afterTalisman, block);
    const attackHpAfter = damageHp(playerHpAfterColumns, exchange.damage);
    enemyAttack.attackBlocked = exchange.blocked;
    enemyAttack.attackDamage = exchange.damage;
    enemyAttack.attackBlockAfter = exchange.block;
    enemyAttack.attackHpLoss = playerHpAfterColumns - attackHpAfter;
    const attackWeight = pAttack * survive;
    enemyAttack.blocked = exchange.blocked * attackWeight;
    enemyAttack.damage = exchange.damage;
    enemyAttack.hpLoss = enemyAttack.attackHpLoss * attackWeight;
    enemyAttack.blockAfter = block - exchange.blocked * attackWeight;
    blockAfter = enemyAttack.blockAfter;
    playerHpAfter = playerHpAfterColumns - enemyAttack.hpLoss;
    if (pAttack > 0 && exchange.damage > 0 && attackHpAfter > 0) {
      if (enemyTrait === 'drain') enemyAttack.drain = true;
      if (enemyTrait === 'venom') {
        enemyAttack.venom = true;
        playerPoisonAfter = { dmg: ENEMY_VENOM_DMG, turns: ENEMY_VENOM_TURNS };
      }
      if (enemyTrait === 'robber') {
        // Грабёж: крадёт золото при удачном ударе (не больше текущего золота игрока)
        const goldNow = Math.max(0, Math.floor((meta && typeof meta.gold === 'number') ? meta.gold : 0));
        const amount = Math.min(goldNow, ROBBER_STEAL);
        enemyAttack.steal = amount > 0;
        enemyAttack.stealMax = amount;
        enemyAttack.stealChance = attackWeight;
        enemyAttack.stealGold = amount * attackWeight;
      }
    }

    // Статусы после атаки: оглушение тратится, «Зеркало» переносится только при оглушённом враге
    enemyStunAfter = false;
    reflectNextChance = pStun * reflectRollChance;
    reflectNextAfter = reflectNextChance >= 1 - 1e-9;

    if (!enemyAttack.reflectKills) {
      if (enemyTrait === 'hex' && state.turn % HEX_TURN_PERIOD === 0) {
        nextMovePenalty = HEX_MOVE_PENALTY;
        enemyAttack.hex = true;
      }
      if (enemyTrait === 'regen') enemyAttack.regen = true;
      if (frostAfter.turns > 0) {
        frostAfter.turns--;
        if (frostAfter.turns === 0) frostAfter.amt = 0;
      }
      if (playerPoisonAfter.turns > 0) {
        const hadPoison = playerPoison.turns > 0;
        // Яд на игроке тикает, если враг не погиб и игрок пережил атаку
        const tickPath = (1 - pAttack) + (attackHpAfter > 0 ? pAttack : 0);
        const newVenomChance = enemyAttack.venom ? pAttack : 0; // новый яд — только если атака врага прошла
        const poisonChance = (hadPoison ? tickPath : newVenomChance) * survive;
        if (tickPath > 0) {
          // Паук может перезаписать старый яд новым (2/2): в ветке атаки тикает новый, без атаки — старый
          const mixedVenom = hadPoison && enemyAttack.venom && pAttack > 0 && pAttack < 1;
          const tickDamage = mixedVenom
            ? (1 - pAttack) * playerPoison.dmg + pAttack * playerPoisonAfter.dmg
            : playerPoisonAfter.dmg;
          const turnsAfterTick = mixedVenom
            ? (1 - pAttack) * Math.max(0, playerPoison.turns - 1) + pAttack * Math.max(0, playerPoisonAfter.turns - 1)
            : Math.max(0, playerPoisonAfter.turns - 1);
          if (poisonChance > 0) {
            const hpLoss = Math.min(tickDamage, playerHpAfter) * poisonChance;
            playerHpAfter -= hpLoss;
            playerPoisonTick = {
              dmg: tickDamage, hpLoss, chance: poisonChance,
              turnsBefore: playerPoisonAfter.turns,
              turnsAfter: turnsAfterTick,
            };
          }
          playerPoisonAfter = { dmg: tickDamage, turns: turnsAfterTick };
        }
      }
    }
  }

  const totalDamage = distributionSummary(damageDistribution);
  const incomingLoss = selfDamage + enemyAttack.hpLoss + (playerPoisonTick ? playerPoisonTick.hpLoss : 0);

  // «Прочность» врага (HP + щит) после хода: учитываем и отражённый удар (с его шансом).
  // Если игрок погиб от собственных плиток до атаки — ход обрывается (щит не растёт).
  const turnContinues = playerHpAfterColumns > 0;
  let finalDurability = hpDist;
  if (reflectDurability && !definitelyDeadBeforeAttack && turnContinues) {
    // Обе ветви уже включают нулевую прочность после залпа.
    finalDurability = mixDistributions(hpDist, reflectDurability, pReflect);
  }
  // HP-урон = max(0, hp0 − V): щит стража поглощает урон до HP (как в dealToEnemy).
  const hpDamageDist = new Map();
  for (const [durability, probability] of finalDurability) {
    addProbability(hpDamageDist, Math.max(0, enemyHpStart - durability), probability);
  }
  const hpDamage = distributionSummary(hpDamageDist);
  // Щит после хода: остаток после урона + прирост в конце хода стража (если он жив и не оглушён).
  const wardenGainChance = enemyTrait === 'warden' && turnContinues ? (1 - pStun) : 0;
  let shieldAfter = 0;
  let shieldGained = 0;
  for (const [durability, probability] of finalDurability) {
    if (durability <= 0) continue;
    const shieldLeft = Math.max(0, durability - enemyHpStart);
    let grown = shieldLeft;
    if (enemyTrait === 'warden' && turnContinues) {
      grown = Math.min(WARDEN_SHIELD_CAP, shieldLeft + WARDEN_SHIELD_GAIN);
    }
    const gain = (grown - shieldLeft) * wardenGainChance;
    shieldAfter += probability * (shieldLeft + gain);
    shieldGained += probability * gain;
  }
  enemyAttack.wardenGain = shieldGained;

  return {
    tiles,
    totals: {
      killChance: Math.min(1, Math.max(0, finalDurability.get(0) || 0)),
      damage: totalDamage,     // сырой урон по врагу (как в логах/баннере боя)
      hpDamage,                // фактическое снятие HP (щит поглощает часть урона)
      directDamage,
      heal: healTotal,
      block: blockGain,
      selfDamage,
      incomingLoss,
      gold: goldGain,
      goldLoss: enemyAttack.stealGold || 0,
      playerHpStart,
      playerHpAfter,
      playerMaxHp,
    },
    enemyAttack,
    poisonTick,
    playerPoisonTick,
    flags: {
      definitelyDeadBeforeAttack,
      mayDieBeforeAttack,
      playerDefeatedBeforeAttack: playerHpAfterColumns <= 0 && !definitelyDeadBeforeAttack,
    },
    statuses: {
      block: blockAfter,
      enemyPoison: enemyPoisonAfter,
      enemyFrost: frostAfter,
      playerPoison: playerPoisonAfter,
      enemyStun: enemyStunAfter,
      reflectNext: reflectNextAfter,
      reflectNextChance,
      enemyAtkCut: 0, // «Капкан» срабатывает в этом же ходу и на следующий не переносится
      enemyShield: shieldAfter, // ожидаемый щит стража после хода (включая прирост)
      nextMovePenalty,
    },
    enemyMaxHp,
  };
}

export function previewDamage(source, meta, extra = {}) {
  return forecastTurn(previewState(source, extra), meta).totals.damage.expected;
}

export function previewHeal(source, meta, extra = {}) {
  return forecastTurn(previewState(source, extra), meta).totals.heal;
}

export function previewBlock(source, meta, extra = {}) {
  return forecastTurn(previewState(source, extra), meta).totals.block;
}

// fire критует ×2–×4; случайность передаётся снаружи.
export function critMultiplier(critMax, random) {
  return critMax ? 2 + Math.floor(random() * (critMax - 1)) : 2;
}

export function applyArmor(damage, armor, pierce = false) {
  if (pierce) return { damage, absorbed: 0 };
  const absorbed = Math.min(armor, damage);
  return { damage: damage - absorbed, absorbed };
}

export function frostCut(incoming, frost) {
  if (!(frost.turns > 0) || !(incoming > 1)) return 0;
  return Math.min(frost.amt, incoming - 1);
}

export function applyBlock(incoming, block) {
  const blocked = Math.min(incoming, block);
  return { blocked, damage: incoming - blocked, block: block - blocked };
}

export function gainBlock(block, amount) {
  return block + amount;
}

export function damageHp(hp, damage) {
  return Math.max(0, hp - damage);
}

export function healHp(hp, maxHp, amount) {
  const next = Math.min(maxHp, hp + amount);
  return { hp: next, healed: next - hp };
}

// Клык лечит на половину нанесённого урона, округление вниз.
export function vampHeal(damage) {
  return Math.floor(Math.max(0, damage) / 2);
}
