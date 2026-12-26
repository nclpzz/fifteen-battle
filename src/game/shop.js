/* ===== Лавка: чистый отбор предложений и цены =====
   Без DOM и без импорта state.js — используется в state.js и в аналитике (tests/economy.mjs).
   Каталог прилавка = SHOP_GOODS (улучшения, расходники, реликвии) + активные навыки из skills.js.
   Правила:
     - товары не повторяются в одном прилавке;
     - купленные уникальные реликвии/максимальные улучшения не предлагаются;
     - навык предлагается, пока не достиг максимума уровня; новый навык — только
       если в панели есть свободный слот (4 слота, SKILL_SLOTS);
     - на прилавке всегда есть хотя бы один недорогой товар (SHOP_CONFIG.cheapOfferCost). */
import { SHOP_CONFIG, GROUP_ORDER, groupInfo } from '../data/shop-config.js';
import { shopPrice } from '../data/balance.js';
import { SHOP_GOODS } from '../data/shop-items.js';
import { SKILLS } from '../data/skills.js';
import {
  skillAcquireState, skillDesc, skillCharges, setSkillLevel, skillMaxLv, skillLevel, firstFreeSkillSlot,
} from './skills.js';

// Товар-навык: первый уровень занимает первый свободный слот панели,
// повторная покупка поднимает уровень (тот же слот). Владение — meta.skills[id] = уровень.
export function skillGoods() {
  return SKILLS.map(skill => ({
    id: skill.id,
    name: skill.name,
    icon: skill.icon || '',
    group: 'skill',
    unique: true,
    rare: false,
    skillId: skill.id,
    maxLv: skillMaxLv(skill),
    costs: skill.costs.slice(),
    cost: skill.cost,
    uses: skill.uses || 1,
    usesPerLv: skill.usesPerLv,
    desc: `${skillDesc(skill, 1)} · ${skillCharges(skill, 1)} раз за бой`,
    lvText: lv => `${skillDesc(skill, lv)} · ${skillCharges(skill, lv)} раз за бой`,
    apply({ meta, addLog }, lv = 1) {
      const level = setSkillLevel(meta, skill.id, lv);
      if (!level) return null; // слотов нет — навык не записан (покупка так же заблокирована)
      const text = `${skillDesc(skill, level)} · ${skillCharges(skill, level)} раз за бой`;
      if (typeof addLog === 'function') {
        addLog(`${skill.name}: ${level > 1 ? `уровень ${level}` : 'навык открыт'} — ${skillDesc(skill, level)}`, 'log-me');
      }
      return text;
    },
  }));
}

// Полный каталог прилавка: обычные товары + активные навыки.
export function shopCatalog() {
  return SHOP_GOODS.concat(skillGoods());
}

export function goodGroup(good) {
  return good && good.group ? good.group : 'upgrade';
}

export function isLeveledGood(good) {
  return Array.isArray(good && good.costs) && good.costs.length > 0;
}

// Предел уровня улучшения (для уровневых товаров равен длине списка цен).
export function goodMaxLv(good) {
  if (good && good.maxLv) return good.maxLv;
  return isLeveledGood(good) ? good.costs.length : 1;
}

// Следующий уровень товара для текущего профиля забега.
export function goodLevel(good, meta) {
  if (good && good.group === 'skill') return skillLevel(meta, good.id) + 1; // уровень навыка: покупка = +1
  if (!isLeveledGood(good)) return 1;
  const owned = (meta && meta.itemLv && meta.itemLv[good.id]) || 0;
  return owned + 1;
}

// Базовая цена уровня (до наценки глубины): у уровневых — costs[lv-1], у разовых — cost.
export function goodBaseCost(good, lv = 1) {
  if (isLeveledGood(good)) {
    const idx = Math.min(Math.max(1, lv), good.costs.length) - 1;
    return good.costs[idx];
  }
  return good.cost || 0;
}

// Итоговая цена с наценкой глубины (акт 1 — без наценки).
export function goodCost(good, lv, act = 1) {
  return shopPrice(goodBaseCost(good, lv), act);
}

