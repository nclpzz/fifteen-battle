// Статистика генерации карты акта: количество узлов по типам, прямые повторы
// (shop → shop / campfire → campfire), валидность маршрутов, пересечения рёбер.
// Запуск: node tests/stats.map.mjs [N=2000] [--act=1]
// Код возврата 1, если хотя бы одна карта невалидна или найден прямой повтор.
import {
  generateMap, mulberry32, validateMap, repeatTypeEdges,
  NODE_LIMITS, NO_REPEAT_TYPES, MAP_LAYERS, nodeAt,
} from '../src/game/map.js';

const args = process.argv.slice(2);
const N = Math.max(1, Math.min(10000, parseInt(args.find(a => /^\d+$/.test(a)) || '2000', 10)));
const actArg = args.find(a => a.startsWith('--act='));
const FIXED_ACT = actArg ? parseInt(actArg.slice(6), 10) : 0;

const TYPES = ['battle', 'elite', 'shop', 'campfire', 'treasure', 'boss'];

/* Все маршруты старт → босс: перебор по рёбрам (слоёв всего 7, путей немного). */
function allRoutes(map) {
  const routes = [];
  const walk = (id, trail) => {
    const node = nodeAt(map, id);
    if (!node) return;
    const next = trail.concat(node);
    if (id === map.bossId) { routes.push(next); return; }
    for (const to of node.links) walk(to, next);
  };
  walk(map.startId, []);
  return routes;
}

const counts = {};
for (const t of TYPES) counts[t] = { sum: 0, max: 0, min: Infinity };
const typeDist = {};
for (const t of TYPES) typeDist[t] = {};
const repeatHit = {};
for (const t of NO_REPEAT_TYPES) repeatHit[t] = 0;
let mapsWithAnyRepeat = 0, mapsWithShopRepeat = 0, mapsWithFireRepeat = 0;
let invalidMaps = 0;
const invalidExamples = [];
let routesSum = 0, routesMin = Infinity, routesMax = 0;
let safeRoutesMaps = 0;         // карты, где есть маршрут без боёв между стартом и боссом
let edgesSum = 0, crossingsSum = 0, crossingsMax = 0;
let eliteTreasureSeqMaps = 0;
let shortestRoute = 0;
const layersSum = {};

for (let i = 0; i < N; i++) {
  const act = FIXED_ACT || (1 + (i % 3));
  const map = generateMap({ act, random: mulberry32(1 + i * 7919) });
  const problems = validateMap(map);
  if (problems.length) {
    invalidMaps++;
    if (invalidExamples.length < 5) invalidExamples.push({ seed: 1 + i * 7919, problems });
  }
  const mapCounts = {};
  for (const n of map.nodes) mapCounts[n.type] = (mapCounts[n.type] || 0) + 1;
  for (const t of TYPES) {
    const c = mapCounts[t] || 0;
    counts[t].sum += c;
    counts[t].max = Math.max(counts[t].max, c);
    counts[t].min = Math.min(counts[t].min, c);
    typeDist[t][c] = (typeDist[t][c] || 0) + 1;
  }
  const repeats = repeatTypeEdges(map);
  if (repeats.length) mapsWithAnyRepeat++;
  if (repeats.some(r => r.type === 'shop')) mapsWithShopRepeat++;
  if (repeats.some(r => r.type === 'campfire')) mapsWithFireRepeat++;
  for (const r of repeats) repeatHit[r.type]++;

  // маршруты: валидность и «слишком безопасные» пути
  const routes = allRoutes(map);
  routesSum += routes.length;
  routesMin = Math.min(routesMin, routes.length);
  routesMax = Math.max(routesMax, routes.length);
  let hasSafe = false;
  for (const route of routes) {
    const inner = route.slice(1, -1);
    if (inner.every(n => n.type !== 'battle' && n.type !== 'elite')) hasSafe = true;
    for (let k = 1; k < route.length; k++) {
      if (NO_REPEAT_TYPES.includes(route[k].type) && route[k - 1].type === route[k].type) {
        repeatHit[route[k].type]++;   // повтор на реальном маршруте = прямой повтор по ребру
      }
    }
  }
  if (hasSafe) safeRoutesMaps++;
  shortestRoute += routes.reduce((s, r) => Math.min(s, r.length), Infinity) / N;

  // элита → сокровищница: есть ли на карте ребро элиты в сокровищницу
  const elite = map.nodes.find(n => n.type === 'elite');
  if (elite && elite.links.some(id => nodeAt(map, id).type === 'treasure')) eliteTreasureSeqMaps++;

  // пересечения рёбер внутри пар соседних слоёв (по координатам x)
  const byLayer = new Map();
  for (const n of map.nodes) {
    if (!byLayer.has(n.layer)) byLayer.set(n.layer, []);
    byLayer.get(n.layer).push(n);
  }
  let crossings = 0;
  for (let l = 0; l < MAP_LAYERS - 1; l++) {
    const edges = [];
    for (const n of byLayer.get(l) || []) {
      for (const to of n.links) edges.push({ a: n, b: nodeAt(map, to) });
    }
    for (let i = 0; i < edges.length; i++) {
      for (let j = i + 1; j < edges.length; j++) {
        const e1 = edges[i], e2 = edges[j];
        if (e1.a.id === e2.a.id || e1.b.id === e2.b.id) continue;
        if ((e1.a.x - e2.a.x) * (e1.b.x - e2.b.x) < 0) crossings++;
      }
    }
  }
  crossingsSum += crossings;
  crossingsMax = Math.max(crossingsMax, crossings);
  edgesSum += map.generatedLinks.length;
  for (const n of map.nodes) layersSum[n.layer] = (layersSum[n.layer] || 0) + 1;
}

