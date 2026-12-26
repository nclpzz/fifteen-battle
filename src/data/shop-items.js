/* ===== Товары лавки =====
   Группы (см. shop-config.js):
     upgrade    — пассивные уровневые улучшения (meta.itemLv, предел maxLv = длине costs);
     consumable — разовые расходники: эффект применяется сразу при покупке;
     relic      — уникальные реликвии забега (rare: true → золотая рамка и компромисс).
   Активные навыки живут в отдельном каталоге skills.js и подмешиваются к прилавку
   в src/game/shop.js. Вся экономика относится к ТЕКУЩЕМУ забегу и сбрасывается
   в resetRunProfile() вместе с золотом.

   Поля записи:
     id, name (эмодзи + имя), group, cost (разовый) | costs[] + maxLv (уровневый),
     rare: true — редкий предмет с компромиссом, unique: true — покупка один раз за забег,
     desc | lvText(lv) — текст эффекта (строго совпадает с apply),
     limit(meta) — необязательное правило «товар ещё можно предложить»,
     apply(context, lv?) — эффект; context: { state, meta, run, upgrades, rnd, saveMeta, addLog, floater }.

   Цены согласованы с доходом по карте (node tests/economy.mjs): первый магазин акта
   открывается после первого боя (~11 золота), за весь акт набегает ~130–140 золота,
   поэтому дешёвые позиции стоят 4–10, средние 14–25, топовые 27–40. */

import { TILES_DEF, POOL } from './tiles.js';
import {
  levelBonus, critChancePercent,
  HEART_HP_BONUS, MIN_MAX_HP, MIN_MAX_MOVES,
  PACT_ATTACK_BONUS, PACT_HP_PENALTY, GREED_MOVES_PENALTY, GREED_REWARD_BONUS, CHARM_REWARD_PENALTY,
  PHOENIX_REWARD_PENALTY, LUCK_REWARD_BONUS,
  ALCHEMIST_HEAL_BONUS, ALCHEMIST_ATTACK_PENALTY,
  ELIXIR_HP_BONUS, CONTRACT_GOLD, CONTRACT_HP_COST, SCOUT_REROLLS,
  TALISMAN_ABSORB, TALISMAN_HEAL_PENALTY, COMPASS_BOOST_BONUS, COMPASS_OTHER_PENALTY,
  SEAL_ELITE_BONUS, SEAL_BOSS_BONUS, SEAL_BATTLE_PENALTY,
} from './balance.js';
import { TEMPER_BONUS, SHARPEN_TARGET_IDS } from './upgrades.js';
import { SHOP_CONFIG } from './shop-config.js';

// Русские формы множественного числа для текстов лавки: plural(2, 'обмен', 'обмена', 'обменов') → 'обмена'
function plural(n, one, few, many) {
  const abs = Math.abs(n) % 100, last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}

const RUN = 'до конца забега';