// Товар уже исчерпан: уникальная реликвия куплена, навык — на максимуме уровня.
// (Навык до максимума остаётся в продаже как улучшение уровня, если есть слот/он уже открыт.)
export function goodOwned(good, meta) {
  if (!good) return false;
  if (good.group === 'skill') return skillLevel(meta, good.id) >= skillMaxLv(good);
  if (good.unique) return !!(meta && meta.rareBought && meta.rareBought[good.id]);
  return false;
}

// Можно ли ещё предложить товар: не исчерпан, есть место (у навыка — свободный слот
// для нового или запас уровней для улучшения) и проходит своё правило limit.
export function goodAvailable(good, meta) {
  if (!good) return false;
  if (good.group === 'skill') return skillAcquireState(meta, good).ok;
  if (goodOwned(good, meta)) return false;
  if (isLeveledGood(good)) {
    const owned = (meta && meta.itemLv && meta.itemLv[good.id]) || 0;
    if (owned >= goodMaxLv(good)) return false;
  }
  if (typeof good.limit === 'function' && !good.limit(meta || {})) return false;
  return true;
}

// Запись прилавка: копия товара + уровень. Покупка идёт по этой записи.
export function offerFromGood(good, meta) {
  return { ...good, lv: goodLevel(good, meta) };
}

// Восстановление записи прилавка из снимка партии (P1.1): товар берём ИЗ КАТАЛОГА по id
// (функции apply/lvText не сериализуются), уровень покупки — сохранённый, чтобы цены
// уже выданных предложений совпадали с моментом сохранения.
export function restoreOffer(rec) {
  if (!rec || !rec.id) return null;
  const good = shopCatalog().find(g => g.id === rec.id);
  if (!good) return null;
  const lv = Number.isFinite(rec.lv) && rec.lv >= 1 ? Math.floor(rec.lv) : 1;
  return { ...good, lv };
}

// Как долго действует эффект покупки (для рюкзака и карточки товара).
export function inventoryDuration(good, lv = 1) {
  const group = groupInfo(goodGroup(good));
  if (goodGroup(good) === 'skill') return `${group.duration} · ${skillCharges(good, lv)} раз за бой`;
  return group.duration;
}

function shuffleWith(list, random) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
  }
  return out;
}

function offerCostOf(good, meta) {
  return goodBaseCost(good, goodLevel(good, meta));
}

// Гарантия «на прилавке есть что-то по карману»: если все выбранные товары дороже порога,
// самый дорогой слот заменяется случайным дешёвым из доступного каталога.
function ensureCheapOffer(picked, catalog, meta, random, protectedIds = new Set()) {
  if (!picked.length) return;
  if (picked.some(g => offerCostOf(g, meta) <= SHOP_CONFIG.cheapOfferCost)) return;
  const cheapPool = catalog.filter(g => !picked.includes(g) && offerCostOf(g, meta) <= SHOP_CONFIG.cheapOfferCost);
  if (!cheapPool.length) return;
  const cheap = cheapPool[Math.floor(random() * cheapPool.length) % cheapPool.length];
  let worstIdx = 0, worstCost = -1;
  picked.forEach((g, i) => {
    if (protectedIds.has(g.id)) return;
    const cost = offerCostOf(g, meta);
    if (cost > worstCost) { worstCost = cost; worstIdx = i; }
  });
  if (worstCost >= 0) picked[worstIdx] = cheap;
}

function groupOrder(good) {
  const idx = GROUP_ORDER.indexOf(goodGroup(good));
  return idx < 0 ? GROUP_ORDER.length : idx;
}

function sortOffers(offers, meta) {
  return offers.slice().sort((a, b) =>
    (groupOrder(a) - groupOrder(b)) || (offerCostOf(a, meta) - offerCostOf(b, meta)));
}

/* Прилавок: неповторяющиеся предложения, сгруппированные по порядку SHOP_GROUPS.
   options: { meta, random, guaranteedSkill } — гарантированный ранний навык защищён от
   замены дешёвым товаром; в остальных случаях навыки чаще конкурируют с реликвиями. */
