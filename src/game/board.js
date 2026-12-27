import { TILES_DEF, POOL, DECK_COMPOSITION, RARITY_ORDER, rarityAtLeast } from '../data/tiles.js';
import { ENEMY_DECK_ADAPTATION } from '../data/enemies.js';
import {
  PACT_ATTACK_BONUS, ALCHEMIST_HEAL_BONUS, ALCHEMIST_ATTACK_PENALTY, TALISMAN_HEAL_PENALTY,
  STARTER_RARITY_FACTOR, draftRarityWeights, draftGuarantee,
} from '../data/balance.js';
import { NON_UPGRADABLE_TYPES, HEALING_TYPES } from '../data/upgrades.js';

export const DECK_SIZE = 15;   // плиток в колоде (+ одна пустая клетка в сетке)
export const MAX_COPIES = 2;   // не больше двух плиток одного id в колоде

const TILE_BY_ID = new Map(TILES_DEF.map(t => [t.id, t]));
// Категории, из которых собираются слоты. wildcard — не категория плитки, а «свободный» слот.
const DRAW_ROLES = Object.keys(DECK_COMPOSITION).filter(r => r !== 'wildcard');

export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

export const PIN_RESERVE = 6;
export function pinnedColumn(state) {
  if (!state.pin || state.movesLeft < PIN_RESERVE) return -1;
  const col = state.grid.indexOf(state.pin);
  return col >= 0 && col < 4 ? col : -1;
}

// Сохраняем именно выбранный экземпляр, даже если его двойник заточен иначе.
export function nextTurnShuffle(state) {
  const col = pinnedColumn(state);
  shuffle(state.grid);
  if (col >= 0) {
    const i = state.grid.indexOf(state.pin);
    [state.grid[col], state.grid[i]] = [state.grid[i], state.grid[col]];
  }
  state.pin = null;
  return col;
}

export function rnd(n) { return Math.floor(Math.random() * n); }

export function tileDef(id) { return TILE_BY_ID.get(id) || null; }

export function deckRoleOf(id) {
  const def = tileDef(id);
  return def ? def.deckRole : null;
}

// Плитки категории (для генерации/тестов): только с разрешённым deckRole, без проклятий.
export function tilesByRole(role) {
  return TILES_DEF.filter(t => t && t.id !== 'curse' && t.deckRole === role);
}

function tileWeight(id) {
  const w = POOL[id];
  return typeof w === 'number' && w > 0 ? w : 0;
}

// Вес плитки в СТАРТОВОЙ колоде и при замене: POOL с поправкой на редкость
// (обычные — основа, редкие — приправа, эпические/легендарные на старте не выпадают).
function starterWeight(id) {
  const def = tileDef(id);
  if (!def) return 0;
  const factor = STARTER_RARITY_FACTOR[def.rarity];
  if (!(factor > 0)) return 0;
  return tileWeight(id) * factor;
}

// Можно ли плитку генерировать в колоду/трофеи: есть deckRole из категорий, есть вес, не проклятие.
function isGeneratable(def) {
  return !!def && def.id !== 'curse' && DRAW_ROLES.includes(def.deckRole) && tileWeight(def.id) > 0;
}

// Взвешенный выбор id плитки. role === null — из любой разрешённой категории (слот wildcard).
// counts — сколько копий каждого id уже в колоде; limit — максимум копий одного id.
// Вес — стартовый (с учётом редкости): тяжёлые плитки в стартовую колоду почти не попадают.
function pickId(role, counts, random, opts = {}) {
  const limit = opts.limit || MAX_COPIES;
  const excludeId = opts.excludeId || null;
  const candidates = [];
  let total = 0;
  for (const def of TILES_DEF) {
    if (!isGeneratable(def)) continue;
    if (role !== null && def.deckRole !== role) continue;
    if (def.id === excludeId) continue;
    if ((counts[def.id] || 0) >= limit) continue;
    const w = starterWeight(def.id);
    if (!(w > 0)) continue;
    candidates.push({ id: def.id, w });
    total += w;
  }
  if (!candidates.length || !(total > 0)) return null;
  let r = random() * total;
  for (const c of candidates) {
    r -= c.w;
    if (r < 0) return c.id;
  }
  return candidates[candidates.length - 1].id;
}

