/* ===== Навыки: чистые правила без DOM и без импорта state.js =====
   Слоты панели (SKILL_SLOTS = 4), уровни, заряды за бой, перезарядка в ходах,
   статусы (ready / cooldown / disabled / targeting), допустимые цели и миграция
   старой «Перчатки вора» (meta.itemLv.gauntlet → навык «Обмен»).
   Каталог и эффекты — src/data/skills.js; состояние — state.js; кнопки — render.js. */
import { SKILL_SLOTS, skillById, skillUsesAtLevel } from '../data/skills.js';

export const MAX_SKILL_SLOTS = SKILL_SLOTS;

// Предел уровня навыка = число уровней в costs (1..3).
export function skillMaxLv(skill) {
  if (!skill) return 0;
  if (Array.isArray(skill.costs) && skill.costs.length) return skill.costs.length;
  return skill.maxLv || 1;
}

// Уровень навыка у игрока: 0 — не куплен. Старый формат (true) читается как 1 уровень.
export function skillLevel(meta, id) {
  if (!meta || !meta.skills) return 0;
  const raw = meta.skills[id];
  if (raw === true) return 1;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1) return Math.floor(raw);
  return 0;
}

// Купленные навыки в порядке покупки (он же порядок слотов панели).
export function ownedSkillIds(meta) {
  if (!meta || !meta.skills || typeof meta.skills !== 'object') return [];
  return Object.keys(meta.skills).filter(id => skillById(id) && skillLevel(meta, id) > 0);
}

// Слоты панели: всегда 4 позиции; первый свободный слот — первый null.
export function skillSlots(meta) {
  const owned = ownedSkillIds(meta);
  const slots = [];
  for (let i = 0; i < MAX_SKILL_SLOTS; i++) slots.push(owned[i] || null);
  return slots;
}

export function firstFreeSkillSlot(meta) {
  const owned = ownedSkillIds(meta);
  return owned.length < MAX_SKILL_SLOTS ? owned.length : -1;
}

export function skillSlotOf(meta, id) {
  if (skillLevel(meta, id) <= 0) return -1;
  const idx = ownedSkillIds(meta).indexOf(id);
  return idx >= 0 && idx < MAX_SKILL_SLOTS ? idx : -1;
}

// Заряды за бой (uses на 1 уровне, +usesPerLv за уровень).
export function skillCharges(skill, level = 1) {
  return skillUsesAtLevel(skill, level);
}

// Перезарядка в ходах после применения (0 — без перезарядки).
export function skillCooldown(skill /*, level */) {
  return Math.max(0, (skill && skill.cooldown) || 0);
}

// Лимит применений в одном ходу (только у «Обмена»; 0 — лимита нет).
export function skillPerTurn(skill, level = 1) {
  if (!skill || !skill.perTurn) return 0;
  const per = skill.perTurnPerLv === undefined ? 1 : skill.perTurnPerLv;
  return Math.max(1, skill.perTurn + Math.max(0, level - 1) * per);
}

// Описание эффекта на уровне (для подсказок, лавки и рюкзака).
export function skillDesc(skill, level = 1) {
  if (!skill) return '';
  return typeof skill.lvText === 'function' ? skill.lvText(level) : (skill.desc || '');
}

/* Можно ли приобрести навык: 'new' — займёт первый свободный слот,
   'upgrade' — поднимет уровень (новый слот не занимается),
   'blocked' — все 4 слота заняты (no-slot) или уровень на максимуме (maxed). */
export function skillAcquireState(meta, skill) {
  if (!skill) return { ok: false, mode: 'blocked', reason: 'unknown', level: 0 };
  const level = skillLevel(meta, skill.id);
  const maxLv = skillMaxLv(skill);
  if (level >= maxLv) return { ok: false, mode: 'blocked', reason: 'maxed', level };
  if (level > 0) return { ok: true, mode: 'upgrade', level: level + 1 };
  const slot = firstFreeSkillSlot(meta);
  if (slot < 0) return { ok: false, mode: 'blocked', reason: 'no-slot', level: 0 };
  return { ok: true, mode: 'new', level: 1, slot };
}

