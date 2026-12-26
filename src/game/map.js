/* ===== Карта забега =====
   Чистая генерация и навигация без DOM. Карта — «лестница» из слоёв:
   слой 0 — стартовый бой, слои 1..5 — узлы на выбор, слой 6 — босс акта.
   Игрок идёт снизу вверх; доступны только узлы, связанные с текущим.
   generateMap({ act, random }) — random инъекция для тестов (см. mulberry32). */

export const MAP_LAYERS = 7;            // 0..6: старт-бой, 1..5 выбор, 6 — босс акта
const LAST_CHOICE_LAYER = MAP_LAYERS - 2; // 5 — последний слой с выбором
const CHOICE_LAYERS = [];
for (let l = 1; l <= LAST_CHOICE_LAYER; l++) CHOICE_LAYERS.push(l);

// Типы узлов: icon/name/hint — для рендера и легенды карты.
export const NODE_TYPES = {
  battle:   { icon: '⚔️', name: 'Бой',          hint: 'Обычный враг' },
  elite:    { icon: '💀', name: 'Элита',        hint: 'Усиленный враг, щедрая награда и редкий трофей' },
  shop:     { icon: '🏪', name: 'Лавка',        hint: 'Предметы, заточка плиток, обновление прилавка' },
  campfire: { icon: '🔥', name: 'Костёр',       hint: 'Отдых (лечение 45% HP) или тренировка (усиление плитки)' },
  treasure: { icon: '💎', name: 'Сокровищница', hint: 'Золото и редкий трофей' },
  boss:     { icon: '👑', name: 'Босс',         hint: 'Владыка акта. Победа открывает следующий акт' },
};

// Пределы числа узлов каждого типа на акт: генерация их не нарушает, validateMap() это проверяет.
// Лавок ровно две (первая — гарантированно в слое 1), костров 2–3, элита и сокровищница — 1–2.
export const NODE_LIMITS = {
  shop:     { min: 2, max: 2 },
  campfire: { min: 2, max: 3 },
  elite:    { min: 1, max: 2 },
  treasure: { min: 1, max: 2 },
};

// Типы, которым нельзя стоять подряд на маршруте (прямое ребро узел → узел).
export const NO_REPEAT_TYPES = ['shop', 'campfire'];

const EXTRA_LINK_CHANCE = 0.5;  // шанс второго (необязательного) ребра из узла
const MAX_LINKS = 3;            // больше рёбер из узла не даём — карта не превращается в паутину
// Минимум особых узлов на акт: 2 лавки + до 3 костров + элита + сокровищница.
const MANDATORY_SPECIALS = 2 + 3 + 1 + 1;

// Веса слоёв для обязательных узлов (ключ — номер слоя выбора).
const MANDATORY_WEIGHTS = {
  shopFirst:  { 1: 1 },                              // первая лавка — всегда слой 1
  shopSecond: { 2: 28, 3: 30, 4: 28, 5: 14 },
  elite:      { 2: 32, 3: 30, 4: 24, 5: 14 },        // элита и сокровищница — не раньше слоя 2
  treasure:   { 2: 14, 3: 24, 4: 30, 5: 32 },
  campfire:   { 1: 30, 2: 25, 3: 25, 4: 22, 5: 20 },
};
// «Доборные» слоты: по умолчанию бой, иногда ещё один особый узел в пределах лимита.
const EXTRA_TYPE_WEIGHTS = { battle: 74, campfire: 9, elite: 6, treasure: 7 };

// Детерминированный ГПСЧ (для тестов и повторяемых карт).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted(random, weights) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  let total = 0;
  for (const [, w] of entries) total += w;
  let r = random() * total;
  for (const [k, w] of entries) {
    r -= w;
    if (r < 0) return k;
  }
  return entries[entries.length - 1][0];
}