// Правило адаптации колоды под врага (по id, иначе по trait). prefer фильтруется по категории.
function adaptationFor(enemy) {
  if (!enemy) return null;
  const rule = ENEMY_DECK_ADAPTATION[enemy.id] || (enemy.trait ? ENEMY_DECK_ADAPTATION[enemy.trait] : null);
  if (!rule || !Array.isArray(rule.prefer) || !rule.prefer.length) return null;
  const prefer = rule.prefer.filter(id => {
    const def = tileDef(id);
    // Только плитки, доступные стартовой колоде (common/rare): адаптация не должна
    // протаскивать эпические/легендарные плитки в стартовый набор.
    return isGeneratable(def) && starterWeight(def.id) > 0 && def.deckRole === rule.role;
  });
  if (!prefer.length) return null;
  const chance = typeof rule.chance === 'number' ? rule.chance : 1;
  const replace = Array.isArray(rule.replace) ? rule.replace.slice() : [];
  const keep = Array.isArray(rule.keep) ? rule.keep.slice() : [];
  return { role: rule.role, prefer, chance, replace, keep };
}

// Замена ОДНОЙ плитки категории rule.role на контр-плитку из той же категории.
// Состав слотов не меняется, лимит копий соблюдается, шанс < 1 — наборы не фиксированные.
// Выбор жертвы: предпочтительно rule.replace; лишние копии ценнее сохранять, чем единственные;
// rule.keep — плитки, которые нельзя заменять вовсе (например, Лечение/Зелье у паука).
// Если безопасной жертвы нет — адаптация пропускается (null).
function applyEnemyAdaptation(slots, enemy, counts, random) {
  const rule = adaptationFor(enemy);
  if (!rule) return null;
  if (random() >= rule.chance) return null;
  const absent = rule.prefer.filter(id => (counts[id] || 0) === 0);
  const pool = absent.length ? absent : rule.prefer.filter(id => (counts[id] || 0) < MAX_COPIES);
  if (!pool.length) return null;
  const newId = pool[Math.floor(random() * pool.length) % pool.length];
  const replaceIds = Array.isArray(rule.replace) ? rule.replace : [];
  const keepIds = Array.isArray(rule.keep) ? rule.keep : [];
  const idCounts = {};
  for (const s of slots) idCounts[s.id] = (idCounts[s.id] || 0) + 1;
  const candidates = [];
  const topping = absent.length === 0; // контр-плитка уже есть — добавляем вторую копию
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (s.role !== rule.role || s.id === newId) continue;
    if (rule.prefer.includes(s.id)) continue; // контр-плитки не меняем на другие контр-плитки (не ухудшаем)
    const cnt = idCounts[s.id] || 0;
    if (keepIds.includes(s.id)) continue; // «сохраняемые» плитки (Лечение/Зелье) не трогаем вообще
    // При «докупке» второй копии жертва должна быть безопасной: лишняя копия (cnt >= 2)
    // или заявленная жертва из replace — иначе адаптация пропускается: замена единственного
    // Щита на второй Лёд против дракона оказывалась чистым ухудшением колоды.
    if (topping && cnt < 2 && !replaceIds.includes(s.id)) continue;
    let score = 1;
    if (replaceIds.includes(s.id)) score += 2; // предпочтительная жертва (например, Мясо для паука)
    if (cnt >= 2) score += 1;                  // лишняя копия — терять не жалко
    candidates.push({ i, score });
  }
  if (!candidates.length) return null;
  const maxScore = Math.max(...candidates.map(c => c.score));
  const best = candidates.filter(c => c.score === maxScore);
  const idx = best[Math.floor(random() * best.length) % best.length].i;
  const fromId = slots[idx].id;
  counts[fromId] = Math.max(0, (counts[fromId] || 0) - 1);
  counts[newId] = (counts[newId] || 0) + 1;
  slots[idx] = { role: rule.role, id: newId };
  return { role: rule.role, from: fromId, to: newId };
}