export function rollShopOffers({ meta = {}, random = Math.random, guaranteedSkill = null } = {}) {
  const catalog = shopCatalog().filter(g => goodAvailable(g, meta));
  const skills = shuffleWith(catalog.filter(g => goodGroup(g) === 'skill'), random);
  const relics = shuffleWith(catalog.filter(g => goodGroup(g) === 'relic'), random);
  const regular = shuffleWith(catalog.filter(g => goodGroup(g) !== 'skill' && goodGroup(g) !== 'relic'), random);
  const picked = [];
  const protectedIds = new Set();
  const count = Math.min(SHOP_CONFIG.offerCount, catalog.length);

  // Первую лавку нового забега делаем обучающей: «Обмен» гарантированно появляется,
  // если навык ещё не открыт и есть свободный слот. Это не бесплатная выдача — его нужно купить.
  const guaranteed = guaranteedSkill && skills.find(g => g.id === guaranteedSkill);
  if (guaranteed && count > 0) {
    picked.push(guaranteed);
    protectedIds.add(guaranteed.id);
    skills.splice(skills.indexOf(guaranteed), 1);
  }

  while (picked.length < count) {
    const canSkill = skills.length > 0;
    const canRelic = relics.length > 0;
    const canSpecial = canSkill || canRelic;
    const canRegular = regular.length > 0;
    if (!canSpecial && !canRegular) break;

    const wantSpecial = canSpecial && (!canRegular || random() < SHOP_CONFIG.specialChance);
    if (!wantSpecial) {
      picked.push(regular.pop());
      continue;
    }

    // Навыки дают новые действия в бою; повышаем их долю среди редких покупок,
    // но сохраняем реликвии как альтернативу с компромиссами.
    const chooseSkill = canSkill && (!canRelic || random() < SHOP_CONFIG.skillSpecialChance);
    picked.push(chooseSkill ? skills.pop() : relics.pop());
  }

  ensureCheapOffer(picked, catalog, meta, random, protectedIds);
  return sortOffers(picked.map(g => offerFromGood(g, meta)), meta);
}

/* Ранняя гарантия «Обмена»: в ПЕРВОЙ лавке забега навык «Обмен» попадает на прилавок,
   если он ещё не куплен и в панели есть свободный слот (те же правила, что в
   rollShopOffers и openShop). Прилавок здесь НЕ генерируется — только цена и достаток
   золота для подписи на узле карты (P0.3).
   Возвращает { skillId, name, price, gold, missing, enough } либо null, если гарантия
   не действует (лавка не первая, навык уже куплен, слотов нет). */
export function firstShopSwapPromise({ meta = {}, run = {} } = {}) {
  const shopsVisited = Number.isInteger(run && run.shopsVisited) ? Math.max(0, run.shopsVisited) : 0;
  if (shopsVisited > 0) return null;
  const skill = SKILLS.find(s => s.id === 'swap');
  if (!skill) return null;
  if (skillLevel(meta, 'swap') > 0) return null;
  if (firstFreeSkillSlot(meta) < 0) return null;
  const act = (run && run.map && run.map.act) || 1;
  const base = Array.isArray(skill.costs) && skill.costs.length ? skill.costs[0] : (skill.cost || 0);
  const price = shopPrice(base, act);
  const gold = Math.max(0, Math.floor(Number(meta.gold) || 0));
  const missing = Math.max(0, price - gold);
  return { skillId: 'swap', name: skill.name, price, gold, missing, enough: missing === 0 };
}

// Запись рюкзака для покупки: имя, эффект, группа и срок действия.
export function inventoryEntry(offer, lv, effect) {
  const group = goodGroup(offer);
  const leveled = isLeveledGood(offer);
  return {
    id: offer.id,
    name: offer.name + (leveled && lv > 1 ? ' ур.' + lv : ''),
    effect,
    group,
    duration: inventoryDuration(offer, lv),
    count: 1,
  };
}
