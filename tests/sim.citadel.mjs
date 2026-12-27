// Парные стартовые бои. Одинаковые колоды и раскладки, жадный поиск на два сдвига.
import {installDomStub, loadStateModule, hideOverlayElements} from './dom-stub.mjs';
import {isAdjacent} from '../src/game/board.js';
import {runePlan, RUNES, forecastTurn} from '../src/game/combat.js';
import {firstShopSwapPromise} from '../src/game/shop.js';
import {mulberry32} from '../src/game/map.js';
import assert from 'node:assert/strict';

installDomStub();
const s = await loadStateModule('citadel-bot');
hideOverlayElements(['continueOverlay', 'campaignOverlay', 'deckOverlay']);
s.init();
s.skipTutorial(); // одинаковые условия и для первой пары
const count = Number(process.argv[2]) || 100;

function bestMove(st, tactics) {
  let best = {value:-Infinity};
  function tryGrid(grid, path) {
    const candidate = {...st, grid, movesLeft: st.movesLeft - path.length};
    for (const rune of tactics ? [null, ...RUNES.map(r=>r.id)] : [null]) {
      if (rune && !runePlan(candidate,rune).bonus) continue;
      const f = forecastTurn({...candidate,rune},s.meta);
      const t = f.totals;
      const value = t.hpDamage.expected + t.block*.25 + t.heal*.7 - t.incomingLoss + t.gold*.1 + 8*t.killChance;
      if (value > best.value + 1e-6) best = { value, path, rune };
    }
    if (path.length >= 2 || path.length >= st.movesLeft) return;
    const gap = grid.indexOf(null);
    for (let i=0;i<16;i++) {
      if (!isAdjacent(i,gap)) continue;
      const next = grid.slice();
      next[gap] = grid[i]; next[i] = null;
      tryGrid(next, [...path,i]);
    }
  }
  tryGrid(st.grid,[]);
  return best;
}
async function play(seed,tactics) {
  Math.random = mulberry32(seed);
  s.campaign.lives=3;
  s.meta.sound=false;
  s.init();
  const st = s.gameState;
  const start = st.grid.map(t=>t?.id);
  for (let i=0; i<50 && !st.gameOver; i++) {
    const best = bestMove(st,tactics);
    for (const index of best.path) s.onTileClick(index);
    if (st.rune !== best.rune) assert.ok(s.selectRune(best.rune || st.rune));
    const col = st.grid.findIndex(t=>t?.type === 'attack');
    if (tactics && col>=0 && col<4) assert.ok(s.togglePin(col));
    await s.endTurn();
  }
  return {start, won: st.phase==='draft', turns: s.runStats.turns, hp:st.playerHp, gold:s.meta.gold, swap: firstShopSwapPromise({meta:s.meta,run:s.runStats})?.enough};
}
const plain=[], upgraded=[];
const original = Math.random;
try {
  for(let i=0;i<count;i++) {
    const a = await play(i+1719,false), b = await play(i+1719,true);
    assert.deepEqual(a.start,b.start);
    plain.push(a); upgraded.push(b);
  }
} finally { Math.random = original; }
for (const data of [plain,upgraded]) {
  const wins = data.filter(x=>x.won);
  const mean = key => (wins.reduce((sum,x)=>sum+x[key],0)/wins.length).toFixed(2);
  console.log(data===plain?'Обычные сдвиги':'Руны и закрепление', wins.length+'/'+count,'побед, среди побед — ходов', mean('turns'),'HP',mean('hp'),'золота',mean('gold'),'Обмен доступен',wins.filter(x=>x.swap).length);
}