export const SHOP_GOODS = [
  // ===== Пассивные улучшения (уровневые, у каждого есть предел maxLv) =====
  { id: 'sharpen', name: '🛠 Заточка', group: 'upgrade', costs: [9, 15, 22, 30], maxLv: 4,
    lvText: () => `+1 к силе случайной боевой плитки из колоды (${RUN})`,
    apply({ upgrades, meta, rnd, addLog, run }) {
      // Цель — КОНКРЕТНАЯ копия боевой плитки из колоды забега: две копии одного id
      // качаются независимо (как у кузнеца). Фолбэк — типовая заточка из каталога.
      const deckIds = run && Array.isArray(run.deck) ? run.deck : [];
      const ups = run && Array.isArray(run.deckUps) ? run.deckUps : null;
      const idxs = [];
      for (let i = 0; i < deckIds.length; i++) {
        if (SHARPEN_TARGET_IDS.includes(deckIds[i])) idxs.push(i);
      }
      if (idxs.length && ups) {
        const i = idxs[rnd(idxs.length)];
        ups[i] = (ups[i] || 0) + 1;
        const nm = TILES_DEF.find(t => t.id === deckIds[i]).name;
        addLog(`🛠 Заточка: «${nm}» +1 к силе (эта копия)`, 'log-me');
        return `«${nm}» +1 к силе (${RUN})`;
      }
      const ids = SHARPEN_TARGET_IDS.filter(i2 => POOL[i2]);
      const id = ids[rnd(ids.length)];
      upgrades[id] = (upgrades[id] || 0) + 1;
      meta.upgrades[id] = upgrades[id];
      const nm = TILES_DEF.find(t => t.id === id).name;
      addLog(`🛠 Заточка: «${nm}» +1 к силе`, 'log-me');
      return `«${nm}» +1 к силе (${RUN})`;
    } },
  { id: 'temper', name: '🛡 Укрепление', group: 'upgrade', costs: [7, 16, 27, 40], maxLv: 4,
    lvText: lv => `плитка «Щит» +${TEMPER_BONUS[lv - 1]} к силе (${RUN})`,
    apply({ upgrades, meta, addLog }, lv) {
      const total = TEMPER_BONUS[lv - 1]; // итог уровня, а не дельта: описание и эффект совпадают
      upgrades.shield = total;
      meta.upgrades.shield = total;
      addLog(`🛡 Укрепление ур.${lv}: плитка «Щит» +${total} к силе`, 'log-me');
      return `плитка «Щит» +${total} к силе (${RUN})`;
    } },
  { id: 'venom', name: '⚗️ Яд', group: 'upgrade', costs: [9, 15, 22, 30], maxLv: 4,
    lvText: lv => `плитка «Яд» +${lv} к силе: яд врага +${lv} в ход (${RUN})`,
    apply({ upgrades, meta, addLog }, lv) {
      upgrades.poison = lv; // уровень = итоговая прибавка к силе плитки «Яд»
      meta.upgrades.poison = lv;
      addLog(`⚗️ Яд ур.${lv}: плитка «Яд» +${lv} к силе`, 'log-me');
      return `плитка «Яд» +${lv} к силе: яд +${lv}/ход (${RUN})`;
    } },
  { id: 'sandglass', name: '⏳ Песочные часы', group: 'upgrade', costs: [19, 30, 43], maxLv: 3,
    lvText: lv => {
      const total = levelBonus(lv);
      return `+${total} ${plural(total, 'сдвиг', 'сдвига', 'сдвигов')} в каждом бою (${RUN})`;
    },
    apply({ state, addLog }, lv) {
      const total = levelBonus(lv);
      const gain = total - levelBonus(lv - 1);
      state.maxMoves += gain;
      state.movesLeft += gain;
      addLog(`⏳ Песочные часы ур.${lv}: теперь у вас на ${total} ${plural(total, 'сдвиг', 'сдвига', 'сдвигов')} больше в каждом бою`, 'log-me');
      return `+${total} ${plural(total, 'сдвиг', 'сдвига', 'сдвигов')} в каждом бою (${RUN})`;
    } },
  { id: 'heart', name: '❤️ Сердце гиганта', group: 'upgrade', costs: [22, 36, 54], maxLv: 3,
    lvText: () => `+${HEART_HP_BONUS} к макс. HP и лечит на ${HEART_HP_BONUS} (${RUN})`,
    apply({ state, addLog, floater }) {
      state.playerMaxHp += HEART_HP_BONUS;
      state.playerHp = Math.min(state.playerMaxHp, state.playerHp + HEART_HP_BONUS);
      addLog(`❤️ Сердце гиганта: макс. HP +${HEART_HP_BONUS} (${RUN})`, 'log-me');
      floater('playerPanel', `+${HEART_HP_BONUS} ❤️`, 'fl-heal');
      return `+${HEART_HP_BONUS} макс. HP и лечит на ${HEART_HP_BONUS} (${RUN})`;
    } },
  { id: 'luck', name: '🍀 Клевер', group: 'upgrade', costs: [15, 24, 35], maxLv: 3,
    lvText: lv => `+${LUCK_REWARD_BONUS * lv} 🪙 к награде за победу (${RUN})`,
    apply({ meta, addLog }, lv) {
      meta.luck = LUCK_REWARD_BONUS * lv; // уровень = итоговая прибавка к награде
      addLog(`🍀 Клевер: награда за победу +${meta.luck} 🪙`, 'log-me');
      return `+${meta.luck} 🪙 к награде за победу (${RUN})`;
    } },
  { id: 'crit', name: '🎯 Меткость', group: 'upgrade', costs: [12, 22, 32, 47], maxLv: 4,
    lvText: lv => `+${critChancePercent(lv) - critChancePercent(0)}% к шансу крита (итого ${critChancePercent(lv)}%, ${RUN})`,
    apply({ addLog }, lv) {
      addLog(`🎯 Меткость ур.${lv}: шанс крита теперь ${critChancePercent(lv)}%`, 'log-me');
      return `+${critChancePercent(lv) - critChancePercent(0)}% к шансу крита (итого ${critChancePercent(lv)}%, ${RUN})`;
    } },
  { id: 'armor', name: '🪖 Доспех', group: 'upgrade', costs: [11, 20, 31], maxLv: 3,
    lvText: lv => {
      const total = levelBonus(lv);
      return `бой начинается с ${total} ${plural(total, 'блока', 'блоков', 'блоков')} (${RUN})`;
    },
    apply({ state, addLog }, lv) {
      const total = levelBonus(lv);
      const gain = total - levelBonus(lv - 1);
      state.block += gain;
      addLog(`🪖 Доспех ур.${lv}: бой начинается с ${total} ${plural(total, 'блока', 'блоков', 'блоков')}`, 'log-me');
      return `бой начинается с ${total} ${plural(total, 'блока', 'блоков', 'блоков')} (${RUN})`;
    } },

  // ===== Расходники (разовые, применяются сразу при покупке) =====
  { id: 'elixir', name: '❤️ Эликсир', group: 'consumable', cost: 11,
    desc: `+${ELIXIR_HP_BONUS} к макс. HP (${RUN}) и лечит на ${ELIXIR_HP_BONUS}`,
    apply({ state, addLog, floater }) {
      state.playerMaxHp += ELIXIR_HP_BONUS;
      state.playerHp = Math.min(state.playerMaxHp, state.playerHp + ELIXIR_HP_BONUS);
      addLog(`❤️ Эликсир: макс. HP +${ELIXIR_HP_BONUS} и лечит на ${ELIXIR_HP_BONUS}`, 'log-me');
      floater('playerPanel', `+${ELIXIR_HP_BONUS} ❤️`, 'fl-heal');
      return `+${ELIXIR_HP_BONUS} макс. HP (${RUN}) и лечение на ${ELIXIR_HP_BONUS}`;
    } },
  { id: 'fullheal', name: '🧪 Полное лечение', group: 'consumable', cost: 12,
    desc: 'Восстанавливает всё HP',
    apply({ state, addLog, floater }) {
      const h = state.playerMaxHp - state.playerHp;
      state.playerHp = state.playerMaxHp;
      addLog('🧪 Полное лечение: HP восстановлены!', 'log-me');
      if (h > 0) floater('playerPanel', `+${h} ❤️`, 'fl-heal');
      return h > 0 ? `HP восстановлены (+${h})` : 'HP уже полны';
    } },
  { id: 'scout', name: '🗺 Разведывательная карта', group: 'consumable', cost: 13,
    desc: `+${SCOUT_REROLLS} бесплатный реролл трофея или прилавка (запас до ${SHOP_CONFIG.maxFreeRerolls})`,
    limit: meta => (meta.freeRerolls || 0) < SHOP_CONFIG.maxFreeRerolls,
    apply({ meta, addLog }) {
      meta.freeRerolls = (meta.freeRerolls || 0) + SCOUT_REROLLS;
      addLog(`🗺 Разведывательная карта: бесплатных рероллов в запасе ${meta.freeRerolls}`, 'log-me');
      return `+${SCOUT_REROLLS} бесплатный реролл трофея/прилавка (в запасе ${meta.freeRerolls})`;
    } },
  // ===== Реликвии (уникальные, с компромиссом; покупаются один раз за забег) =====
  { id: 'pact', name: '🩸 Кровавый пакт', group: 'relic', unique: true, rare: true, cost: 24,
    desc: `+${PACT_ATTACK_BONUS} к силе всех боевых плиток. Минус: −${PACT_HP_PENALTY} макс. HP.`,
    apply({ state, meta, addLog, floater }) {
      meta.rareBought.pact = true;
      state.playerMaxHp = Math.max(MIN_MAX_HP, state.playerMaxHp - PACT_HP_PENALTY);
      state.playerHp = Math.min(state.playerHp, state.playerMaxHp);
      addLog(`🩸 Кровавый пакт: все боевые плитки +${PACT_ATTACK_BONUS}, но −${PACT_HP_PENALTY} макс. HP`, 'log-me');
      floater('playerPanel', `−${PACT_HP_PENALTY} ❤️`, 'fl-dmg');
      return `боевые плитки +${PACT_ATTACK_BONUS} (${RUN}), −${PACT_HP_PENALTY} макс. HP`;
    } },
  { id: 'charm', name: '🧿 Оберег', group: 'relic', unique: true, rare: true, cost: 21,
    desc: `Проклятия не ослабляют ваши плитки (но цепочку ↑+ всё равно рвут). Минус: −${CHARM_REWARD_PENALTY} 🪙 к награде за победу.`,
    apply({ meta, addLog }) {
      meta.rareBought.charm = true;
      addLog(`🧿 Оберег: проклятия не ослабляют плитки, но награда −${CHARM_REWARD_PENALTY} 🪙`, 'log-me');
      return `проклятия не ослабляют плитки (${RUN}), −${CHARM_REWARD_PENALTY} 🪙 к награде`;
    } },
  { id: 'greed', name: '👑 Корона жадности', group: 'relic', unique: true, rare: true, cost: 18,
    desc: `+${GREED_REWARD_BONUS} 🪙 к награде за победу. Минус: −${GREED_MOVES_PENALTY} сдвиг в каждом бою.`,
    apply({ state, meta, addLog }) {
      meta.rareBought.greed = true;
      state.maxMoves = Math.max(MIN_MAX_MOVES, state.maxMoves - GREED_MOVES_PENALTY);
      state.movesLeft = Math.min(state.movesLeft, state.maxMoves);
      addLog(`👑 Корона жадности: награда +${GREED_REWARD_BONUS} 🪙, но −${GREED_MOVES_PENALTY} сдвиг в каждом бою`, 'log-me');
      return `+${GREED_REWARD_BONUS} 🪙 к награде (${RUN}), −${GREED_MOVES_PENALTY} сдвиг`;
    } },
  { id: 'phoenix', name: '🪶 Перо Феникса', group: 'relic', unique: true, rare: true, cost: 29,
    desc: `Один раз за бой смертельный удар оставляет 1 HP. Минус: награда за этот бой −${PHOENIX_REWARD_PENALTY} 🪙.`,
    apply({ meta, addLog }) {
      meta.rareBought.phoenix = true;
      addLog(`🪶 Перо Феникса: смерть отступит один раз в каждом бою (награда за такой бой −${PHOENIX_REWARD_PENALTY} 🪙)`, 'log-me');
      return `возрождение с 1 HP раз за бой (${RUN}); награда за спасённый бой −${PHOENIX_REWARD_PENALTY} 🪙`;
    } },
  { id: 'alchemist', name: '⚗️ Алхимик', group: 'relic', unique: true, rare: true, cost: 24,
    desc: `Лечащие плитки (Лечение, Зелье, Мясо, Травы) +${ALCHEMIST_HEAL_BONUS} к силе. Минус: боевые плитки −${ALCHEMIST_ATTACK_PENALTY} к силе.`,
    apply({ meta, addLog }) {
      meta.rareBought.alchemist = true;
      addLog(`⚗️ Алхимик: лечащие плитки +${ALCHEMIST_HEAL_BONUS} к силе, боевые −${ALCHEMIST_ATTACK_PENALTY}`, 'log-me');
      return `лечащие плитки +${ALCHEMIST_HEAL_BONUS} (${RUN}), боевые плитки −${ALCHEMIST_ATTACK_PENALTY}`;
    } },
  { id: 'talisman', name: '🪬 Защитный талисман', group: 'relic', unique: true, rare: true, cost: 26,
    desc: `Первый удар врага в каждом бою слабее на ${TALISMAN_ABSORB}. Минус: лечащие плитки −${TALISMAN_HEAL_PENALTY} к силе.`,
    apply({ meta, addLog }) {
      meta.rareBought.talisman = true;
      addLog(`🪬 Защитный талисман: первый удар врага в бою слабее на ${TALISMAN_ABSORB}, но лечащие плитки −${TALISMAN_HEAL_PENALTY}`, 'log-me');
      return `первый удар врага в бою −${TALISMAN_ABSORB} урона (${RUN}), лечащие плитки −${TALISMAN_HEAL_PENALTY}`;
    } },
  { id: 'compass', name: '🧭 Рунический компас', group: 'relic', unique: true, rare: true, cost: 26,
    desc: `Самая сильная цепочка ↑+ в верхнем ряду усиливается на +${COMPASS_BOOST_BONUS}. Минус: остальные цепочки ↑+ слабее на ${COMPASS_OTHER_PENALTY}.`,
    apply({ meta, addLog }) {
      meta.rareBought.compass = true;
      addLog(`🧭 Рунический компас: самая сильная цепочка ↑+ +${COMPASS_BOOST_BONUS}, остальные −${COMPASS_OTHER_PENALTY}`, 'log-me');
      return `самая сильная цепочка ↑+ +${COMPASS_BOOST_BONUS}, остальные цепочки −${COMPASS_OTHER_PENALTY} (${RUN})`;
    } },
  { id: 'seal', name: '🏅 Трофейная печать', group: 'relic', unique: true, rare: true, cost: 21,
    desc: `+${SEAL_ELITE_BONUS} 🪙 за элиту и +${SEAL_BOSS_BONUS} 🪙 за босса. Минус: обычные бои платят на ${SEAL_BATTLE_PENALTY} 🪙 меньше.`,
    apply({ meta, addLog }) {
      meta.rareBought.seal = true;
      addLog(`🏅 Трофейная печать: +${SEAL_ELITE_BONUS} 🪙 за элиту, +${SEAL_BOSS_BONUS} 🪙 за босса, обычные бои −${SEAL_BATTLE_PENALTY} 🪙`, 'log-me');
      return `элита +${SEAL_ELITE_BONUS} 🪙, босс +${SEAL_BOSS_BONUS} 🪙, обычный бой −${SEAL_BATTLE_PENALTY} 🪙 (${RUN})`;
    } },
  { id: 'contract', name: '📜 Рискованный контракт', group: 'relic', unique: true, rare: true, cost: 6,
    desc: `+${CONTRACT_GOLD} 🪙 сейчас. Минус: −${CONTRACT_HP_COST} макс. HP (${RUN}).`,
    apply({ state, meta, run, addLog, floater }) {
      meta.rareBought.contract = true;
      meta.gold += CONTRACT_GOLD;
      if (run && typeof run.goldEarned === 'number') run.goldEarned += CONTRACT_GOLD;
      state.playerMaxHp = Math.max(MIN_MAX_HP, state.playerMaxHp - CONTRACT_HP_COST);
      state.playerHp = Math.min(state.playerHp, state.playerMaxHp);
      addLog(`📜 Рискованный контракт: +${CONTRACT_GOLD} 🪙 сейчас, но −${CONTRACT_HP_COST} макс. HP`, 'log-me');
      floater('playerPanel', `+${CONTRACT_GOLD}🪙 −${CONTRACT_HP_COST} ❤️`, 'fl-gold');
      return `+${CONTRACT_GOLD} 🪙 сейчас, −${CONTRACT_HP_COST} макс. HP (${RUN})`;
    } },
];