/* Заточка (+1 за уровень) честно ложится туда, где сила плитки реально работает:
   - обычные плитки: +1 к power (урон/лечение/блок/яд/золото/обморожение/отражение…);
   - ↑+-плитки (boost): растёт сам бонус цепочки (Тотем +4 → +5), а не мёртвая сила;
   - Хаос: power — сдвиг диапазона броска (1–7 → 2–8 при +1);
   - Сеть (stun) от заточки не получает ничего — её и не дают точить (см. isUpgradable).
   Уровни складываются из двух источников:
   - upgrades[id] — «типовые» улучшения (Укрепление «Щита», «Яд» из лавки): действуют
     на ВСЕ копии этой плитки в колоде;
   - up — заточка КОНКРЕТНОЙ копии (кузнец/костёр/«Заточка» из лавки): две копии одного
     id качаются независимо (раньше кузнец точил все копии сразу — баг исправлен). */
export function makeTile(id, { upgrades, meta, up } = {}) {
  const def = TILE_BY_ID.get(id);
  const typeUp = (upgrades && upgrades[id]) || 0;
  const instUp = Number.isFinite(up) ? Math.max(0, Math.floor(up)) : 0;
  const relics = (meta && meta.rareBought) || {};
  let power = def.power + typeUp + instUp;
  let boost = def.boost || 0;
  if (def.type === 'boost') {
    power = def.power;
    boost += typeUp + instUp;
  }
  const isBattleTile = def.type === 'attack' || def.type === 'vampire';
  const isHealingTile = HEALING_TYPES.includes(def.type);
  // Реликвии: «Пакт» усиливает боевые плитки, «Алхимик» — лечащие…
  if (isBattleTile && relics.pact) power += PACT_ATTACK_BONUS;
  if (relics.alchemist && isHealingTile) power += ALCHEMIST_HEAL_BONUS; // включая Травы
  // …а их компромиссы ослабляют противоположное: «Алхимик» — бой, «Талисман» — лечение.
  if (relics.alchemist && isBattleTile) power -= ALCHEMIST_ATTACK_PENALTY;
  if (relics.talisman && isHealingTile) power -= TALISMAN_HEAL_PENALTY;
  if (power < 0) power = 0;
  return { ...def, power, boost };
}

/* Можно ли осмысленно заточить плитку (+1 от кузнеца/костра):
   «Сеть» (stun) и проклятие от силы ничего не получают — в окне выбора они приглушены. */
export function isUpgradable(id) {
  const def = tileDef(id);
  if (!def) return false;
  return !NON_UPGRADABLE_TYPES.includes(def.type);
}

/*
 * Сборка сбалансированной колоды из 15 плиток (перемешанные id).
 * 1) Каждый слот категории из DECK_COMPOSITION заполняется взвешенным выбором (POOL) среди плиток этой категории.
 * 2) Слот wildcard — случайная плитка из любой разрешённой категории.
 * 3) Не больше MAX_COPIES копий одного id; проклятия не генерируются.
 * 4) Если передан enemy — одна плитка нужной категории может быть заменена на контр-плитку (ENEMY_DECK_ADAPTATION).
 * Возвращает { ids, slots, adaptation }: slots[i] = { role, id } в порядке ids.
 */
export function buildDeck(options = {}) {
  const enemy = options.enemy || null;
  const random = typeof options.random === 'function' ? options.random : Math.random;
  const counts = {};
  const slots = [];
  const addSlot = (role, id) => {
    counts[id] = (counts[id] || 0) + 1;
    slots.push({ role, id });
  };

  for (const role of DRAW_ROLES) {
    const need = Math.max(0, DECK_COMPOSITION[role] || 0);
    for (let i = 0; i < need && slots.length < DECK_SIZE; i++) {
      // fallback: если категория не смогла заполниться — берём плитку из любой разрешённой категории
      const id = pickId(role, counts, random) || pickId(null, counts, random);
      if (!id) break;
      addSlot(role, id);
    }
  }
  const wildcards = Math.max(0, DECK_COMPOSITION.wildcard || 0);
  for (let i = 0; i < wildcards && slots.length < DECK_SIZE; i++) {
    const id = pickId(null, counts, random);
    if (!id) break;
    addSlot('wildcard', id);
  }
  // Страховка: добрать до 15, если конфигурация/данные неполные (в обычной ситуации не срабатывает)
  while (slots.length < DECK_SIZE) {
    const id = pickId(null, counts, random);
    if (!id) break;
    addSlot('wildcard', id);
  }

  const adaptation = applyEnemyAdaptation(slots, enemy, counts, random);

  // Перемешиваем порядок (соответствие «слот → плитка» сохраняется)
  const order = slots.map((_, i) => i);
  shuffle(order);
  const shuffledSlots = order.map(i => slots[i]);
  const ids = shuffledSlots.map(s => s.id);
  return { ids, slots: shuffledSlots, adaptation };
}

