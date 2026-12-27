/* ===== Версионный снимок партии (P1.1) =====
   Чистые функции без DOM и без импорта state.js: снимок отдельным ключом (pyat_run) через
   адаптер, формат localStorage['pyat_save'] v2 НЕ меняется (там только кампания).

   Конверт: { v: 1, camp: { lives, wins, best }, data: {...}, chk: '<fnv1a>' }
     - v — версия снимка (неизвестная версия → снимок не применяется);
     - camp — состояние кампании на момент записи: при загрузке сверяется с текущим,
       поэтому снимок от другой кампании (после новой кампании/смерти) не применится;
     - chk — контрольная сумма данных: ловит прерванную/частичную запись.

   В снимок попадает только устойчивое состояние (фазы battle/draft/pick/map/shop/campfire/
   gameover): НЕ пишутся промежуточный расчёт залпа, DOM, функции, таймеры и анимации. */
import { makeTile, tileDef } from './board.js';

export const SNAPSHOT_VERSION = 1;

// FNV-1a (32 бита) по строке — быстрая и стабильная контрольная сумма.
export function checksum(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ('0000000' + h.toString(16)).slice(-8);
}

// Запись плитки: id + точные силы (power/boost уже включают заточку копии и реликвии) + «Прицел».
export function tileRecord(tile) {
  if (!tile || !tile.id) return null;
  const rec = { id: tile.id };
  if (Number.isFinite(tile.power)) rec.power = tile.power;
  if (Number.isFinite(tile.boost)) rec.boost = tile.boost;
  if (tile.aimBonus) rec.aimBonus = tile.aimBonus;
  return rec;
}

// Обратная сборка плитки: новый экземпляр с теми же характеристиками (силы возвращаем как были).
export function restoreTile(rec) {
  if (!rec || !tileDef(rec.id)) return null;
  const tile = makeTile(rec.id, { upgrades: {}, up: 0, meta: { rareBought: {} } });
  if (!tile) return null;
  if (Number.isFinite(rec.power)) tile.power = rec.power;
  if (Number.isFinite(rec.boost)) tile.boost = rec.boost;
  if (Number.isFinite(rec.aimBonus) && rec.aimBonus) tile.aimBonus = rec.aimBonus;
  return tile;
}

export function gridRecord(grid) {
  return Array.isArray(grid) ? grid.map(tileRecord) : [];
}

export function restoreGrid(records) {
  if (!Array.isArray(records)) return [];
  return records.map(rec => (rec ? restoreTile(rec) : null));
}

// Профиль забега (meta) без геттеров кампании: wins/best/sound живут в кампании.
export function metaRecord(meta) {
  const skills = [];
  for (const id of Object.keys(meta.skills || {})) skills.push([id, meta.skills[id]]); // порядок = слоты
  return {
    gold: meta.gold || 0,
    luck: meta.luck || 0,
    itemLv: { ...(meta.itemLv || {}) },
    rareBought: { ...(meta.rareBought || {}) },
    skills,
    inventory: (meta.inventory || []).map(it => ({ ...it })),
    freeRerolls: meta.freeRerolls || 0,
    upgrades: { ...(meta.upgrades || {}) },
  };
}

export function runRecord(run) {
  return {
    wins: run.wins || 0,
    turns: run.turns || 0,
    damageDealt: run.damageDealt || 0,
    damageTaken: run.damageTaken || 0,
    goldEarned: run.goldEarned || 0,
    itemsBought: run.itemsBought || 0,
    defeatReason: run.defeatReason || '',
    map: run.map ? JSON.parse(JSON.stringify(run.map)) : null,
    deck: Array.isArray(run.deck) ? run.deck.slice() : [],
    deckUps: Array.isArray(run.deckUps) ? run.deckUps.slice() : [],
    smithUsed: run.smithUsed || 0,
    shopsVisited: run.shopsVisited || 0,
    draftsTaken: run.draftsTaken || 0,
    lifeSpent: !!run.lifeSpent,
  };
}

