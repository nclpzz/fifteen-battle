/* ===== Враги (reward — базовая награда за победу) =====
   Порядок массива = кривая сложности естественного забега: wins 0..N-1 подряд,
   дальше — случайный враг из списка. HP и атака подобраны под реальную колоду
   (15 плиток, ~9 урона за ход у референсного бота), поэтому бой длится 7–11 ходов,
   а не 15–20. Особенности (traits) не складываются с завышенными HP/атакой. */
import {
  ENEMY_SCALING, ELITE_MODIFIERS, BOSS_MODIFIERS,
  WARDEN_SHIELD_GAIN, WARDEN_SHIELD_CAP, ROBBER_STEAL, ROBBER_LOOT_BONUS,
  HUNTER_MOVE_THRESHOLD, HUNTER_ATTACK_BONUS, experimentalStartHp,
} from './balance.js';

export const ENEMIES = [
  { id: 'goblin', name: 'Гоблин-мародёр', icon: '👹', hp: 96, atk: 5, reward: 9,  trait: null,    traitDesc: '' },
  { id: 'zombie', name: 'Зомби-громила',  icon: '🧟', hp: 84, atk: 5, reward: 11, trait: 'regen', traitDesc: 'В конце хода лечится на 2 HP.' },
  { id: 'spider', name: 'Паук-ткач',      icon: '🕷️', hp: 80, atk: 4, reward: 12, trait: 'venom', traitDesc: 'Если пробьёт блок, отравит на 2 хода. Яд снимает 2 HP за ход.' },
  { id: 'vamp',   name: 'Вампир',         icon: '🦇', hp: 82, atk: 5, reward: 14, trait: 'drain', traitDesc: 'Лечится на 2 HP, если пробьёт твой блок.' },
  { id: 'necro',  name: 'Некромант',      icon: '🧙', hp: 74, atk: 5, reward: 16, trait: 'hex',   traitDesc: 'Каждый четвёртый ход отнимает 2 сдвига у следующего.' },
  { id: 'golem',  name: 'Каменный голем', icon: '🗿', hp: 50, atk: 4, reward: 18, armor: 2, trait: 'armor', traitDesc: 'Броня снижает урон каждого удара на 2.' },
  { id: 'dragon', name: 'Молодой дракон', icon: '🐉', hp: 94, atk: 3, reward: 20, trait: 'rage',  traitDesc: 'Каждый третий ход бьёт вдвое сильнее.' },
  { id: 'ghost',  name: 'Призрак',        icon: '👻', hp: 60, atk: 4, reward: 22, trait: 'phase', traitDesc: 'Уклоняется от удара с шансом 30%.' },
  // ===== Новые семейства (этап 4) =====
  { id: 'warden', name: 'Страж-щитоносец', icon: '🛡️', hp: 52, atk: 3, reward: 23, trait: 'warden',
    traitDesc: `В конце хода +${WARDEN_SHIELD_GAIN} щита, максимум ${WARDEN_SHIELD_CAP}. Оглушение мешает копить щит.` },
  { id: 'robber', name: 'Мимик-грабитель', icon: '🎭', hp: 62, atk: 4, reward: 18, trait: 'robber',
    traitDesc: `Пробив блок, крадёт ${ROBBER_STEAL} золота. За победу ещё +${ROBBER_LOOT_BONUS} золота.` },
  { id: 'hunter', name: 'Охотник за головами', icon: '🏹', hp: 66, atk: 4, reward: 25, trait: 'hunter',
    traitDesc: `После ${HUNTER_MOVE_THRESHOLD} сдвигов за ход получает +${HUNTER_ATTACK_BONUS} к атаке.` },
];

/* wins — прогресс ТЕКУЩЕГО забега (0 = первый бой, 1 = второй и т.д.), а не общий счётчик побед meta.wins.
   node: { type: 'battle' | 'elite' | 'boss' } — элита и босс получают надбавку к БАЗОВЫМ HP/атаке:
   так множитель не умножает уже прокачанного врага (wins) и не создаёт непроходимую стену. */
export function makeEnemy(wins, random = Math.random, node = null, options = {}) {
  const w = Math.max(0, wins || 0);
  const base = w < ENEMIES.length ? ENEMIES[w] : ENEMIES[Math.floor(random() * ENEMIES.length)];
  return scaleEnemy(base, w, node, options.act || 1);
}

// Семейство определяется реальными победами. Акт задаёт минимум силы и награды.
function enemyProgress(wins, act) {
  return Math.max(wins, (act - 1) * ENEMY_SCALING.minWinsPerAct);
}