const f = (x, d = 2) => Number(x).toFixed(d);
const pct = x => f(100 * x / N, 1) + '%';

console.log(`=== Карта акта: статистика по ${N} картам${FIXED_ACT ? ` (акт ${FIXED_ACT})` : ' (акты 1–3)'} ===`);
console.log('тип         среднее   макс   мин   распределение');
for (const t of TYPES) {
  const dist = Object.entries(typeDist[t]).sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([k, v]) => `${k}:${(100 * v / N).toFixed(0)}%`).join(' ');
  console.log(
    t.padEnd(11),
    f(counts[t].sum / N).padStart(7),
    String(counts[t].max).padStart(6),
    String(counts[t].min === Infinity ? 0 : counts[t].min).padStart(5),
    '  ' + dist,
  );
}
const lim = Object.entries(NODE_LIMITS).map(([t, l]) => `${t} ${l.min}–${l.max}`).join(', ');
console.log(`\nлимиты: ${lim}`);
console.log(`прямые повторы shop → shop:        ${pct(mapsWithShopRepeat)} карт (${repeatHit.shop} рёбер)`);
console.log(`прямые повторы campfire → campfire: ${pct(mapsWithFireRepeat)} карт (${repeatHit.campfire} рёбер)`);
console.log(`хотя бы один прямой повтор:         ${pct(mapsWithAnyRepeat)} карт`);
console.log(`\nвалидных карт: ${N - invalidMaps}/${N}` + (invalidMaps ? ` (ошибок ${invalidMaps})` : ''));
for (const ex of invalidExamples) console.log(`  seed ${ex.seed}: ${ex.problems.join('; ')}`);
console.log(`маршрутов старт → босс: среднее ${f(routesSum / N)}, мин ${routesMin}, макс ${routesMax}`);
console.log(`средняя длина кратчайшего маршрута: ${f(shortestRoute)} узлов`);
console.log(`карт с «безопасным» маршрутом без боёв: ${pct(safeRoutesMaps)}`);
console.log(`карт с ребром элита → сокровищница: ${pct(eliteTreasureSeqMaps)}`);
console.log(`рёбер на карту: среднее ${f(edgesSum / N)}, пересечений в слое: среднее ${f(crossingsSum / N)}, макс ${crossingsMax}`);
console.log(`среднее число узлов в слоях: ${Object.entries(layersSum).map(([l, v]) => `${l}:${f(v / N, 1)}`).join(' ')}`);

if (invalidMaps > 0 || mapsWithAnyRepeat > 0) {
  console.error('\n❌ ПРОВАЛ: невалидные карты или прямые повторы найдены');
  process.exit(1);
}
console.log('\n✅ все карты валидны, прямых повторов shop → shop и campfire → campfire нет');