export function canAcquireSkill(meta, skill) {
  return skillAcquireState(meta, skill).ok;
}

// Записать навык нужного уровня: занятие слота только для нового навыка,
// повторная покупка меняет уровень. Возвращает итоговый уровень (0 — не записан).
export function setSkillLevel(meta, id, level = 1) {
  if (!meta) return 0;
  const skill = skillById(id);
  if (!skill) return 0;
  if (!meta.skills || typeof meta.skills !== 'object') meta.skills = {};
  const lv = Math.min(Math.max(1, Math.floor(level)), skillMaxLv(skill));
  if (skillLevel(meta, id) <= 0 && firstFreeSkillSlot(meta) < 0) return 0; // слотов нет — не занимаем
  meta.skills[id] = lv;
  return lv;
}

// Заряды на новый бой для всех купленных навыков (сбрасываются в startBattle/init).
export function initialSkillUses(meta) {
  const uses = {};
  for (const id of ownedSkillIds(meta)) {
    const skill = skillById(id);
    uses[id] = skillCharges(skill, skillLevel(meta, id));
  }
  return uses;
}

// Сколько обменов в ходу даёт навык «Обмен» (0 — навыка нет).
export function swapBudget(meta) {
  const skill = skillById('swap');
  const lv = skillLevel(meta, 'swap');
  return lv > 0 && skill ? skillPerTurn(skill, lv) : 0;
}

/* Статус навыка для панели:
   ready — можно применять; cooldown — перезарядка/лимит хода; disabled — нельзя
   (не бой, идёт расчёт, бой окончен, заряды кончились); targeting — выбирается цель;
   empty — слот свободен. */
export function skillStatus({ skill, meta = {}, state = null, slot = null } = {}) {
  if (!skill) return null;
  const id = skill.id;
  const level = skillLevel(meta, id);
  if (level <= 0) {
    return {
      id, slot, owned: false, level: 0, status: 'empty',
      usesLeft: 0, usesMax: 0, cooldownLeft: 0, perTurnLeft: 0, perTurnMax: 0,
    };
  }
  const usesMax = skillCharges(skill, level);
  const usesLeft = Math.max(0, Number(state && state.skillUses && state.skillUses[id]) || 0);
  const cooldownLeft = Math.max(0, Number(state && state.skillCooldown && state.skillCooldown[id]) || 0);
  const perTurnMax = skillPerTurn(skill, level);
  const perTurnLeft = perTurnMax > 0 ? Math.max(0, Number(state && state.swapsLeft) || 0) : 0;
  const base = { id, slot, owned: true, level, usesLeft, usesMax, cooldownLeft, perTurnLeft, perTurnMax };
  const inBattle = !!(state && state.phase === 'battle' && !state.gameOver);
  if (!inBattle) return { ...base, status: 'disabled', reason: state && state.gameOver ? 'gameover' : 'not-battle' };
  if (state.busy) return { ...base, status: 'disabled', reason: 'busy' };
  if (state.skillTarget && state.skillTarget.id === id) return { ...base, status: 'targeting' };
  if (usesLeft <= 0) return { ...base, status: 'disabled', reason: 'no-charges' };
  if (cooldownLeft > 0) return { ...base, status: 'cooldown', reason: 'cooldown' };
  if (perTurnMax > 0 && perTurnLeft <= 0) return { ...base, status: 'cooldown', reason: 'per-turn' };
  return { ...base, status: 'ready' };
}

const turnsWord = n => {
  const abs = Math.abs(n) % 100, last = abs % 10;
  if (abs > 10 && abs < 20) return 'ходов';
  if (last > 1 && last < 5) return 'хода';
  if (last === 1) return 'ход';
  return 'ходов';
};

// Почему навык сейчас недоступен (коротко, для журнала и подсказки).
export function skillBlockedText(status) {
  if (!status) return 'недоступно';
  switch (status.reason) {
    case 'not-battle': return 'навыки работают только в бою';
    case 'gameover': return 'бой окончен';
    case 'busy': return 'идёт расчёт хода — подожди';
    case 'no-charges': return 'заряды на этот бой закончились';
    case 'cooldown': return status.cooldownLeft > 0
      ? `перезарядка: ${status.cooldownLeft} ${turnsWord(status.cooldownLeft)}`
      : 'лимит применений в этом ходу исчерпан';
    default: return 'сейчас недоступно';
  }
}

