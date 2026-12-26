/* ===== Каталог активных навыков =====
   Активный навык покупается в лавке (группа «Активный навык») и занимает один из
   SKILL_SLOTS слотов панели в бою (первый свободный слот; повторная покупка —
   уровень навыка, а не второй слот). Применяется кнопкой панели или клавишей 1–4.
   Формат записи:
     id, name, icon — идентификация и подпись;
     costs — цены уровней (уровень = повторная покупка навыка);
     uses / usesPerLv — заряд(ы) за бой на 1 уровне и прибавка за уровень;
     cooldown — перезарядка в ходах после применения (0 — без перезарядки);
     perTurn / perTurnPerLv — лимит применений в одном ходу (для «Обмена»);
     target — 'pair' (две плитки) | 'topBattle' (боевая плитка верхнего ряда) | null;
     desc / lvText(lv) — короткая подсказка и описание уровня;
     apply(context) — эффект; context = { state, meta, run, level, addLog, floater, ...цель }.
   Эффект возвращает текст или null (тогда заряд не расходуется).
   Чистые правила (слоты, уровни, статусы, перезарядка, цели) — src/game/skills.js. */

// Сколько навыков помещается в панель боя (4 слота на экране всегда).
export const SKILL_SLOTS = 4;

// Числа эффектов (данные): что именно делает каждый навык.
export const SKILL_SURGE_MOVES = 3;        // «Рывок»: +3 сдвига в этом ходу
export const SKILL_MEND_HEAL = 6;          // «Перевязка»: +6 HP (и +2 за уровень)
export const SKILL_MEND_PER_LEVEL = 2;
export const SKILL_WARD_BLOCK = 4;         // «Стойка»: +4 блока (и +2 за уровень)
export const SKILL_WARD_PER_LEVEL = 2;
export const SKILL_BARRIER_BLOCK = 8;      // «Аварийный щит»: +8 блока (и +4 за уровень)
export const SKILL_BARRIER_PER_LEVEL = 4;
export const SKILL_BARRIER_COOLDOWN = 3;   // «Аварийный щит»: перезарядка в ходах
export const SKILL_SHUFFLE_USES = 2;       // «Перемешивание»: зарядов за бой на 1 уровне
export const SKILL_SHUFFLE_COOLDOWN = 2;   // «Перемешивание»: перезарядка в ходах
export const SKILL_AIM_BONUS = 4;          // «Прицел»: +4 к силе плитки (и +2 за уровень)
export const SKILL_AIM_PER_LEVEL = 2;
export const SKILL_AIM_COOLDOWN = 1;       // «Прицел»: перезарядка в ходах
export const SKILL_SWAP_USES = 4;          // «Обмен»: всего обменов за бой на 1 уровне
export const SKILL_SWAP_USES_PER_LEVEL = 2;
export const SKILL_SWAP_PER_TURN = 1;      // «Обмен»: обменов в ходу на 1 уровне (как старая «Перчатка вора»)
export const SKILL_SWAP_PER_TURN_LEVEL = 1;

const mendHeal = lv => SKILL_MEND_HEAL + Math.max(0, lv - 1) * SKILL_MEND_PER_LEVEL;
const wardBlock = lv => SKILL_WARD_BLOCK + Math.max(0, lv - 1) * SKILL_WARD_PER_LEVEL;
const barrierBlock = lv => SKILL_BARRIER_BLOCK + Math.max(0, lv - 1) * SKILL_BARRIER_PER_LEVEL;
const aimBonus = lv => SKILL_AIM_BONUS + Math.max(0, lv - 1) * SKILL_AIM_PER_LEVEL;
const swapPerTurn = lv => SKILL_SWAP_PER_TURN + Math.max(0, lv - 1) * SKILL_SWAP_PER_TURN_LEVEL;
const turnsWord = n => {
  const abs = Math.abs(n) % 100, last = abs % 10;
  if (abs > 10 && abs < 20) return 'ходов';
  if (last > 1 && last < 5) return 'хода';
  if (last === 1) return 'ход';
  return 'ходов';
};