// Совместимость: массив из 15 перемешанных id плиток.
export function drawDeck(options = {}) {
  return buildDeck(options).ids;
}

// Контролируемая замена плитки (на будущее вместо случайного дрейфа):
// плитка заменяется на плитку ТОЙ ЖЕ категории (deckRole) с учётом лимита копий в сетке;
// проклятия не выпадают, лечащие плитки (sustain) заменяются только на sustain.
export function drawReplacementTile(grid, index, context = {}, random = Math.random) {
  const list = Array.isArray(grid) ? grid : [];
  const oldTile = list[index] || null;
  const oldId = oldTile ? oldTile.id : null;
  const role = deckRoleOf(oldId) || 'attack';
  const counts = {};
  list.forEach((t, i) => {
    if (i === index || !t || !t.id) return;
    counts[t.id] = (counts[t.id] || 0) + 1;
  });
  // сначала другая плитка той же категории, затем та же (категория из одного id или
  // пул мелкий: у обычных атакующих всего 3 id — копии могут быть исчерпаны), затем любая
  let id = pickId(role, counts, random, { excludeId: oldId });
  if (!id) id = pickId(role, counts, random);
  if (!id) id = pickId(null, counts, random, { excludeId: oldId });
  return id ? makeTile(id, context) : null;
}

// Совместимость со старым API drawOne(excludeId, context): другая плитка той же категории.
// Если передан grid — учитываются копии в сетке (см. drawReplacementTile).
export function drawOne(excludeId, context = {}, grid = null, random = Math.random) {
  if (Array.isArray(grid)) {
    const idx = grid.findIndex(t => t && t.id === excludeId);
    if (idx >= 0) return drawReplacementTile(grid, idx, context, random);
  }
  const role = deckRoleOf(excludeId) || 'attack';
  const counts = {};
  let id = pickId(role, counts, random, { excludeId });
  if (!id) id = pickId(role, counts, random);
  if (!id) id = pickId(null, counts, random, { excludeId });
  return id ? makeTile(id, context) : null;
}

export function makeGrid(context = {}) {
  const enemy = context.enemy || null;
  const random = typeof context.random === 'function' ? context.random : Math.random;
  const deck = buildDeck({ enemy, random });
  const tiles = deck.ids.map(id => makeTile(id, context));
  tiles.push(null); // одна пустая клетка
  shuffle(tiles);
  return tiles;
}

/* ===== Постоянная колода забега =====
   Колода из 15 id живёт весь забег (run.deck) и НЕ перегенерируется между боями:
   игрок меняет её состав трофеями (драфт после побед) и тренировками. */

// Сетка боя из постоянной колоды: те же 15 плиток (+ пустая клетка), перемешанные.
// context.upgrades — «типовые» улучшения (на все копии id); context.ups — заточки
// отдельных копий (массив, параллельный deckIds: кузнец/костёр точат выбранную копию).
export function makeGridFromDeck(deckIds, context = {}) {
  const ids = Array.isArray(deckIds) ? deckIds.filter(id => tileDef(id)) : [];
  const ups = Array.isArray(context.ups) ? context.ups : [];
  const tiles = ids.map((id, i) => makeTile(id, { ...context, up: ups[i] || 0 }));
  while (tiles.length < DECK_SIZE) {
    const id = pickId(null, {}, Math.random);
    if (!id) break;
    tiles.push(makeTile(id, context));
  }
  tiles.length = DECK_SIZE;
  tiles.push(null); // одна пустая клетка
  shuffle(tiles);
  return tiles;
}