function scaleEnemy(base, wins, node, act) {
  const w = enemyProgress(wins, act);
  const e = { ...base, armor: base.armor || 0 };
  e.hp = base.hp + ENEMY_SCALING.hpPerWin * w;
  e.atk = base.atk + Math.floor(w / ENEMY_SCALING.atkWinsStep) * ENEMY_SCALING.atkPerWins;
  e.reward = base.reward + ENEMY_SCALING.rewardPerWin * w;
  // Эксперимент темпа (P1.2, по умолчанию выключен): только обычный гоблин стартового
  // узла акта 1. Повтор боя и загрузка снимка сюда не попадают — там враг уже со своими HP.
  const startHp = experimentalStartHp({
    id: base.id, hp: e.hp, runWins: wins, nodeType: node?.type || 'battle', act,
  });
  if (startHp !== null) e.hp = startHp;

  if (node && node.type === 'elite') {
    e.hp += Math.round(base.hp * (ELITE_MODIFIERS.hpMul - 1));
    e.atk += ELITE_MODIFIERS.atkAdd;
    e.reward = Math.round(e.reward * ELITE_MODIFIERS.rewardMul);
    e.name = 'Элитный ' + base.name;
    e.elite = true;
  } else if (node && node.type === 'boss') {
    e.hp += Math.round(base.hp * (BOSS_MODIFIERS.hpMul - 1));
    e.atk += BOSS_MODIFIERS.atkAdd;
    e.reward = Math.round(e.reward * BOSS_MODIFIERS.rewardMul);
    e.name = `${base.name}, Владыка акта`;
    e.boss = true;
    // Босс без особенности получает ярость — финал акта должен запомниться
    if (!e.trait) { e.trait = 'rage'; e.traitDesc = 'Каждый третий ход бьёт вдвое сильнее.'; }
  }
  return e;
}

// Старый снимок мог хранить противника из первого акта на поздней карте.
// Сохраняем семейство, долю оставшихся HP и прибавку к атаке за ходы боя.
export function rescaleSavedBattle(st, run) {
  const act = run.map.act;
  const missingWins = enemyProgress(run.wins, act) - run.wins;
  if (missingWins <= 0) return;
  const base = ENEMIES.find(e => e.id === st.enemy.id);
  if (!base) return;
  const node = { type: st.enemy.boss ? 'boss' : st.enemy.elite ? 'elite' : 'battle' };
  const enemy = scaleEnemy(base, run.wins, node, act);
  if (st.enemyMaxHp !== enemy.hp - missingWins * ENEMY_SCALING.hpPerWin) return;
  st.enemyHp = Math.ceil(st.enemyHp * enemy.hp / st.enemyMaxHp);
  st.enemyMaxHp = enemy.hp;
  st.enemyAtk += enemy.atk - st.enemy.atk;
  st.enemy = enemy;
}

/* ===== Адаптация колоды под врага =====
   После сборки базовой колоды генератор может заменить ОДНУ плитку указанной категории
   на контр-плитку из той же категории (deckRole в items.js). Шанс chance < 1 —
   наборы против одного и того же врага не становятся гарантированно одинаковыми.
   role — категория колоды; prefer — id контр-плиток (все из этой же категории).
   Необязательные поля выбора жертвы (см. applyEnemyAdaptation в board.js):
     replace — предпочтительные id для замены (например, Мясо у паука);
     keep    — id, которые нельзя заменять (например, Лечение/Зелье у паука). Если безопасной жертвы нет — адаптация пропускается. */
export const ENEMY_DECK_ADAPTATION = {
  spider: { role: 'sustain', prefer: ['herb'], replace: ['meat'], keep: ['heal'], chance: 0.7, reason: 'Травы снимают яд паука (заменяют Мясо или лишнюю копию, не трогая единственное Лечение)' },
  dragon: { role: 'defense', prefer: ['ice'],    chance: 0.7, reason: 'Лёд срезает атаку дракона каждый ход, включая ярость' },
  zombie: { role: 'status',  prefer: ['poison'], chance: 0.6, reason: 'Яд гасит регенерацию зомби: +2 HP/ход против яда 2/ход' },
  ghost:  { role: 'status',  prefer: ['poison'], chance: 0.6, reason: 'Яд тикает по призраку независимо от уклонения' },
  vamp:   { role: 'defense', prefer: ['shield'], chance: 0.6, reason: 'Блок не даёт Вампиру лечиться' },
  // goblin, necro, golem, warden, robber и hunter — без адаптации: обычные контр-плитки
  // (топор против брони, тяжёлые удары против щита) и так всегда есть в стартовой колоде
  // из обычных плиток — адаптация больше ничего не решает, колода собирается обычным образом.
};