export const SKILLS = [
  { id: 'surge', name: '⚡ Рывок', icon: '⚡', cost: 13, costs: [13, 24],
    uses: 1, usesPerLv: 1, cooldown: 0, target: null,
    desc: `+${SKILL_SURGE_MOVES} сдвига в этом ходу`,
    lvText: () => `+${SKILL_SURGE_MOVES} сдвига в этом ходу`,
    apply({ state }) {
      state.movesLeft += SKILL_SURGE_MOVES;
      return `+${SKILL_SURGE_MOVES} сдвига`;
    } },
  { id: 'mend', name: '🩹 Перевязка', icon: '🩹', cost: 15, costs: [15, 28],
    uses: 1, usesPerLv: 1, cooldown: 0, target: null,
    desc: `лечит ${SKILL_MEND_HEAL} HP`,
    lvText: lv => `лечит ${mendHeal(lv)} HP`,
    apply({ state, level = 1 }) {
      const missing = Math.max(0, state.playerMaxHp - state.playerHp);
      if (missing <= 0) return null; // лечить нечего — заряд не расходуется
      const healed = Math.min(mendHeal(level), missing);
      state.playerHp += healed;
      return `+${healed} HP`;
    } },
  { id: 'ward', name: '🛡 Стойка', icon: '🛡', cost: 16, costs: [16, 30],
    uses: 1, usesPerLv: 1, cooldown: 0, target: null,
    desc: `+${SKILL_WARD_BLOCK} блока (блок сохраняется между ходами)`,
    lvText: lv => `+${wardBlock(lv)} блока (сохраняется между ходами)`,
    apply({ state, level = 1 }) {
      const amount = wardBlock(level);
      state.block += amount;
      return `+${amount} блока`;
    } },
  { id: 'swap', name: '🧤 Обмен', icon: '🧤', cost: 12, costs: [12, 22, 34],
    uses: SKILL_SWAP_USES, usesPerLv: SKILL_SWAP_USES_PER_LEVEL,
    perTurn: SKILL_SWAP_PER_TURN, perTurnPerLv: SKILL_SWAP_PER_TURN_LEVEL,
    cooldown: 0, target: 'pair',
    desc: 'поменять местами две любые плитки',
    lvText: lv => `поменять местами две любые плитки (${swapPerTurn(lv)} в ходу)`,
    apply({ state, from, to }) {
      if (!state || !Array.isArray(state.grid)) return null;
      const a = state.grid[from], b = state.grid[to];
      if (from === to || !a || !b) return null;
      state.grid[from] = b;
      state.grid[to] = a;
      return `«${a.name}» ↔ «${b.name}»`;
    } },
  { id: 'shuffle', name: '🔀 Перемешивание', icon: '🔀', cost: 17, costs: [17, 30],
    uses: SKILL_SHUFFLE_USES, usesPerLv: 1, cooldown: SKILL_SHUFFLE_COOLDOWN, target: null,
    desc: 'перемешать все плитки поля',
    lvText: () => 'перемешать все плитки поля',
    apply({ state, shuffle }) {
      if (typeof shuffle !== 'function' || !state || !Array.isArray(state.grid)) return null;
      shuffle(state.grid); // состав колоды тот же: перемешиваются те же 15 плиток и пустая клетка
      return 'плитки поля перемешаны';
    } },
  { id: 'aim', name: '🎯 Прицел', icon: '🎯', cost: 18, costs: [18, 32],
    uses: 1, usesPerLv: 1, cooldown: SKILL_AIM_COOLDOWN, target: 'topBattle',
    desc: `+${SKILL_AIM_BONUS} к силе боевой плитки до конца хода`,
    lvText: lv => `+${aimBonus(lv)} к силе боевой плитки до конца хода`,
    apply({ state, index, level = 1 }) {
      const tile = state && Array.isArray(state.grid) ? state.grid[index] : null;
      if (!tile) return null;
      const bonus = aimBonus(level);
      tile.aimBonus = (tile.aimBonus || 0) + bonus;
      return `«${tile.name}» +${bonus} к силе до конца хода`;
    } },
  { id: 'barrier', name: '🔰 Аварийный щит', icon: '🔰', cost: 19, costs: [19, 33],
    uses: 1, usesPerLv: 1, cooldown: SKILL_BARRIER_COOLDOWN, target: null,
    desc: `+${SKILL_BARRIER_BLOCK} блока`,
    lvText: lv => `+${barrierBlock(lv)} блока`,
    apply({ state, level = 1 }) {
      const amount = barrierBlock(level);
      state.block += amount;
      return `+${amount} блока`;
    } },
];

// Заряды навыка за бой на уровне (подсказки, лавка, сброс боя).
export function skillUsesAtLevel(skill, level = 1) {
  if (!skill) return 0;
  const base = Math.max(1, skill.uses || 1);
  const per = skill.usesPerLv === undefined ? 1 : skill.usesPerLv;
  return base + Math.max(0, level - 1) * per;
}

export function skillById(id) {
  return SKILLS.find(skill => skill.id === id) || null;
}