// Объединение заточек «по типу» (навсегда) и «по копии» (тоже до конца забега): суммируются по id.
// Используется сводными подписями и старыми вызовами; боевые сетки берут копии из
// context.ups, поэтому две копии одного id могут иметь разную силу.
export function mergeDeckUpgrades(metaUpgrades = {}, deckPower = {}) {
  const merged = {};
  for (const [id, n] of Object.entries(metaUpgrades || {})) merged[id] = (merged[id] || 0) + (n || 0);
  for (const [id, n] of Object.entries(deckPower || {})) merged[id] = (merged[id] || 0) + (n || 0);
  return merged;
}

// Сила плитки id с учётом всех бонусов (для показа в колоде/драфте).
export function deckTilePower(id, context = {}) {
  return makeTile(id, context).power;
}

/*
 * Трофейные предложения: 3 разных плитки, которых в колоде меньше MAX_COPIES.
 * Система редкости — НЕ инверсия веса, а два шага:
 *   1) выбирается УРОВЕНЬ редкости (draftRarityWeights в balance.js): обычный бой — в основном
 *      common/rare, элита/сокровищница — заметно выше, босс — без common и с гарантией эпической
 *      или легендарной плитки (DRAFT_GUARANTEE);
 *   2) внутри уровня плитка берётся по весу POOL.
 * Гарантия источника (не ниже уровня) выполняется первой плиткой, если нужный пул доступен.
 * options: { random, source, act, wins, premium } — premium (старый флаг) = источник 'elite'.
 * Проклятия, дубли и третьи копии не предлагаются; если подходящих плиток не осталось —
 * безопасный откат на любые доступные плитки (лимит копий не нарушается; предложений может
 * стать меньше трёх).
 */
export function rollDraftOffers(deckIds, options = {}) {
  const random = typeof options.random === 'function' ? options.random : Math.random;
  const source = options.source || (options.premium ? 'elite' : 'battle');
  const weights = draftRarityWeights({ source, act: options.act || 1, wins: options.wins || 0 });
  // Первые два трофея — заметный шаг силы: игрок гарантированно получает хотя бы
  // одну редкую плитку и быстрее видит, чем сборка колоды отличается от стартовой.
  const earlyBattleGuarantee = source === 'battle' && options.wins >= 1 && options.wins <= 2 ? 'rare' : null;
  const guarantee = earlyBattleGuarantee || draftGuarantee(source);
  const counts = {};
  for (const id of Array.isArray(deckIds) ? deckIds : []) counts[id] = (counts[id] || 0) + 1;
  // Реролл трофея (Разведывательная карта): просим набор, отличный от прошлого.
  const excluded = new Set(Array.isArray(options.exclude) ? options.exclude : []);

  // Доступные плитки по уровням редкости: генерабельные и не исчерпавшие лимит копий.
  const available = {};
  for (const rarity of RARITY_ORDER) {
    available[rarity] = TILES_DEF.filter(def =>
      isGeneratable(def) && def.rarity === rarity && (counts[def.id] || 0) < MAX_COPIES);
  }
  const taken = new Set();

  // Взвешенный по POOL выбор плитки внутри уровня редкости (сначала «свежие», не из прошлого набора).
  const pickFromTier = rarity => {
    const all = available[rarity].filter(def => !taken.has(def.id));
    if (!all.length) return null;
    const fresh = all.filter(def => !excluded.has(def.id));
    const list = fresh.length ? fresh : all;
    let total = 0;
    for (const def of list) total += tileWeight(def.id);
    if (!(total > 0)) return list[Math.floor(random() * list.length) % list.length].id;
    let r = random() * total;
    for (const def of list) {
      r -= tileWeight(def.id);
      if (r < 0) return def.id;
    }
    return list[list.length - 1].id;
  };

  const tiersAvailable = minRarity => {
    const allowed = RARITY_ORDER.filter(rarity =>
      (!minRarity || rarityAtLeast(rarity, minRarity)) &&
      available[rarity].some(def => !taken.has(def.id)));
    const fresh = allowed.filter(rarity =>
      available[rarity].some(def => !taken.has(def.id) && !excluded.has(def.id)));
    return fresh.length ? fresh : allowed;
  };

  const pickOffer = minRarity => {
    // Приоритет — уровням не ниже гарантии; если их нет, откат на любые доступные.
    const forced = minRarity ? tiersAvailable(minRarity) : [];
    const tiers = forced.length ? forced : tiersAvailable(null);
    if (!tiers.length) return null;
    let total = 0;
    for (const rarity of tiers) total += Math.max(0, weights[rarity] || 0);
    let id = null;
    if (!(total > 0)) {
      // У доступных уровней нулевой вес (например, остались только «не те» плитки) — равновероятно.
      id = pickFromTier(tiers[Math.floor(random() * tiers.length) % tiers.length]);
    } else {
      let r = random() * total;
      let chosen = tiers[tiers.length - 1];
      for (const rarity of tiers) {
        r -= Math.max(0, weights[rarity] || 0);
        if (r < 0) { chosen = rarity; break; }
      }
      id = pickFromTier(chosen);
      if (!id) {
        for (const rarity of tiersAvailable(null)) {
          id = pickFromTier(rarity);
          if (id) break;
        }
      }
    }
    if (!id) return null;
    taken.add(id);
    return id;
  };

  const offers = [];
  // Первый боевой трофей знакомит игрока с позиционной механикой «Эха».
  // Если плитка уже взята, исключена разведывательным рероллом или достигла лимита копий,
  // сохраняем обычную гарантию редкости и не навязываем дубликат.
  const earlyMechanic = source === 'battle' && options.wins === 1 &&
    !excluded.has('echo') && available.rare.some(def => def.id === 'echo')
    ? 'echo' : null;
  if (earlyMechanic) {
    taken.add(earlyMechanic);
    offers.push(earlyMechanic);
  } else if (guarantee) {
    const guaranteed = pickOffer(guarantee);
    if (guaranteed) offers.push(guaranteed);
  }
  while (offers.length < 3) {
    const id = pickOffer(null);
    if (!id) break;
    offers.push(id);
  }
  // Перемешиваем порядок: гарантированная плитка не всегда стоит первой.
  for (let i = offers.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = offers[i]; offers[i] = offers[j]; offers[j] = tmp;
  }
  return offers;
}