// Снимок состояния боя/фазы. tempCurse хранит ИНДЕКС проклятия в сетке (ссылка на объект
// восстанавливается при загрузке) и запись исходной плитки — она в сетке не лежит.
export function stateRecord(state) {
  const curseIdx = state.tempCurse && Array.isArray(state.grid)
    ? state.grid.indexOf(state.tempCurse.curseTile) : -1;
  return {
    grid: gridRecord(state.grid),
    pinIndex: state.pin ? state.grid.indexOf(state.pin) : -1,
    rune: state.rune || null,
    runeXP: { ...state.runeXP },
    movesLeft: state.movesLeft || 0,
    maxMoves: state.maxMoves || 0,
    playerHp: state.playerHp || 0,
    playerMaxHp: state.playerMaxHp || 0,
    enemy: state.enemy ? { ...state.enemy } : null,
    enemyHp: state.enemyHp || 0,
    enemyMaxHp: state.enemyMaxHp || 0,
    enemyAtk: state.enemyAtk || 0,
    enemyShield: state.enemyShield || 0,
    block: state.block || 0,
    enemyPoison: { ...(state.enemyPoison || { dmg: 0, turns: 0 }) },
    enemyFrost: { ...(state.enemyFrost || { amt: 0, turns: 0 }) },
    playerPoison: { ...(state.playerPoison || { dmg: 0, turns: 0 }) },
    nextMovePenalty: state.nextMovePenalty || 0,
    enemyAtkCut: state.enemyAtkCut || 0,
    reflectNext: !!state.reflectNext,
    enemyStun: !!state.enemyStun,
    phoenixUsed: !!state.phoenixUsed,
    talismanUsed: !!state.talismanUsed,
    skillUses: { ...(state.skillUses || {}) },
    skillCooldown: { ...(state.skillCooldown || {}) },
    swapsLeft: state.swapsLeft || 0,
    turn: state.turn || 1,
    gameOver: !!state.gameOver,
    phase: state.phase || 'battle',
    draft: state.draft ? { ...state.draft, offers: (state.draft.offers || []).slice() } : null,
    pick: state.pick ? { ...state.pick } : null,
    // Прилавок сохраняем ссылками на каталог (id + уровень): сами товары восстанавливаются из каталога.
    shopOffers: (state.shopOffers || []).map(o => ({ id: o.id, lv: o.lv || 1 })),
    shopRerolls: state.shopRerolls || 0,
    tempCurse: curseIdx >= 0 && state.tempCurse
      ? { curseIdx, originalTile: tileRecord(state.tempCurse.originalTile), turnsLeft: state.tempCurse.turnsLeft }
      : null,
    tutorial: state.tutorial ? JSON.parse(JSON.stringify(state.tutorial)) : null,
  };
}

export function captureRun({ state, meta, run, campaign }) {
  return {
    v: SNAPSHOT_VERSION,
    camp: { lives: campaign.lives, wins: campaign.wins, best: campaign.best },
    data: {
      meta: metaRecord(meta),
      run: runRecord(run),
      state: stateRecord(state),
    },
  };
}

// Сериализация с контрольной суммой (одна строка — запись атомарна для localStorage).
export function encodeSnapshot(snapshot) {
  const payload = { ...snapshot, chk: checksum(JSON.stringify(snapshot.data)) };
  return JSON.stringify(payload);
}

// Разбор и проверка конверта. Возвращает { ok: true, snapshot } либо { ok: false, reason }.
export function decodeSnapshot(raw) {
  if (raw === null || raw === undefined || raw === '') return { ok: false, reason: 'empty' };
  let parsed;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (e) {
    return { ok: false, reason: 'broken-json' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, reason: 'broken-json' };
  if (parsed.v !== SNAPSHOT_VERSION) return { ok: false, reason: 'unknown-version', version: parsed.v };
  if (!parsed.camp || typeof parsed.camp !== 'object') return { ok: false, reason: 'incomplete' };
  if (!parsed.data || typeof parsed.data !== 'object') return { ok: false, reason: 'incomplete' };
  if (!parsed.chk) return { ok: false, reason: 'incomplete' }; // запись прервана — суммы нет
  if (parsed.chk !== checksum(JSON.stringify(parsed.data))) return { ok: false, reason: 'checksum' };
  const d = parsed.data;
  if (!d.meta || !d.run || !d.state) return { ok: false, reason: 'incomplete' };
  if (!Array.isArray(d.state.grid) || d.state.grid.length !== 16) return { ok: false, reason: 'incomplete' };
  if (!Array.isArray(d.run.deck) || d.run.deck.length !== 15) return { ok: false, reason: 'incomplete' };
  if (!d.state.enemy || typeof d.state.enemy !== 'object') return { ok: false, reason: 'incomplete' };
  return { ok: true, snapshot: parsed };
}

// Снимок относится к ТЕКУЩЕМУ состоянию кампании: жизни, счётчик врагов кампании и рекорд
// должны совпадать (кампания не сменилась и не пережила смертей после записи).
export function snapshotMatchesCampaign(snapshot, campaign) {
  if (!snapshot || !snapshot.camp || !campaign) return false;
  return Number(snapshot.camp.lives) === Number(campaign.lives)
    && Number(snapshot.camp.wins) === Number(campaign.wins)
    && Number(snapshot.camp.best) === Number(campaign.best);
}

// Короткое описание снимка для окна «Продолжить»: акт, бой, ход, фаза.
export function snapshotSummary(snapshot) {
  const d = snapshot && snapshot.data;
  if (!d) return '';
  const st = d.state;
  const run = d.run;
  const act = (run.map && run.map.act) || 1;
  const battle = (run.wins || 0) + 1;
  const phases = {
    battle: 'бой', draft: 'выбор трофея', pick: 'выбор плитки', map: 'карта',
    shop: 'лавка', campfire: 'костёр', gameover: 'экран итогов',
  };
  const phase = phases[st.phase] || st.phase;
  const parts = [`Акт ${act}`, `бой ${battle}`, `ход ${st.turn || 1}`, `фаза: ${phase}`];
  if (st.enemy && st.enemy.name) parts.push(st.enemy.name);
  return parts.join(' · ');
}
