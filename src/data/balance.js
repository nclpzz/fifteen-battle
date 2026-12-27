/* ===== Общие коэффициенты и функции баланса =====
   Единственное место для настраиваемых чисел, которые используют несколько модулей.
   Значения перенесены без изменения поведения игры. */
import { SHOP_CONFIG } from './shop-config.js';

// ----- Бой -----
export const CRIT_CHANCE_BASE = 0.15;      // базовый шанс крита
export const CRIT_CHANCE_PER_LEVEL = 0.05; // «Меткость»: +5% к шансу крита за уровень
export function critChance(critLevel) {
  return CRIT_CHANCE_BASE + CRIT_CHANCE_PER_LEVEL * (critLevel || 0);
}
export function critChancePercent(critLevel) {
  return Math.round(critChance(critLevel) * 100);
}

export const PHASE_DODGE_CHANCE = 0.3;  // «Призрак»: шанс уклониться от удара
export const RAGE_TURN_PERIOD = 3;      // «Ярость»: каждый 3-й ход двойная атака
export const HEX_TURN_PERIOD = 4;       // «Сглаз»: каждый 4-й ход
export const HEX_MOVE_PENALTY = 2;      // сдвигов крадёт сглаз
export const ENEMY_REGEN_HEAL = 2;      // «Регенерация»: +2 HP в конце хода
export const ENEMY_DRAIN_HEAL = 2;      // «Вампиризм»: +2 HP при ударе
export const ENEMY_VENOM_DMG = 2;       // «Яд» паука: урон в ход
export const ENEMY_VENOM_TURNS = 2;     // «Яд» паука: ходов

export const MAX_STATUS_TURNS = 9;      // потолок длительности яда и обморожения
export const POISON_TURNS = 3;          // плитка «Яд»: +3 хода
export const POISON_MAX_DMG = 9;        // «Чума» складывается с ядом, но не выше 9 за ход
export const STING_POISON_DMG = 2;      // «Жало»: яд 2/ход
export const STING_POISON_TURNS = 2;    // «Жало»: +2 хода
export const FROST_MAX = 5;             // «Лёд»: максимум −5 к атаке врага
export const FROST_TURNS = 2;           // «Лёд»: +2 хода

// ----- Особые плитки -----
export const ECHO_BONUS_BY_NEIGHBOR = 2; // «Эхо»: +2 за каждую соседнюю боевую плитку в верхнем ряду
export const BERSERK_SELF_DAMAGE = 2;    // «Берсерк»: −2 HP вам за удар
export const BERSERK_DOUBLE_RATIO = 0.5; // «Берсерк»: урон ×2, если HP не больше половины
export const AMPLIFY_MULTIPLIER = 2;     // «Призма»: удваивает сумму ↑+ цепочки над собой

// ----- Игрок -----
export const BASE_MAX_HP = 40;
export const HEART_HP_BONUS = 10;       // +10 макс. HP за уровень «Сердца гиганта»
export const BASE_MAX_MOVES = 20;
export const GREED_MOVES_PENALTY = 1;   // «Корона жадности»: −1 сдвиг в каждом бою
export const MIN_MAX_MOVES = 10;        // ниже 10 сдвигов «Корона жадности» не опускает
export const MIN_MAX_HP = 20;           // ниже 20 макс. HP «Кровавый пакт» не опускает
export const PACT_ATTACK_BONUS = 2;     // «Кровавый пакт»: +2 к силе боевых плиток
export const PACT_HP_PENALTY = 5;       // «Кровавый пакт»: −5 макс. HP
export const ALCHEMIST_HEAL_BONUS = 2;  // «Алхимик»: +2 к силе лечащих плиток
export const ALCHEMIST_ATTACK_PENALTY = 1; // «Алхимик» (компромисс): −1 к силе боевых плиток
export const GREED_REWARD_BONUS = 6;    // «Корона жадности»: +6 золота к награде
export const CHARM_REWARD_PENALTY = 2;  // «Оберег»: −2 золота к награде
export const PHOENIX_REWARD_PENALTY = 3; // «Перо Феникса»: возрождение удешевляет награду за бой
export const LUCK_REWARD_BONUS = 2;     // «Клевер»: +2 золота к награде за уровень
export const DEATH_GOLD_PENALTY = 0.3;  // смерть: со счёта снимается 30% золота (предметы и колода остаются)

// ----- Реликвии и расходники лавки (этап 5: экономика забега) -----
export const ELIXIR_HP_BONUS = 5;        // «Эликсир»: +5 макс. HP и лечит на 5
export const CONTRACT_GOLD = 14;         // «Рискованный контракт»: золото сейчас…
export const CONTRACT_HP_COST = 6;       // …в обмен на −6 макс. HP до конца забега
export const SCOUT_REROLLS = 1;          // «Разведывательная карта»: +1 бесплатный реролл
export const TALISMAN_ABSORB = 5;        // «Защитный талисман»: первый удар врага в бою слабее на 5
export const TALISMAN_HEAL_PENALTY = 1;  // «Защитный талисман» (компромисс): лечащие плитки −1
export const COMPASS_BOOST_BONUS = 2;    // «Рунический компас»: самой сильной цепочке ↑+ +2
export const COMPASS_OTHER_PENALTY = 1;  // «Рунический компас» (компромисс): остальные цепочки ↑+ −1
export const SEAL_ELITE_BONUS = 8;       // «Трофейная печать»: +8 золота за элиту
export const SEAL_BOSS_BONUS = 12;       // «Трофейная печать»: +12 золота за босса
export const SEAL_BATTLE_PENALTY = 2;    // «Трофейная печать» (компромисс): обычный бой −2 золота