function shuffled(list, random) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1)) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/* Сколько узлов в слое: у старта и босса — по одному, у слоёв выбора — 2–3. */
function layoutCounts(random) {
  const counts = [];
  for (let l = 0; l < MAP_LAYERS; l++) {
    if (l === 0 || l === MAP_LAYERS - 1) counts.push(1);
    else counts.push(l === 1 ? (random() < 0.7 ? 3 : 2) : (random() < 0.75 ? 3 : 2));
  }
  // В каждом слое выбора один слот зарезервирован под бой, остальные — «особые».
  // Если мест под особые узлы меньше обязательной программы — расширяем слой до трёх узлов.
  const capacity = () => CHOICE_LAYERS.reduce((s, l) => s + counts[l] - 1, 0);
  for (const l of shuffled(CHOICE_LAYERS, random)) {
    if (capacity() >= MANDATORY_SPECIALS) break;
    if (counts[l] === 2) counts[l] = 3;
  }
  return counts;
}

/* Колонки слоя: 3 узла — [0,1,2]; 2 узла — края [0,2] или центр+край [1,2]. */
function layoutColumns(count, random) {
  if (count >= 3) return [0, 1, 2];
  if (count === 2) return random() < 0.5 ? [0, 2] : [1, 2];
  return [0];
}

/* Слои с пустыми (type: null) узлами; старт и босс назначены сразу. */
function createLayers(random) {
  const counts = layoutCounts(random);
  const layers = [];
  let id = 0;
  for (let l = 0; l < MAP_LAYERS; l++) {
    const cols = l === 0 || l === MAP_LAYERS - 1 ? [0] : layoutColumns(counts[l], random);
    layers.push(cols.map(col => ({ id: 'n' + (id++), layer: l, col, type: null, links: [], visited: false, x: 0, y: 0 })));
  }
  layers[0][0].type = 'battle';                 // стартовый бой
  layers[MAP_LAYERS - 1][0].type = 'boss';      // босс акта
  return layers;
}

/* ===== Назначение типов узлов =====
   Правила:
   - в каждом слое выбора есть бой: один слот слоя всегда остаётся под бой;
   - в первом слое выбора всегда есть лавка, элита и сокровищница — не раньше слоя 2;
   - в одном слое не больше одного узла каждого особого типа;
   - лавок ровно 2, костров 2–3, элита/сокровищница 1–2 (NODE_LIMITS);
   - однотипные узлы разносятся по слоям и колонкам, чтобы маршруты не повторялись:
     бой → лавка → бой → костёр, бой → элита → сокровищница и т.п. */

function specialNodes(layerNodes) {
  return layerNodes.filter(n => n.type && n.type !== 'battle');
}

function hasTypeInLayer(layers, l, type) {
  return !!layers[l] && layers[l].some(n => n.type === type);
}

function layerCanHost(layers, l, type) {
  const nodes = layers[l];
  if (!nodes || !nodes.length) return false;
  if (nodes.some(n => n.type === type)) return false;       // один узел такого типа на слой
  return specialNodes(nodes).length < nodes.length - 1;     // хотя бы один слот остаётся под бой
}

/* Ставит особый узел в слой: слот выбирается случайно среди самых «далёких»
   от однотипных узлов соседних слоёв (меньше поводов для прямой связи shop → shop). */
function placeSpecial(layers, l, type, random) {
  if (!layerCanHost(layers, l, type)) return null;
  const free = layers[l].filter(n => !n.type);
  const penalty = node => {
    let p = 0;
    for (const other of [...(layers[l - 1] || []), ...(layers[l + 1] || [])]) {
      if (other.type === type && Math.abs(other.col - node.col) <= 1) p++;
    }
    return p;
  };
  const best = Math.min(...free.map(penalty));
  const pool = free.filter(n => penalty(n) === best);
  const slot = pool[Math.floor(random() * pool.length) % pool.length];
  slot.type = type;
  return slot;
}

/* Выбирает слой по весам (с учётом вместимости) и ставит туда особый узел.
   spread: предпочитать слои, не соседние с уже занятыми этим же типом. */