/* Обещание первого трофея ПО ДЕЙСТВУЮЩИМ гарантиям драфта — без RNG и без генерации
   предложений (прилавок/набор заранее не считаются). Возвращает:
     minRarity — минимальную редкость, которую гарантирует источник (DRAFT_GUARANTEE плюс
                 ранняя гарантия «редкая или выше» для первых двух обычных побед);
     echo      — попадёт ли «Эхо» в предложения первого трофея (победа №1, плитки ещё нет
                 в колоде, лимит копий не исчерпан и реролл его не исключил).
   Используется подсказкой в пустом рюкзаке первого боя (P0.3). */
export function draftPromiseFor({ deckIds = [], source = 'battle', act = 1, wins = 0, exclude = [] } = {}) {
  const earlyBattle = source === 'battle' && wins >= 1 && wins <= 2 ? 'rare' : null;
  const minRarity = earlyBattle || draftGuarantee(source) || null;
  const counts = {};
  for (const id of Array.isArray(deckIds) ? deckIds : []) counts[id] = (counts[id] || 0) + 1;
  const excluded = new Set(Array.isArray(exclude) ? exclude : []);
  const echoDef = tileDef('echo');
  const echo = source === 'battle' && wins === 1 && !excluded.has('echo') &&
    isGeneratable(echoDef) && (counts.echo || 0) < MAX_COPIES;
  return { minRarity, echo, source, act, wins };
}

// Замена одной плитки колоды на новую: возвращает НОВЫЙ массив (иммутабельно для тестов).
// Жертва не может быть той же плиткой с единственной копией? — может: 1 копию меняем на 1 копию.
// Замена плитки колоды: по индексу (если передан и валиден — замена именно этой копии)
// или по первому вхождению oldId. Возвращает новый массив id (длиной 15).
export function replaceDeckTile(deckIds, oldId, newId, idx = -1) {
  const at = (Number.isInteger(idx) && idx >= 0 && idx < deckIds.length && deckIds[idx] === oldId)
    ? idx : deckIds.indexOf(oldId);
  if (at < 0 || !tileDef(newId)) return deckIds.slice();
  const next = deckIds.slice();
  next[at] = newId;
  return next;
}

