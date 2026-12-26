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
  { id: 'zombie', name: 'Зомби-громила',  icon: '🧟', hp: 84, atk: 5, reward: 11, trait: 'regen', traitDesc: 'Регенерация: +2 HP каждый ход' },
  { id: 'spider', name: 'Паук-ткач',      icon: '🕷️', hp: 80, atk: 4, reward: 12, trait: 'venom', traitDesc: 'Яд: при ударе отравляет вас на 2 хода (−2 HP/ход)' },
  { id: 'vamp',   name: 'Вампир',         icon: '🦇', hp: 82, atk: 5, reward: 14, trait: 'drain', traitDesc: 'Вампиризм: лечится на 2 HP при каждом ударе' },
  { id: 'necro',  name: 'Некромант',      icon: '🧙', hp: 74, atk: 5, reward: 16, trait: 'hex',   traitDesc: 'Сглаз: каждый 4-й ход −2 сдвига на следующий ход' },
  { id: 'golem',  name: 'Каменный голем', icon: '🗿', hp: 50, atk: 4, reward: 18, armor: 2, trait: 'armor', traitDesc: 'Броня: каждый ваш удар слабее на 2' },
  { id: 'dragon', name: 'Молодой дракон', icon: '🐉', hp: 94, atk: 3, reward: 20, trait: 'rage',  traitDesc: 'Ярость: каждый 3-й ход бьёт дважды' },
  { id: 'ghost',  name: 'Призрак',        icon: '👻', hp: 60, atk: 4, reward: 22, trait: 'phase', traitDesc: 'Уклонение: 30% шанс уклониться от удара' },
  // ===== Новые семейства (этап 4) =====
  { id: 'warden', name: 'Страж-щитоносец', icon: '🛡️', hp: 52, atk: 3, reward: 23, trait: 'warden',
    traitDesc: `Щит: в конце хода +${WARDEN_SHIELD_GAIN} щита (до ${WARDEN_SHIELD_CAP}), щит поглощает урон до HP; оглушение останавливает рост` },
  { id: 'robber', name: 'Мимик-грабитель', icon: '🎭', hp: 62, atk: 4, reward: 18, trait: 'robber',
    traitDesc: `Грабёж: при удачном ударе крадёт ${ROBBER_STEAL} золота, но за победу платит +${ROBBER_LOOT_BONUS} золота` },
  { id: 'hunter', name: 'Охотник за головами', icon: '🏹', hp: 66, atk: 4, reward: 25, trait: 'hunter',
    traitDesc: `Охота: если за ход потрачено ${HUNTER_MOVE_THRESHOLD}+ сдвигов, атака +${HUNTER_ATTACK_BONUS}` },
];

/* wins — прогресс ТЕКУЩЕГО забега (0 = первый бой, 1 = второй и т.д.), а не общий счётчик побед meta.wins.
   node: { type: 'battle' | 'elite' | 'boss' } — элита и босс получают надбавку к БАЗОВЫМ HP/атаке:
   так множитель не умножает уже прокачанного врага (wins) и не создаёт непроходимую стену. */
export function makeEnemy(wins, random = Math.random, node = null, options = {}) {
  const w = Math.max(0, wins || 0);
  const base = w < ENEMIES.length ? ENEMIES[w] : ENEMIES[Math.floor(random() * ENEMIES.length)];
  const e = { ...base, armor: base.armor || 0 };
  e.hp = base.hp + ENEMY_SCALING.hpPerWin * w;
  e.atk = base.atk + Math.floor(w / ENEMY_SCALING.atkWinsStep) * ENEMY_SCALING.atkPerWins;
  e.reward = base.reward + ENEMY_SCALING.rewardPerWin * w;
  // Эксперимент темпа (P1.2, по умолчанию выключен): только обычный гоблин стартового
  // узла акта 1. Повтор боя и загрузка снимка сюда не попадают — там враг уже со своими HP.
  const startHp = experimentalStartHp({
    id: base.id, hp: e.hp, runWins: w, nodeType: node && node.type ? node.type : 'battle', act: options.act || 1,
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
    if (!e.trait) { e.trait = 'rage'; e.traitDesc = 'Ярость: каждый 3-й ход бьёт дважды'; }
  }
  return e;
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