function placeMandatory(layers, type, weights, random, options = {}) {
  const candidates = Object.keys(weights).map(Number).filter(l => weights[l] > 0 && layerCanHost(layers, l, type));
  if (!candidates.length) return null;
  let pool = candidates;
  if (options.spread) {
    const spreadPool = candidates.filter(l => !hasTypeInLayer(layers, l - 1, type) && !hasTypeInLayer(layers, l + 1, type));
    if (spreadPool.length) pool = spreadPool;
  }
  let total = 0;
  for (const l of pool) total += weights[l];
  let r = random() * total;
  let chosen = pool[pool.length - 1];
  for (const l of pool) {
    r -= weights[l];
    if (r < 0) { chosen = l; break; }
  }
  return placeSpecial(layers, chosen, type, random);
}

function assignTypes(layers, random) {
  // 1) Обязательная программа: 2 лавки (первая — в слое 1), элита, сокровищница, 2–3 костра.
  placeMandatory(layers, 'shop', MANDATORY_WEIGHTS.shopFirst, random);
  placeMandatory(layers, 'shop', MANDATORY_WEIGHTS.shopSecond, random);
  placeMandatory(layers, 'elite', MANDATORY_WEIGHTS.elite, random);
  placeMandatory(layers, 'treasure', MANDATORY_WEIGHTS.treasure, random);
  const campfires = random() < 0.45 ? 3 : 2;
  for (let k = 0; k < campfires; k++) {
    placeMandatory(layers, 'campfire', MANDATORY_WEIGHTS.campfire, random, { spread: true });
  }
  // 2) Остальные слоты: бой или (в пределах лимитов) ещё один особый узел.
  //    Последний свободный слот слоя неизбежно становится боем — сражение есть в каждом слое.
  const counts = {};
  for (const layer of layers) for (const n of layer) if (n.type) counts[n.type] = (counts[n.type] || 0) + 1;
  for (const l of CHOICE_LAYERS) {
    for (const node of layers[l]) {
      if (node.type) continue;
      const layerNodes = layers[l];
      const canSpecial = specialNodes(layerNodes).length < layerNodes.length - 1;
      const weights = { battle: EXTRA_TYPE_WEIGHTS.battle, campfire: 0, elite: 0, treasure: 0 };
      if (canSpecial) {
        const spreadFire = !hasTypeInLayer(layers, l - 1, 'campfire') && !hasTypeInLayer(layers, l + 1, 'campfire');
        if ((counts.campfire || 0) < NODE_LIMITS.campfire.max && spreadFire) weights.campfire = EXTRA_TYPE_WEIGHTS.campfire;
        if ((counts.elite || 0) < NODE_LIMITS.elite.max) weights.elite = EXTRA_TYPE_WEIGHTS.elite;
        if ((counts.treasure || 0) < NODE_LIMITS.treasure.max) weights.treasure = EXTRA_TYPE_WEIGHTS.treasure;
      }
      node.type = pickWeighted(random, weights);
      counts[node.type] = (counts[node.type] || 0) + 1;
    }
  }
}

/* ===== Связи между слоями =====
   Правила:
   - старт ведёт во все узлы слоя 1, все узлы слоя 5 ведут к боссу;
   - из каждого узла (кроме слоя 5 и босса) есть ребро в бой следующего слоя;
   - у каждого узла (кроме старта) есть входящее ребро;
   - запрещены прямые рёбра shop → shop и campfire → campfire (NO_REPEAT_TYPES):
     бой есть в каждом слое, поэтому источник без повтора находится всегда;
   - рёбра выбираются по близости колонок и «слева направо», чтобы пути меньше пересекались. */

function allowedEdge(from, to) {
  return !(NO_REPEAT_TYPES.includes(from.type) && from.type === to.type);
}