// Счётчик копий id в колоде.
export function deckCopies(deckIds, id) {
  return (deckIds || []).filter(x => x === id).length;
}

// Костёр: одна копия меняет специализацию, сохраняя личную заточку.
const EVOLUTIONS = new Map([
  ['sword','echo'], ['dagger','fang'], ['axe','hammer'], ['meat','potion'],
  ['power','totem'], ['chest','scale'], ['shield','spikes'], ['snare','poison'],
  ['poison','plague'], ['fire','meteor'], ['echo','berserk'], ['totem','crown'],
]);
export function evolutionFor(deck, i) {
  const to = EVOLUTIONS.get(deck[i]);
  return to && deckCopies(deck, to) < MAX_COPIES ? to : null;
}

export function isAdjacent(a, b) {
  const ra = Math.floor(a / 4), ca = a % 4;
  const rb = Math.floor(b / 4), cb = b % 4;
  return Math.abs(ra - rb) + Math.abs(ca - cb) === 1;
}

/*
 * Проклятие — ОСОБАЯ механика врага (не из обычной генерации; в колоде его нет).
 * В одной сетке допускается не больше одного проклятия — повторный вызов вернёт null.
 * Лечащие плитки (deckRole 'sustain') проклятие не заменяет: если других целей нет — null.
 * options.rows — в каких рядах можно заменить плитку (например, [1,2,3] — не трогаем верхний ряд);
 * options.avoidRoles — какие категории не трогать (по умолчанию ['sustain']).
 */
function pickCurseTarget(grid, random, options = {}) {
  if (!Array.isArray(grid)) return -1;
  if (grid.some(t => t && t.id === 'curse')) return -1; // не больше одного проклятия
  const rows = Array.isArray(options.rows) ? options.rows : null;
  const avoidRoles = Array.isArray(options.avoidRoles) ? options.avoidRoles : ['sustain'];
  const pool = [];
  for (let i = 0; i < grid.length; i++) {
    const t = grid[i];
    if (!t) continue;
    if (rows && !rows.includes(Math.floor(i / 4))) continue;
    if (avoidRoles.includes(t.deckRole)) continue;
    pool.push(i);
  }
  if (!pool.length) return -1;
  const rndFn = typeof random === 'function' ? random : Math.random;
  return pool[Math.floor(rndFn() * pool.length) % pool.length];
}

// Постоянное проклятие (совместимость/тесты): превращает плитку в проклятие → { index, oldId, oldName }.
export function injectCurse(grid, random = Math.random, options = {}) {
  const def = tileDef('curse');
  if (!def) return null;
  const idx = pickCurseTarget(grid, random, options);
  if (idx < 0) return null;
  const old = grid[idx];
  grid[idx] = { ...def };
  return { index: idx, oldId: old.id, oldName: old.name };
}

// Временное проклятие некроманта: исходная плитка изымается и возвращается после срока.
// Возвращает { index, curseTile, originalTile } либо null (нет безопасной цели / уже есть проклятие).
export function injectTemporaryCurse(grid, random = Math.random, options = {}) {
  const def = tileDef('curse');
  if (!def) return null;
  const idx = pickCurseTarget(grid, random, options);
  if (idx < 0) return null;
  const originalTile = grid[idx];
  const curseTile = { ...def };
  grid[idx] = curseTile;
  return { index: idx, curseTile, originalTile };
}

// Возвращает исходную плитку на место проклятия (поиск по ссылке — переживает перемешивание и обмен).
// Возвращает индекс восстановления или -1, если проклятие в сетке не найдено.
export function restoreTemporaryCurse(grid, curseTile, originalTile) {
  if (!Array.isArray(grid) || !curseTile || !originalTile) return -1;
  const idx = grid.indexOf(curseTile);
  if (idx < 0) return -1;
  grid[idx] = originalTile;
  return idx;
}