export function playerMaxBaseHp(heartLevel) {
  return BASE_MAX_HP + HEART_HP_BONUS * (heartLevel || 0);
}

// Бонус уровневых предметов (Песочные часы, Доспех): ур.1 → 1, ур.2 → 3, ур.3 → 5, дальше +2 за уровень.
export function levelBonus(level) {
  const lv = Math.max(0, Math.floor(level || 0));
  return lv === 0 ? 0 : 2 * lv - 1;
}

// ----- Темп первого боя: эксперимент (P1.2, ПО УМОЛЧАНИЮ ВЫКЛЮЧЕН) -----
// Только у ОБЫЧНОГО гоблина стартового узла акта 1 начальные и максимальные HP равны
// max(1, round(обычные HP × ratio)): 96 → 67 при ratio 0.70. Атака, награды, правила и
// все прочие враги (элита, босс, последующие узлы, повтор боя, загрузка снимка) не меняются:
// повтор и загрузка уже несут готовые HP врага и множитель заново не применяют.
// Разовая награда за каждый достигнутый уровень руны (два повышения на руну).
export const RUNE_LEVEL_GOLD = 2;
export const FIRST_BATTLE_HP_EXPERIMENT = { enabled: false, ratio: 0.70 };

// HP экспериментального стартового гоблина (или null, если эксперимент выключен/не тот враг).
export function experimentalStartHp({ id, hp, runWins = 0, nodeType = 'battle', act = 1 } = {}) {
  if (!FIRST_BATTLE_HP_EXPERIMENT.enabled) return null;
  if (id !== 'goblin' || runWins !== 0 || nodeType !== 'battle' || act !== 1) return null;
  return Math.max(1, Math.round((Number(hp) || 0) * FIRST_BATTLE_HP_EXPERIMENT.ratio));
}

// ----- Враг -----
// Масштабирование по прогрессу ТЕКУЩЕГО забега (run.wins): рост плавный, потому что
// колода игрока между боями растёт медленно (трофеи, тренировки, предметы).
export const ENEMY_SCALING = {
  minWinsPerAct: 3,    // нижняя граница сложности за каждый пройденный акт
  hpPerWin: 7,         // +7 HP за победу забега
  atkPerWins: 1,
  atkWinsStep: 4,      // +1 атака за каждые 4 победы забега
  rewardPerWin: 2,
};
// Элита и босс усиливают БАЗУ врага (до масштабирования по забегу): так множители
// не раздувают уже прокачанного врага до непроходимого (раньше ×1.4 HP поверх +14/wins).
export const ELITE_MODIFIERS = { hpMul: 1.25, atkAdd: 1, rewardMul: 1.7 };
export const BOSS_MODIFIERS = { hpMul: 1.30, atkAdd: 2, rewardMul: 2.2 };

// Рост атаки врага по ходам боя (state.js): atk + floor((turn-1)/period) + шанс +1.
// Период вырос с 3 до 4: длинные бои больше не превращаются в гарантированную смерть.
export const ENEMY_TURN_ATK_PERIOD = 4;
export const ENEMY_TURN_ATK_CHANCE = 0.35;

// ----- Семейства врагов (особенности) -----
// Страж (warden): щит поглощает урон до HP и нарастает в конце хода, если страж не оглушён.
// Оглушение (Сеть) — контр-игра: страж пропускает атаку и не наращивает щит.
export const WARDEN_SHIELD_GAIN = 3;
export const WARDEN_SHIELD_CAP = 6;
// Мимик-грабитель (robber): крадёт золото при удачном ударе, но щедро платит за победу.
export const ROBBER_STEAL = 2;
export const ROBBER_LOOT_BONUS = 10;
// Охотник (hunter): наказывает за долгую подготовку хода (много сдвигов).
export const HUNTER_MOVE_THRESHOLD = 8;
export const HUNTER_ATTACK_BONUS = 3;

export function enemyRewardWithProgress(baseReward, runWins) {
  return baseReward + ENEMY_SCALING.rewardPerWin * (runWins || 0);
}

// ----- Награда за победу -----
export const HP_PER_REWARD_GOLD = 10; // floor(playerHp / 10) к награде
export function hpRewardBonus(playerHp) {
  return Math.floor(playerHp / HP_PER_REWARD_GOLD);
}

// ----- Цены и наценка глубины -----
// Доход за акт растёт примерно вдвое (награды за победы и масштаб врагов), поэтому и цены
// лавки идут вверх: акт 1 — ×1.0, акт 2 — ×1.8, акт 3 — ×2.6 (+80% за акт).
export const DEPTH_MARKUP_STEP = 0.8;
export const MIN_PRICE = 1;