// Компаратор для сортировки узлов по колонке (и id — для детерминированности).
function byColAsc(a, b) {
  if (a.col !== b.col) return a.col - b.col;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

// Взвешенный выбор узла: ближе к колонке col — вероятнее; bias(n) — доп. множитель.
function pickNear(random, list, col, bias) {
  if (!list.length) return null;
  let total = 0;
  const weighted = list.map(n => {
    const w = (1 / (1 + Math.abs(n.col - col) * 1.5)) * (bias ? bias(n) : 1);
    total += w;
    return { n, w };
  });
  let r = random() * total;
  for (const x of weighted) {
    r -= x.w;
    if (r < 0) return x.n;
  }
  return weighted[weighted.length - 1].n;
}

// Пересекаются ли два ребра между слоями: (a1→b1) и (a2→b2) — если порядок колонок обратный.
function edgesCross(aFrom, aTo, bFrom, bTo) {
  if (aFrom === bFrom || aTo === bTo) return false;
  return (aFrom.col - bFrom.col) * (aTo.col - bTo.col) < 0;
}

/* Связи между двумя соседними слоями выбора. */
function linkLayerPair(layers, l, random) {
  const upper = layers[l + 1];
  const lower = layers[l].slice().sort(byColAsc);
  const battles = upper.filter(n => n.type === 'battle');
  const edges = [];                        // уже проведённые рёбра — новые не должны их пересекать
  const addEdge = (from, to) => {
    if (!from || !to || from.links.includes(to.id)) return false;
    from.links.push(to.id);
    edges.push({ from, to });
    return true;
  };
  const crossing = (from, to) => edges.some(e => edgesCross(from, to, e.from, e.to));
  for (const node of lower) {
    node.links = [];
    // 1) Бой следующего слоя — обязательное ребро («нельзя прокрасться мимо сражений»)
    const freeBattles = battles.filter(n => !crossing(node, n));
    const battleTarget = pickNear(random, freeBattles.length ? freeBattles : battles, node.col);
    addEdge(node, battleTarget);
    // 2) Второе ребро — разнообразие маршрутов; разные типы предпочтительнее (бой → лавка/костёр/элита).
    //    Если все варианты пересекают уже проведённые рёбра — ребро не добавляем (карта чище).
    if (random() < EXTRA_LINK_CHANCE) {
      const others = upper.filter(n => allowedEdge(node, n) && !node.links.includes(n.id) && !crossing(node, n));
      const extra = pickNear(random, others, node.col, n => (n.type === node.type ? 0.35 : 1.3));
      addEdge(node, extra);
    }
  }
  // 3) Входящее ребро каждому узлу верхнего слоя (повтор типа исключён: в нижнем слое есть бой)
  for (const up of upper) {
    if (lower.some(n => n.links.includes(up.id))) continue;
    const sources = lower.filter(n => allowedEdge(n, up));
    const clean = sources.filter(n => !crossing(n, up));
    const from = pickNear(random, clean.length ? clean : sources, up.col, n => 1 / (1 + n.links.length));
    addEdge(from, up);
  }
}

/* Разнообразие маршрутов: элита перед сокровищницей иногда ведёт прямо в неё
   (бой → элита → сокровищница). Ребро не добавляем, если оно пересечёт уже проведённые. */
function linksForDiversity(layers, random) {
  for (let l = 1; l < LAST_CHOICE_LAYER; l++) {
    const elite = layers[l].find(n => n.type === 'elite');
    const treasure = layers[l + 1].find(n => n.type === 'treasure');
    if (!elite || !treasure) continue;
    if (elite.links.includes(treasure.id) || elite.links.length >= MAX_LINKS) continue;
    if (!allowedEdge(elite, treasure)) continue;
    const crosses = layers[l].some(src => (src.links || []).some(id => {
      const dst = layers[l + 1].find(n => n.id === id);
      return !!dst && edgesCross(elite, treasure, src, dst);
    }));
    if (crosses) continue;
    if (random() < 0.6) elite.links.push(treasure.id);
  }
}

function linkLayers(layers, random) {
  layers[0][0].links = layers[1].map(n => n.id);                        // старт → весь слой 1
  for (let l = 1; l < LAST_CHOICE_LAYER; l++) linkLayerPair(layers, l, random);
  const boss = layers[MAP_LAYERS - 1][0];
  for (const node of layers[LAST_CHOICE_LAYER]) node.links = [boss.id];  // слой 5 → босс
  linksForDiversity(layers, random);
}

/*
 * generateMap({ act, random }) → карта акта.
 * nodes: [{ id, layer, col, type, links: [id], visited, x, y }] — x/y в процентах (0..100) для рендера.
 * Слой 0 лежит внизу (y ~ 86%), босс — наверху (y ~ 12%).
 * Невалидная карта (см. validateMap) перегенерируется — с инъектированным random это
 * остаётся детерминированным.
 */
function buildMapOnce(options) {
  const act = Math.max(1, options.act || 1);
  const random = typeof options.random === 'function' ? options.random : Math.random;

  const layers = createLayers(random);
  assignTypes(layers, random);
  linkLayers(layers, random);

  // Позиции для рендера: y слоя 0 внизу (босс сверху), x по колонке с лёгким джиттером
  const nodes = layers.flat();
  for (const node of nodes) {
    const colsInLayer = layers[node.layer].length;
    // y в 12..86% — края не режут кружки узлов (узел 42-50px)
    node.y = 86 - node.layer * ((86 - 12) / (MAP_LAYERS - 1));
    // колонка → позиция: 0 — левый край, 1 — центр, 2 — правый край (не зависит от числа узлов в слое)
    node.x = colsInLayer === 1
      ? 50
      : (node.col <= 0 ? 22 : (node.col === 1 ? 50 : 78)) + (random() * 10 - 5);
    node.x = Math.max(14, Math.min(86, node.x));
  }

  return {
    act,
    nodes,
    startId: layers[0][0].id,
    bossId: layers[MAP_LAYERS - 1][0].id,
    currentId: layers[0][0].id,
    generatedLinks: nodes.flatMap(n => n.links.map(to => ({ from: n.id, to }))),
  };
}

/* Все нарушения правил карты (пустой массив — карта валидна). Используется генератором
   и тестами/статистикой. */
export function validateMap(map) {
  const problems = [];
  const nodes = (map && map.nodes) || [];
  if (!nodes.length) return ['пустая карта'];
  const layers = new Map();
  for (const n of nodes) {
    if (!layers.has(n.layer)) layers.set(n.layer, []);
    layers.get(n.layer).push(n);
  }
  const counts = {};
  for (const n of nodes) counts[n.type] = (counts[n.type] || 0) + 1;
  const start = nodes.find(n => n.id === map.startId);
  const boss = nodes.find(n => n.id === map.bossId);
  if ((layers.get(0) || []).length !== 1) problems.push('слой 0: должен быть один старт');
  if ((layers.get(MAP_LAYERS - 1) || []).length !== 1) problems.push('слой босса: должен быть один узел');
  if (!start || start.type !== 'battle' || start.layer !== 0) problems.push('старт — бой в слое 0');
  if (!boss || boss.type !== 'boss' || boss.layer !== MAP_LAYERS - 1) problems.push('босс — в последнем слое');
  for (const [type, lim] of Object.entries(NODE_LIMITS)) {
    const c = counts[type] || 0;
    if (c < lim.min) problems.push(`мало узлов «${type}»: ${c} < ${lim.min}`);
    if (c > lim.max) problems.push(`много узлов «${type}»: ${c} > ${lim.max}`);
  }
  if (!nodes.some(n => n.layer === 1 && n.type === 'shop')) problems.push('в слое 1 нет лавки');
  if (nodes.some(n => n.layer === 1 && (n.type === 'elite' || n.type === 'treasure'))) {
    problems.push('элита/сокровищница не раньше слоя 2');
  }
  for (const l of CHOICE_LAYERS) {
    if (!nodes.some(n => n.layer === l && n.type === 'battle')) problems.push(`в слое ${l} нет боя`);
  }
  const byId = new Map(nodes.map(n => [n.id, n]));
  const incoming = new Set();
  for (const n of nodes) {
    if (n.id === map.bossId) continue;
    if (!n.links || !n.links.length) problems.push(`у узла ${n.id} нет продолжения пути`);
    for (const to of n.links || []) {
      incoming.add(to);
      const b = byId.get(to);
      if (!b) { problems.push(`узел ${n.id} ссылается на несуществующий ${to}`); continue; }
      if (b.layer !== n.layer + 1) problems.push(`${n.id} → ${b.id}: связь не на следующий слой`);
      if (NO_REPEAT_TYPES.includes(n.type) && n.type === b.type) {
        problems.push(`${n.id} → ${b.id}: повтор «${n.type}»`);
      }
    }
  }
  for (const n of nodes) {
    if (n.id !== map.startId && !incoming.has(n.id)) problems.push(`у узла ${n.id} нет входящего ребра`);
  }
  // достижимость всех узлов от старта
  const seen = new Set([map.startId]);
  let frontier = [map.startId];
  while (frontier.length) {
    frontier = frontier
      .flatMap(id => (byId.get(id) || { links: [] }).links)
      .filter(id => !seen.has(id) && seen.add(id));
  }
  if (seen.size !== nodes.length) problems.push(`не все узлы достижимы: ${seen.size}/${nodes.length}`);
  // из каждого узла (кроме слоя 5 и босса) можно шагнуть в бой следующего слоя
  for (const n of nodes) {
    if (n.layer >= LAST_CHOICE_LAYER) continue;
    if (!(n.links || []).some(id => (byId.get(id) || {}).type === 'battle')) {
      problems.push(`из узла ${n.id} нельзя шагнуть в бой`);
    }
  }
  return problems;
}

// Прямые рёбра-повторы запрещённых типов (shop → shop, campfire → campfire).
export function repeatTypeEdges(map) {
  const byId = new Map(((map && map.nodes) || []).map(n => [n.id, n]));
  const out = [];
  for (const n of (map && map.nodes) || []) {
    for (const to of n.links || []) {
      const b = byId.get(to);
      if (b && NO_REPEAT_TYPES.includes(n.type) && n.type === b.type) out.push({ from: n.id, to: b.id, type: n.type });
    }
  }
  return out;
}

export function generateMap(options = {}) {
  let map = buildMapOnce(options);
  for (let attempt = 0; attempt < 6 && validateMap(map).length > 0; attempt++) {
    map = buildMapOnce(options);
  }
  return map;
}

export function nodeAt(map, id) {
  return (map && map.nodes || []).find(n => n.id === id) || null;
}

/* Узлы, доступные для выбора: связанные с текущим и ещё не посещённые. */
export function availableNodes(map) {
  const cur = nodeAt(map, map.currentId);
  if (!cur) return [];
  return cur.links
    .map(id => nodeAt(map, id))
    .filter(n => n && !n.visited);
}

/* Переход в узел (вызывается только для доступного узла). */
export function enterMapNode(map, id) {
  const node = nodeAt(map, id);
  if (!node || node.visited) return false;
  if (!availableNodes(map).some(n => n.id === id)) return false;
  node.visited = true;
  map.currentId = id;
  return true;
}

/* Пройден ли босс текущей карты. */
export function bossBeaten(map) {
  const boss = nodeAt(map, map.bossId);
  return !!boss && boss.visited;
}

// Число боёв (battle/elite/boss), пройденных в карте, — для статистики.
export function battlesVisited(map) {
  return map.nodes.filter(n => n.visited && (n.type === 'battle' || n.type === 'elite' || n.type === 'boss')).length;
}