// Короткая подсказка «почему нельзя купить/открыть навык».
export function skillBlockedBuyText(acquire) {
  if (!acquire) return 'недоступно';
  if (acquire.reason === 'no-slot') return `все ${MAX_SKILL_SLOTS} слота навыков заняты — нужен свободный слот`;
  if (acquire.reason === 'maxed') return 'навык уже максимального уровня';
  return 'недоступно';
}

/* Допустима ли плитка как цель навыка:
   'pair' (Обмен) — непустая плитка; вторая не совпадает с первой;
   'topBattle' (Прицел) — боевая плитка (attack/vampire) в верхнем ряду (индексы 0..3). */
export function isValidSkillTarget(skill, state, index, firstIndex = null) {
  if (!skill || !skill.target || !state || !Array.isArray(state.grid)) return false;
  if (!Number.isInteger(index) || index < 0 || index >= state.grid.length) return false;
  const tile = state.grid[index];
  if (!tile) return false;
  if (skill.target === 'pair') {
    if (firstIndex === null || firstIndex === undefined) return true;
    if (firstIndex === index) return false;
    return !!(state.grid[firstIndex] && Number.isInteger(firstIndex));
  }
  if (skill.target === 'topBattle') {
    if (index > 3) return false;
    return tile.type === 'attack' || tile.type === 'vampire';
  }
  return false;
}

// Есть ли у навыка вообще допустимые цели на текущем поле.
export function skillHasTargets(skill, state) {
  if (!skill || !skill.target || !state || !Array.isArray(state.grid)) return false;
  for (let i = 0; i < state.grid.length; i++) {
    if (isValidSkillTarget(skill, state, i)) return true;
  }
  return false;
}

// Готовые к применению навыки (для пометки в прогнозе хода).
export function readySkillIds(state, meta) {
  return ownedSkillIds(meta).filter(id => {
    const st = skillStatus({ skill: skillById(id), meta, state });
    return st && (st.status === 'ready' || st.status === 'targeting');
  });
}

/* Миграция старого профиля забега (совместимость):
   - навыки, сохранённые флагом true, становятся 1 уровнем;
   - старая «Перчатка вора» (meta.itemLv.gauntlet) превращается в навык «Обмен»
     того же уровня и убирается из itemLv — механика больше не дублируется;
   - неизвестные id и лишние навыки сверх 4 слотов отбрасываются.
   Возвращает true, если что-то изменилось. */
export function migrateLegacySkills(meta) {
  if (!meta || typeof meta !== 'object') return false;
  let changed = false;
  if (!meta.skills || typeof meta.skills !== 'object') { meta.skills = {}; changed = true; }
  for (const id of Object.keys(meta.skills)) {
    const def = skillById(id);
    const raw = meta.skills[id];
    if (!def) { delete meta.skills[id]; changed = true; continue; }
    let lv = raw === true ? 1 : (typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : 0);
    lv = Math.min(Math.max(lv, 0), skillMaxLv(def));
    if (lv <= 0) { delete meta.skills[id]; changed = true; continue; }
    if (meta.skills[id] !== lv) { meta.skills[id] = lv; changed = true; }
  }
  const gauntlet = meta.itemLv && Number(meta.itemLv.gauntlet);
  if (gauntlet && gauntlet > 0) {
    const swap = skillById('swap');
    const lv = Math.min(Math.max(1, Math.floor(gauntlet)), skillMaxLv(swap));
    if (skillLevel(meta, 'swap') < lv) { meta.skills.swap = lv; changed = true; }
    delete meta.itemLv.gauntlet;
    changed = true;
  }
  const owned = Object.keys(meta.skills);
  if (owned.length > MAX_SKILL_SLOTS) {
    for (const id of owned.slice(MAX_SKILL_SLOTS)) delete meta.skills[id];
    changed = true;
  }
  return changed;
}