export function depthMarkup(act) {
  const a = Math.max(1, Math.floor(act || 1));
  return a > 1 ? 1 + DEPTH_MARKUP_STEP * (a - 1) : 1;
}

// Итоговая цена с учётом наценки глубины (минимум 1 золото).
export function shopPrice(base, act) {
  return Math.max(MIN_PRICE, Math.round((Number(base) || 0) * depthMarkup(act)));
}

export const SMITH_BASE_COST = 12;
export const SMITH_COST_STEP = 4;
export function smithPrice(smithUsed, act) {
  return shopPrice(SMITH_BASE_COST + SMITH_COST_STEP * (smithUsed || 0), act);
}

export const REROLL_BASE_COST = 4;
export const REROLL_COST_STEP = 3;
export function rerollPrice(rerolls, act) {
  return shopPrice(REROLL_BASE_COST + REROLL_COST_STEP * (rerolls || 0), act);
}

// ----- Лавка, костёр, сокровищница -----
// Числа прилавка живут в shop-config.js (единый конфиг лавки); здесь — совместимые алиасы.
export const SHOP_OFFER_COUNT = SHOP_CONFIG.offerCount;
export const SHOP_RARE_CHANCE = SHOP_CONFIG.specialChance;
export const SHOP_MAX_INVENTORY = SHOP_CONFIG.maxInventory;

export const CAMPFIRE_HEAL_RATIO = 0.45;
export function campfireHeal(maxHp) {
  return Math.ceil(maxHp * CAMPFIRE_HEAL_RATIO);
}

// ===== Редкость трофеев (драфт) =====
// Сначала выбирается УРОВЕНЬ редкости (по источнику и глубине забега), потом плитка внутри него.
// Базовые веса уровней по источнику: обычный бой — в основном common/rare; элита/сокровищница —
// заметно выше; босс — без common, с гарантией эпической/легендарной плитки (DRAFT_GUARANTEE).
export const DRAFT_RARITY_TABLE = {
  battle:   { common: 66, rare: 26, epic: 6, legendary: 1 },
  elite:    { common: 22, rare: 44, epic: 27, legendary: 7 },
  treasure: { common: 18, rare: 40, epic: 31, legendary: 11 },
  boss:     { common: 0,  rare: 28, epic: 48, legendary: 24 },
};
// Гарантия качества драфта: минимум одна плитка не ниже указанного уровня (если пул доступен).
export const DRAFT_GUARANTEE = {
  battle: null,
  elite: 'rare',
  treasure: 'rare',
  boss: 'epic',
};
// Глубина забега: обычные плитки постепенно уступают место редким и выше.
export const DRAFT_DEPTH_ACT_STEP = 0.14;  // за каждый пройденный акт
export const DRAFT_DEPTH_WIN_STEP = 0.03;  // за каждую победу забега
export const DRAFT_DEPTH_MAX = 0.5;
// Внутри-уровневые множители при сдвиге вглубь (common редеет, высшие растут).
export const DRAFT_DEPTH_GROWTH = { rare: 0.5, epic: 1.5, legendary: 2.5 };

export function draftDepth(act, wins) {
  const depth = DRAFT_DEPTH_ACT_STEP * Math.max(0, (act || 1) - 1) + DRAFT_DEPTH_WIN_STEP * Math.max(0, wins || 0);
  return Math.max(0, Math.min(DRAFT_DEPTH_MAX, depth));
}

// Веса уровней редкости для конкретного источника/акта/прогресса забега.
export function draftRarityWeights({ source = 'battle', act = 1, wins = 0 } = {}) {
  const table = DRAFT_RARITY_TABLE[source] || DRAFT_RARITY_TABLE.battle;
  const depth = draftDepth(act, wins);
  return {
    common: (table.common || 0) * (1 - depth),
    rare: (table.rare || 0) * (1 + depth * DRAFT_DEPTH_GROWTH.rare),
    epic: (table.epic || 0) * (1 + depth * DRAFT_DEPTH_GROWTH.epic),
    legendary: (table.legendary || 0) * (1 + depth * DRAFT_DEPTH_GROWTH.legendary),
  };
}

export function draftGuarantee(source) {
  return DRAFT_GUARANTEE[source] ?? DRAFT_GUARANTEE.battle;
}

// Стартовая колода: доля плиток редкости в генерации. Стартуем ТОЛЬКО на обычных (белых)
// плитках — редкие и выше добываются трофеями и покупаются в лавке, старт должен быть
// честным и предсказуемым (без «синих» плиток из коробки).
export const STARTER_RARITY_FACTOR = { common: 1, rare: 0, epic: 0, legendary: 0 };

export const TREASURE_BASE_GOLD = 14;
export const TREASURE_ACT_GOLD = 6;
export const TREASURE_WIN_GOLD = 2;
export function treasureGold(act, runWins) {
  return Math.round(TREASURE_BASE_GOLD + TREASURE_ACT_GOLD * (act || 1) + TREASURE_WIN_GOLD * (runWins || 0));
}
