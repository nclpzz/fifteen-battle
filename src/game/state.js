import { makeEnemy, rescaleSavedBattle, ENEMIES } from '../data/enemies.js';
import {
  levelBonus, RUNE_LEVEL_GOLD, critChance as calcCritChance, playerMaxBaseHp,
  BASE_MAX_MOVES, GREED_MOVES_PENALTY, GREED_REWARD_BONUS, CHARM_REWARD_PENALTY,
  PHOENIX_REWARD_PENALTY, SEAL_ELITE_BONUS, SEAL_BOSS_BONUS, SEAL_BATTLE_PENALTY,
  PHASE_DODGE_CHANCE, RAGE_TURN_PERIOD, HEX_TURN_PERIOD, HEX_MOVE_PENALTY,
  ENEMY_REGEN_HEAL, ENEMY_DRAIN_HEAL, ENEMY_VENOM_DMG, ENEMY_VENOM_TURNS,
  MAX_STATUS_TURNS, POISON_TURNS, POISON_MAX_DMG, STING_POISON_DMG, STING_POISON_TURNS, FROST_MAX, FROST_TURNS,
  SHOP_MAX_INVENTORY,
  smithPrice, rerollPrice, campfireHeal, treasureGold, hpRewardBonus, enemyRewardWithProgress, ENEMY_SCALING,
  ENEMY_TURN_ATK_PERIOD, ENEMY_TURN_ATK_CHANCE,
  WARDEN_SHIELD_GAIN, WARDEN_SHIELD_CAP, ROBBER_STEAL, ROBBER_LOOT_BONUS,
  HUNTER_MOVE_THRESHOLD, HUNTER_ATTACK_BONUS, DEATH_GOLD_PENALTY, ECHO_BONUS_BY_NEIGHBOR,
} from '../data/balance.js';
import {
  shuffle, nextTurnShuffle, evolutionFor, PIN_RESERVE, rnd, makeGrid, isAdjacent, injectTemporaryCurse, restoreTemporaryCurse,
  makeGridFromDeck, rollDraftOffers, buildDeck, tileDef, replaceDeckTile, isUpgradable,
} from './board.js';
import {
  rollShopOffers as shopRollOffers, goodAvailable, goodMaxLv, isLeveledGood, inventoryEntry, goodGroup,
  restoreOffer,
} from './shop.js';
import {
  captureRun, encodeSnapshot, decodeSnapshot, snapshotMatchesCampaign, snapshotSummary,
  restoreGrid, restoreTile,
} from './snapshot.js';
import {
  normalizeLore, markLore, loreHas, loreComplete, loreCount, loreSnapshot, LORE_MARKS,
} from './lore.js';
import {
  skillLevel, skillStatus, skillBlockedText, skillBlockedBuyText, skillAcquireState,
  skillCooldown as skillCooldownFor, initialSkillUses as buildSkillUses, swapBudget,
  isValidSkillTarget, skillHasTargets, migrateLegacySkills, skillSlots,
} from './skills.js';
import { skillById } from '../data/skills.js';
import { generateMap, nodeAt, availableNodes, enterMapNode } from './map.js';
import {
  createCampaign, normalizeCampaign, spendLife, isCampaignOver, startNewCampaign as resetCampaign, campaignSnapshot,
} from './campaign.js';
import {
  colBoostInfo as gridBoostInfo, colCurse as gridCurse, boostChargeEvents,
  effectivePower, tileBasePower, adjacentBattleBonus, berserkSelfDamage, critMultiplier, applyArmor, frostCut as calcFrostCut,
  applyBlock, gainBlock, damageHp, healHp, vampHeal, MIRROR_WEB_CHANCE,
  runePlan, RUNES, compassDeltas, talismanCutFor, forecastTurn as calcForecastTurn,
} from './combat.js';
import {
  arrangeTutorialStart, hintText as tutorialHintText, hintResultText as tutorialResultText, isHintMove,
} from './tutorial.js';
import { platform } from '../platform/adapter.js';
import {
  configureRender, render, updateUI, addLog, enemyIntro, floater, shakeBoard,
  bannerShow, bannerHide, clearBoardFocus, clearTileFlash, setBoardFocus, renderShop, renderInventory,
  bindSound, renderSoundBtn, renderResult, hideResult, hideInvTip, hidePreviewTip, showPreviewTip, sfx, totalsRow, plural,
  renderMap, renderDraft, renderPick, renderCampfire, renderDeckView, hideOverlays,
  renderCampaignMenu, hideCampaignMenu, renderTutorial, showForecastDelta, clearForecastDelta,
  renderContinueMenu, hideContinueMenu,
  heroStrikeAnim, enemyAttackAnim, enemyHitAnim, enemyBlockAnim, enemyDodgeAnim, enemyStunnedAnim,
  enemyMissAnim, reflectAnim, playerHitAnim, playerBlockAnim, playerBuffAnim, resetAnimations,
  skillCastAnim, enemyDeathAnim, heroDeathAnim, victoryBurst, boostChargeAnim,
} from '../ui/render.js';

const turnsWord = n => plural(n, 'ход', 'хода', 'ходов');
const CURSE_TURNS = 2; // столько полных ходов действует временное проклятие некроманта


// ===== Кампания (профиль, сохраняется) и забег (сбрасывается только новой кампанией) =====
// Кампания = 3 жизни = один «забег». Смерть списывает одну жизнь и 30% золота, но забег
// НЕ сбрасывает: предметы, заточки, колода, карта и остальное золото остаются, а бой
// начинается заново с тем же врагом. В сохранение попадает только кампания: жизни,
// рекорд (лучший забег), счётчик врагов текущей кампании и звук. Кончились жизни —
// «Новая кампания» начинает всё с нуля.
function loadCampaign() {
  try {
    const saved = JSON.parse(platform.loadSave());
    return { campaign: normalizeCampaign(saved), hadSave: !!saved };
  } catch (e) {
    return { campaign: createCampaign(), hadSave: false };
  }
}
const loaded = loadCampaign();
const campaign = loaded.campaign;

// Заточка из лавки: id плитки -> +1 к силе. Живёт только текущий забег.
const upgrades = {};

// meta — профиль ТЕКУЩЕГО забега (золото, удача, предметы, заточки, рюкзак, навыки,
// бесплатные рероллы) плюс мостики-геттеры к кампании (враги кампании/рекорд — лучший забег/звук).
// Сбрасывается в resetRunProfile() только при новом забеге (новая кампания): смерть забег не обнуляет.
const meta = {
  get wins() { return campaign.wins; },
  set wins(v) { campaign.wins = v; },
  get best() { return campaign.best; },
  set best(v) { campaign.best = v; },
  get sound() { return campaign.sound; },
  set sound(v) { campaign.sound = v; },
  gold: 0,
  luck: 0,
  upgrades,
  inventory: [],
  itemLv: {},
  rareBought: {},   // купленные уникальные реликвии (один раз за забег)
  skills: {},       // открытые активные навыки (кнопки в бою)
  freeRerolls: 0,   // бесплатные рероллы прилавка/трофея (Разведывательная карта)
};

// В сохранение уходит только кампания (см. campaignSnapshot).
function saveMeta() { platform.saveMeta(campaignSnapshot(campaign)); }
// Старое сохранение сразу переписываем в новый формат: постоянные улучшения не переносятся.
if (loaded.hadSave) saveMeta();

/* ===== «Летопись» (P2.1): три разовые отметки за реально исполненные события =====
   Живут отдельным ключом (pyat_lore) через адаптер: не входят ни в pyat_save, ни в снимок
   партии и переживают новую кампанию. Дубли при загрузке схлопываются normalizeLore. */
const lore = normalizeLore(platform.loadLore());

function saveLoreNow() {
  if (typeof platform.saveLore === 'function') platform.saveLore(loreSnapshot(lore));
}

// Открыть отметку (только в момент настоящего исполнения события — не в прогнозе).
function recordLore(id) {
  if (!markLore(lore, id)) return false;
  saveLoreNow();
  const mark = LORE_MARKS[id];
  addLog(`📜 Летопись: «${mark ? mark.name : id}» — отметка открыта (${loreCount(lore)} из 3).`, 'win');
  if (loreComplete(lore)) addLog('📜 Летопись: все три приёма открыты — памятная рамка ждёт на экране итогов!');
  return true;
}

/* ===== Обучение (однократная подсказка первого хода, P0.1) =====
   Отметка завершения/пропуска хранится ОТДЕЛЬНО от pyat_save — своим ключом через адаптер
   (pyat_tutorial). Пока отметки нет, в первом учебном ходе стартового боя показывается
   подсказка; любой иной ход, завершение хода или «Пропустить» закрывают её навсегда. */
const tutorialFlags = (() => {
  const saved = platform.loadTutorial();
  return { firstMoveDone: !!(saved && saved.firstMoveDone) };
})();

function saveTutorialFlags() {
  if (typeof platform.saveTutorial === 'function') platform.saveTutorial({ ...tutorialFlags });
}

// Контекст расчёта подсказки — те же правила, что в бою (HP, реликвии, компас).
function tutorialContext() {
  return { meta, playerHp: state ? state.playerHp : 0, playerMaxHp: state ? state.playerMaxHp : 0 };
}

// Отметить обучение пройденным/пропущенным (повторно не показываем).
function finishTutorial(resolved, note) {
  tutorialFlags.firstMoveDone = true;
  saveTutorialFlags();
  if (state && state.tutorial) state.tutorial.resolved = resolved;
  if (note) addLog(note);
}

// Перед залпом убираем и подсказку, и результат учебного сдвига.
function expireTutorial() {
  if (!state.tutorial) return;
  if (!state.tutorial.resolved) finishTutorial('moved', 'Обучение пропущено.');
  state.tutorial = null;
}

// «Пропустить» в плашке подсказки: закрывает обучение навсегда, ничего не тратит.
function skipTutorial() {
  if (!state || !state.tutorial || state.tutorial.resolved) return;
  finishTutorial('skipped', '🎓 Обучение пропущено — подсказка больше не появится.');
  render();
}

// Прогноз «до/после» действия — для дельт сводки (P0.2). forecastTurn чистый: RNG не тратит.
function forecastNow() {
  return calcForecastTurn(state, meta);
}
function publishForecastDelta(before) {
  if (!before || !state) return;
  const after = forecastNow();
  showForecastDelta(before, after);
}

/* ===== Снимок партии: сохранить / прочитать / продолжить (P1.1) =====
   Отдельный ключ (pyat_run) через адаптер; pyat_save v2 не меняется. Снимок пишется после
   ЗАВЕРШЁННЫХ действий и переходов фаз, никогда — посреди расчёта залпа. */
let saveWarned = false;

function clearRunSnapshot() {
  if (typeof platform.clearRunSnapshot === 'function') platform.clearRunSnapshot();
}

// Записать снимок текущего состояния. Возвращает true при успешной записи; при недоступном
// хранилище/квоте один раз пишет в журнал предупреждение и НИЧЕГО не обещает про «сохранено».
function saveRunNow() {
  if (!state || !state.enemy) return false;
  try {
    const snap = captureRun({ state, meta, run, campaign });
    const ok = platform.saveRunSnapshot(encodeSnapshot(snap));
    if (!ok && !saveWarned) {
      saveWarned = true;
      addLog('⚠ Хранилище недоступно или переполнено — партия не сохранится после перезагрузки.');
    }
    return !!ok;
  } catch (e) {
    return false;
  }
}

// Прочитать снимок и проверить его: версия, контрольная сумма, полнота, связь с кампанией.
function readRunSnapshot() {
  let raw = null;
  try { raw = platform.loadRunSnapshot(); } catch (e) { raw = null; }
  const parsed = decodeSnapshot(raw);
  if (!parsed.ok) return parsed;
  if (!snapshotMatchesCampaign(parsed.snapshot, campaign)) return { ok: false, reason: 'campaign-mismatch' };
  return parsed;
}

let pendingSnapshot = null; // снимок, ожидающий выбора игрока в окне «Продолжить»

/* Загрузка страницы (boot) — НЕ то же, что явный сброс (init).
   Есть валидный снимок → показываем окно «Продолжить» и НЕ начинаем новую игру (снимок цел).
   Нет снимка / он битый / от другой кампании / жизней нет → обычный новый забег (init). */
function boot() {
  const parsed = readRunSnapshot();
  if (parsed.ok && !isCampaignOver(campaign)) {
    pendingSnapshot = parsed.snapshot;
    hideOverlays();
    hideResult();
    clearForecastDelta();
    renderContinueMenu(snapshotSummary(pendingSnapshot));
    return false; // игра не начата: ждём «Продолжить» или «Новая игра»
  }
  pendingSnapshot = null;
  if (!parsed.ok && parsed.reason && parsed.reason !== 'empty') clearRunSnapshot(); // битый/чужой снимок убираем
  init();
  return true;
}

// «Новая игра» из окна продолжения: явный сброс (init) — старый снимок заменяется новым.
function newRunFromMenu() {
  pendingSnapshot = null;
  hideContinueMenu();
  init();
}

// «Продолжить»: применить проверенный снимок без повторной выдачи наград, покупок и смертей.
function continueRun() {
  if (!pendingSnapshot) return false;
  const snap = pendingSnapshot;
  pendingSnapshot = null;
  hideContinueMenu();
  const ok = applyRunSnapshot(snap);
  if (!ok) { init(); return false; }
  return true;
}

// Перенос профиля забега в ЖИВОЙ объект meta: геттеры кампании и общая ссылка upgrades целы.
function restoreMetaProfile(rec) {
  meta.gold = Number.isFinite(rec.gold) ? rec.gold : 0;
  meta.luck = Number.isFinite(rec.luck) ? rec.luck : 0;
  meta.itemLv = { ...(rec.itemLv || {}) };
  meta.rareBought = { ...(rec.rareBought || {}) };
  meta.skills = {};
  for (const pair of Array.isArray(rec.skills) ? rec.skills : []) {
    if (Array.isArray(pair) && pair[0]) meta.skills[pair[0]] = pair[1]; // порядок = слоты панели
  }
  meta.inventory = Array.isArray(rec.inventory) ? rec.inventory.map(it => ({ ...it })) : [];
  meta.freeRerolls = Number.isFinite(rec.freeRerolls) ? rec.freeRerolls : 0;
  meta.upgrades = upgrades; // общая ссылка не теряется
  for (const id of Object.keys(upgrades)) delete upgrades[id];
  Object.assign(upgrades, rec.upgrades || {});
}

function restoreTempCurse(saved, grid) {
  if (!saved || !Array.isArray(grid)) return null;
  const curseTile = grid[saved.curseIdx];
  if (!curseTile || curseTile.id !== 'curse') return null;
  const originalTile = restoreTile(saved.originalTile);
  if (!originalTile) return null;
  return { curseTile, originalTile, turnsLeft: Math.max(0, saved.turnsLeft | 0) };
}

// Применить снимок: состояние боя, забег и профиль. Награды/покупки/смерть НЕ повторяются.
function applyRunSnapshot(snap) {
  const data = snap && snap.data;
  if (!data || !data.state || !data.run || !data.meta) return false;
  if (!snapshotMatchesCampaign(snap, campaign)) return false;
  if (isCampaignOver(campaign)) return false; // при нуле жизней возрождения нет
  restoreMetaProfile(data.meta);
  run = {
    ...createRun(),
    ...data.run,
    map: data.run.map ? JSON.parse(JSON.stringify(data.run.map)) : generateMap({ act: 1 }),
    deck: (data.run.deck || []).slice(),
    deckUps: Array.isArray(data.run.deckUps) ? data.run.deckUps.slice() : (data.run.deck || []).map(() => 0),
  };
  const saved = data.state;
  const st = createStateShell();
  st.grid = restoreGrid(saved.grid);
  st.pin = Number.isInteger(saved.pinIndex) && saved.pinIndex < 4 ? st.grid[saved.pinIndex] || null : null;
  st.rune = RUNES.find(r => r.id === saved.rune)?.id || null;
  for (const {id} of RUNES) st.runeXP[id] = runePlan({grid:st.grid, runeXP:saved.runeXP}, id).xp;
  st.movesLeft = saved.movesLeft || 0;
  st.maxMoves = saved.maxMoves || 0;
  st.playerHp = saved.playerHp || 0;
  st.playerMaxHp = saved.playerMaxHp || 0;
  st.enemy = { ...saved.enemy };
  st.enemyHp = saved.enemyHp || 0;
  st.enemyMaxHp = saved.enemyMaxHp || 0;
  st.enemyAtk = saved.enemyAtk || 0;
  st.enemyShield = saved.enemyShield || 0;
  st.block = saved.block || 0;
  st.enemyPoison = { ...(saved.enemyPoison || { dmg: 0, turns: 0 }) };
  st.enemyFrost = { ...(saved.enemyFrost || { amt: 0, turns: 0 }) };
  st.playerPoison = { ...(saved.playerPoison || { dmg: 0, turns: 0 }) };
  st.nextMovePenalty = saved.nextMovePenalty || 0;
  st.enemyAtkCut = saved.enemyAtkCut || 0;
  st.reflectNext = !!saved.reflectNext;
  st.enemyStun = !!saved.enemyStun;
  st.phoenixUsed = !!saved.phoenixUsed;
  st.talismanUsed = !!saved.talismanUsed;
  st.skillUses = { ...(saved.skillUses || {}) };
  st.skillCooldown = { ...(saved.skillCooldown || {}) };
  st.swapsLeft = saved.swapsLeft || 0;
  st.turn = saved.turn || 1;
  st.gameOver = !!saved.gameOver;
  st.phase = saved.phase || 'battle';
  if (st.phase === 'battle' || st.phase === 'gameover') rescaleSavedBattle(st, run);
  st.draft = saved.draft ? { ...saved.draft, offers: (saved.draft.offers || []).slice() } : null;
  st.pick = saved.pick ? { ...saved.pick } : null;
  // Прилавок — через каталог (функции товаров не сериализуются), уровни и цены сохранены
  st.shopOffers = (saved.shopOffers || []).map(restoreOffer).filter(Boolean);
  st.shopRerolls = saved.shopRerolls || 0;
  st.shopOpen = st.phase === 'shop';
  st.tempCurse = restoreTempCurse(saved.tempCurse, st.grid);
  st.tutorial = saved.tutorial ? JSON.parse(JSON.stringify(saved.tutorial)) : null;
  // busy и незавершённый выбор цели сбрасываются БЕЗ списания зарядов
  st.busy = false;
  st.skillTarget = null;
  st.swapMode = false;
  st.lastMoved = null;
  state = st;
  view.swapSel = null;
  view.pendingSlide = null;
  clearForecastDelta();
  resetAnimations();
  hideResult();
  hideOverlays();
  document.getElementById('shopOverlay').classList.add('hidden');
  document.getElementById('log').innerHTML = '';
  addLog('⏳ Партия восстановлена с места остановки.');
  renderInventory();
  render();
  // Оверлей текущей фазы — без повторных наград/покупок/генераций
  switch (st.phase) {
    case 'draft': renderDraft(); break;
    case 'pick': renderPick(); break;
    case 'map': renderMap(); break;
    case 'shop': renderShop(); break;
    case 'campfire': renderCampfire(); break;
    case 'gameover': renderResult(isCampaignOver(campaign) ? 'campaign' : 'run'); break;
    default: break;
  }
  return true;
}

/* Первый учебный ход стартового боя: находим (или устраиваем перестановкой уже созданных
   экземпляров) позицию, где обычное оружие в верхнем ряду сдвигается в пустоту над ↑+.
   Генератор колоды, характеристики, заточки и последующие раскладки не меняются:
   arrangeTutorialStart только меняет местами ссылки в готовой сетке. */
function setupFirstMoveTutorial() {
  if (!state) return;
  state.tutorial = null;
  if (tutorialFlags.firstMoveDone) return;
  if (isCampaignOver(campaign)) return;   // жизни кончились — забег не начинается
  if (state.phase !== 'battle' || state.gameOver) return;
  if (run.wins !== 0 || state.turn !== 1) return; // только первый ход стартового боя
  const hint = arrangeTutorialStart(state.grid, tutorialContext());
  if (!hint) return;
  state.tutorial = { hint, resolved: null, result: null };
  const tail = hint.kind === 'boost'
    ? 'оружие встанет в столбец с усилением и ударит сильнее'
    : 'так плитка попадёт в верхний ряд';
  addLog(`💡 Первый ход: ${tutorialHintText(hint)} — ${tail}.`);
}

// Новый забег (новая кампания или первый запуск): никакого наследства — золото 0, пустой рюкзак,
// базовые характеристики, без купленных предметов, редких реликвий, заточек и бонуса удачи.
// Смерть этот профиль больше не сбрасывает: −30% золота, а предметы, навыки и колода остаются.
function resetRunProfile() {
  meta.gold = 0;
  meta.luck = 0;
  meta.inventory = [];
  meta.itemLv = {};
  meta.rareBought = {};
  meta.skills = {};
  meta.freeRerolls = 0;
  meta.upgrades = upgrades;
  for (const id of Object.keys(upgrades)) delete upgrades[id];
}

let state;
const view = {
  swapSel: null,
  pendingSlide: null, // визуальная анимация скольжения плиток (на логику не влияет)
};

function createRun() {
  return {
    wins: 0,
    turns: 0,
    damageDealt: 0,
    damageTaken: 0,
    goldEarned: 0,
    itemsBought: 0,
    defeatReason: '',
    // ===== Сага: карта и постоянная колода =====
    map: generateMap({ act: 1 }),   // карта акта (слои, узлы, связи)
    deck: [],                       // 15 id плиток — колода живёт весь забег
    deckUps: [],                    // заточки отдельных копий: массив, параллельный deck (кузнец/костёр)
    smithUsed: 0,                   // сколько раз нанят кузнец (цена растёт)
    shopsVisited: 0,                // первая лавка предлагает «Обмен» гарантированно
    draftsTaken: 0,                 // сколько трофеев влито в колоду
    lifeSpent: false,               // жизнь кампании за этот забег уже списана (защита от двойного списания)
  };
}

let run = createRun();

// Победы над семействами открывают только оформление. Данные переживают кампанию.
const collection = platform.loadBestiary();
const bestiary = {
  defeated: ENEMIES.filter(e => Array.isArray(collection.defeated) && collection.defeated.includes(e.id)).map(e => e.id),
  skin: 0,
};
const robes = [
  { name: 'Полночь', need: 0 }, { name: 'Прилив', need: 3 },
  { name: 'Закат', need: 7 }, { name: 'Золото', need: ENEMIES.length },
];
function wearRobe(index) {
  if (!Number.isInteger(index) || !robes[index] || bestiary.defeated.length < robes[index].need) return false;
  bestiary.skin = index;
  platform.saveBestiary(bestiary);
  return true;
}
if (Number.isInteger(collection.skin) && robes[collection.skin]?.need <= bestiary.defeated.length) {
  bestiary.skin = collection.skin;
}

configureRender({
  get state() { return state; },
  get run() { return run; },
  get campaign() { return campaign; },
  get lore() { return lore; },
  meta,
  view,
  onTileClick, togglePin, selectRune, bestiary, robes, wearRobe,
  onPurchase: purchaseOffer,
  onMapNode: enterNode,
  onDraftOffer: pickDraftOffer,
  onDraftSkip: skipDraft,
  onDraftReroll: rerollDraft,
  onDeckTile: deckTilePick,
  onCancelPick: cancelPick,
  onCampfireChoice: campfireChoice,
  onShopReroll: shopReroll,
  onSmithStart: smithStart,
  onSkillUse: useSkill,
  onDeckClose: () => render(),
  onTutorialSkip: skipTutorial,
});

// Контекст создания плиток боя: типовые улучшения (id → +сила, на все копии)
// и заточки отдельных копий deckUps (массив, параллельный run.deck).
function battleContext() {
  return { upgrades: meta.upgrades, ups: run.deckUps, meta };
}

// Пустой каркас состояния боя/фазы: одинаковый для нового забега и для загрузки снимка (P1.1).
function createStateShell() {
  return {
    grid: [], pin: null, rune: null, runeXP: {},
    movesLeft: 0,
    maxMoves: 0,
    playerHp: 0,
    playerMaxHp: 0,
    enemy: null,
    enemyHp: 0,
    enemyMaxHp: 0,
    enemyAtk: 0,
    enemyShield: 0,          // «Страж»: временный щит, поглощает урон до HP
    block: 0,
    enemyPoison: { dmg: 0, turns: 0 },
    enemyFrost: { amt: 0, turns: 0 },
    playerPoison: { dmg: 0, turns: 0 },
    nextMovePenalty: 0,
    enemyAtkCut: 0,           // «Капкан»: на сколько ослабнет следующая атака врага
    reflectNext: false,
    enemyStun: false,
    phoenixUsed: false,
    talismanUsed: false,       // «Защитный талисман»: первая атака врага в этом бою уже погашена
    skillUses: {},             // заряды активных навыков на этот бой (id -> остаток)
    skillCooldown: {},         // перезарядка навыков в ходах (id -> ходов осталось)
    skillTarget: null,         // режим выбора цели навыка: { id, level }
    swapsLeft: 0,              // «Обмен»: сколько обменов осталось в этом ходу
    swapMode: false,
    turn: 1,
    busy: false,
    gameOver: false,
    lastMoved: null,
    shopOffers: [],
    shopOpen: false,
    shopRerolls: 0,
    tempCurse: null,           // активное временное проклятие некроманта: { curseTile, originalTile, turnsLeft }
    phase: 'battle',           // battle | draft | pick | map | shop | campfire | gameover
    draft: null,               // активный трофей: { offers, picked, source, premium }
    pick: null,                // активный выбор плитки колоды: { purpose, newId, back }
    tutorial: null,            // подсказка первого хода: { hint, resolved: null|'done'|'skipped'|'moved', result }
  };
}

function init() {
  run = createRun();
  resetRunProfile(); // новая жизнь = чистый забег: золото, предметы, заточки, удача, рюкзак — с нуля
  // Постоянная колода забега: стартовый состав по DECK_COMPOSITION (адаптирован к первому врагу)
  const startEnemy = makeEnemy(run.wins, Math.random);
  const startDeck = buildRunDeck(startEnemy);
  run.deck = startDeck;
  // Стартовый узел карты уже сыгран: первый бой назначен сразу
  const startNode = nodeAt(run.map, run.map.startId);
  if (startNode) startNode.visited = true;
  const enemy = makeEnemy(run.wins, Math.random, startNode, { act: run.map.act }); // масштаб врага — по прогрессу текущего забега
  state = createStateShell();
  state.grid = makeGridFromDeck(run.deck, battleContext());
  state.movesLeft = baseMaxMoves();
  state.maxMoves = baseMaxMoves();
  state.playerHp = baseMaxHp();
  state.playerMaxHp = baseMaxHp();
  state.enemy = enemy;
  state.block = levelBonus(meta.itemLv.armor || 0);
  state.skillUses = initialSkillUses(); // заряды активных навыков на этот бой (id -> остаток)
  state.swapsLeft = swapBudget(meta);   // «Обмен»: сколько обменов осталось в этом ходу
  state.enemyHp = state.enemy.hp;
  state.enemyMaxHp = state.enemy.hp;
  state.enemyAtk = state.enemy.atk;
  view.swapSel = null;
  view.pendingSlide = null;
  resetAnimations();
  hideResult();
  hideOverlays();
  clearForecastDelta();
  document.getElementById('shopOverlay').classList.add('hidden'); // оверлей лавки не должен висеть над новой игрой
  document.getElementById('log').innerHTML = '';
  renderInventory(); // рюкзак нового забега пуст
  // Жизни кампании исчерпаны: забег не начинается, показываем экран завершения кампании
  if (isCampaignOver(campaign)) {
    state.gameOver = true;
    state.phase = 'gameover';
    clearRunSnapshot(); // при нуле жизней продолжать нечего — старый снимок инвалидируется
    addLog('Жизни закончились. Начни новую кампанию.');
    render();
    renderResult('campaign');
    return;
  }
  addLog('Сдвигай плитки в пустую клетку. В конце хода верхний ряд сработает слева направо.');
  addLog('Ставь усилители ↑+ под верхнюю плитку. Несколько подряд складываются.');
  addLog('Нажми на строку прогноза, чтобы увидеть расчёт.');
  if (meta.best > 0) addLog(`🏆 Рекорд за 3 жизни — ${meta.best}. Побед сейчас — ${meta.wins}.`);
  addLog(enemyIntro());
  setupFirstMoveTutorial();
  render();
  saveRunNow(); // новый забег сразу становится точкой возврата (продолжить после F5)
}

// Стартовый состав колоды: по DECK_COMPOSITION (взвешенный пул, ≤2 копий, адаптация к первому врагу).
// Заточки копий — параллельный массив нулей: каждая копия качается независимо.
function buildRunDeck(enemy) {
  const ids = buildDeck({ enemy, random: Math.random }).ids;
  run.deckUps = ids.map(() => 0);
  return ids;
}

function dealToEnemy(dmg, opts = {}) {
  if (dmg <= 0) return 0;
  const strikeTile = opts.tile || null;
  if (strikeTile) heroStrikeAnim(strikeTile, opts.col); // выпад героя + снаряд от плитки
  let d = dmg, crit = 0;
  const critChance = calcCritChance(meta.itemLv.crit || 0); // «Меткость» из лавки повышает шанс крита
  if (opts.canCrit && Math.random() < critChance) {
    crit = critMultiplier(opts.critMax, Math.random);
    d *= crit;
  }
  if (state.enemy.trait === 'phase' && Math.random() < PHASE_DODGE_CHANCE) {
    addLog(`👻 ${state.enemy.name} растворяется — удар прошёл насквозь!`, 'log-enemy');
    floater('enemyPanel', 'промах', 'fl-miss');
    enemyDodgeAnim();
    sfx('miss');
    return 0;
  }
  if (state.enemy.trait === 'armor' && !opts.pierce) {
    const armor = applyArmor(d, state.enemy.armor, opts.pierce);
    const absorbed = armor.absorbed;
    if (absorbed > 0) {
      d = armor.damage;
      addLog(`🗿 Броня гасит ${absorbed} урона`, 'log-enemy');
    }
  }
  // «Страж»: щит поглощает урон до HP (любой урон, включая яд и отражение)
  let shieldAbsorbed = 0;
  if ((state.enemyShield || 0) > 0 && d > 0) {
    shieldAbsorbed = Math.min(state.enemyShield, d);
    state.enemyShield -= shieldAbsorbed;
    d -= shieldAbsorbed;
    if (shieldAbsorbed > 0) {
      addLog(`🛡 Щит стража поглощает ${shieldAbsorbed} урона (осталось ${state.enemyShield})`, 'log-enemy');
      floater('enemyPanel', `🛡−${shieldAbsorbed}`, 'fl-block');
      enemyBlockAnim({ partial: d > 0, amount: shieldAbsorbed }); // синяя вспышка/искры вместо урона
    }
  }
  const previousEnemyHp = state.enemyHp;
  state.enemyHp = damageHp(state.enemyHp, d);
  // В статистику «нанесённого урона» входит и урон, съеденный щитом
  run.damageDealt += (previousEnemyHp - state.enemyHp) + shieldAbsorbed;
  if (d > 0) {
    const domFloat = floater('enemyPanel', (crit ? `КРИТ ×${crit}! −` : '−') + d, crit ? 'fl-crit' : 'fl-dmg');
    enemyHitAnim({ crit: crit > 0, critMul: crit, element: opts.element, tile: strikeTile });
    // Акцент крита — вместе с появлением числа: DOM-флоатер (GSAP) раскрывается ~0.1 с,
    // поэтому звук ставится на тот же момент; в CSS/canvas-пути задержки нет (P1.4).
    sfx(crit ? 'crit' : 'hit', crit && domFloat ? { delay: 0.1 } : undefined);
  }
  if (crit) addLog(`💥 Крит ×${crit}! Урон: ${d}`, 'log-me');
  return d;
}

async function endTurn() {
  if (!state || state.busy || state.gameOver || state.phase !== 'battle') return;
  run.turns++;
  state.busy = true;
  clearForecastDelta(); // смена хода — прежние дельты сводки убираем (P0.2)
  expireTutorial();     // конец первого хода — подсказка первого хода устарела (P0.1)
  state.lastMoved = null;
  if (state.swapMode) { state.swapMode = false; view.swapSel = null; }
  if (state.skillTarget) { state.skillTarget = null; view.swapSel = null; }
  render();

  addLog(`─── Ход ${state.turn} ───`);

  const totals = { dmg: 0, heal: 0, block: 0, poison: 0 };
  let reflectBonus = 0; // сумма ↑+ под «Зеркалом» в верхнем ряду — прибавится к отражению
  let curseAppliedThisTurn = false; // проклятие, наложенное в этот ход, не тратит срок в счётчике нового хода

  const rune = runePlan(state);
  let runeUsed = false;
  let lethalTile = null;
  const compass = compassDeltas(state.grid, meta); // «Рунический компас»: поправки к цепочкам ↑+
  for (let col = 0; col < 4; col++) {
    if (state.enemyHp <= 0) break;
    const top = state.grid[col];
    if (!top) {
      addLog(`⬜ Столбец ${col + 1} пуст — пропуск`);
      await sleep(200);
      continue;
    }
    const boostInfo = colBoostInfo(col);
    const contribIdx = boostInfo.tiles.concat(boostInfo.ampIdx >= 0 ? [boostInfo.ampIdx] : []);
    const runeBonus = rune.col === col ? rune.bonus : 0;
    const boost = boostInfo.boost + (compass[col] || 0) + runeBonus;
    if (runeBonus) {
      runeUsed = true;
      floater('playerPanel', rune.name + ' +' + runeBonus, 'fl-boost');
      addLog('◆ ' + rune.name + ' усиливает «' + top.name + '» на ' + runeBonus, 'log-me');
    }
    const below = state.grid[4 + col];
    const cursed = !!below && below.id === 'curse';
    const penalty = colCurse(col);
    // Сила с учётом правил самой плитки («Эхо» — соседи, «Берсерк» — половина HP), затем ↑+ и проклятие.
    const basePower = tileBasePower(state.grid, col, top, state.playerHp, state.playerMaxHp);
    const effective = effectivePower(basePower, boost, penalty);

    // Фокус: гасим всё лишнее, подсвечиваем влияющие плитки и проклятие
    setBoardFocus(col, contribIdx, cursed ? [4 + col] : []);
    await sleep(300);

    const board = document.getElementById('board');
    const el = board.children[col];
    if (el) {
      el.classList.add('active-glow');
      el.style.transform = 'scale(1.12)';
    }
    await sleep(250);

    // Буст, корона, призма и проклятие в верхнем ряду сами не действуют
    if (top.type === 'boost' || top.type === 'curse' || top.type === 'amplify') {
      const note = top.type === 'curse'
        ? 'в верхнем ряду не работает'
        : (top.type === 'amplify'
          ? 'в верхнем ряду бесполезна — усиливает ↑+ под верхней плиткой'
          : 'в верхнем ряду не бьёт — ↑+ действует под верхней плиткой');
      bannerShow(`<div class="calc-name">${top.icon} ${top.name}</div>
        <div class="calc-expr" style="font-size:14px; color:${top.type === 'curse' ? '#b06aff' : '#ffd700'}">${note}</div>
        <div class="calc-totals">${totalsRow(totals)}</div>`);
      addLog(top.type === 'curse'
        ? `💀 Проклятие в верхнем ряду не работает`
        : (top.type === 'amplify'
          ? `🔷 Призма работает только под цепочкой ↑+.`
          : `${top.icon} ${top.name}: поставь под верхнюю плитку.`));
      updateUI();
      await sleep(600);
      if (el) { el.classList.remove('active-glow'); el.style.transform = ''; }
      clearBoardFocus();
      continue;
    }

    if (cursed && penalty > 0) addLog(`💀 Проклятие ослабляет «${top.name}» на 3 (и рвёт цепочку ↑+)`);
    if (boostInfo.amplified) addLog(`🔷 Призма удваивает ↑+ цепочки: ${boostInfo.base} → ${boostInfo.boost}`);
    // «Летопись» (P2.1): атака с непрерывной цепочкой минимум из двух ↑+. Столбец дошёл до
    // исполнения (враг ещё жив, плитка не пассивная) — значит событие реальное, не прогноз.
    if ((top.type === 'attack' || top.type === 'vampire') && boostInfo.tiles.length >= 2 && boostInfo.boost > 0) {
      recordLore('chain');
    }

    const ampNote = boostInfo.amplified ? ' ×2🔷' : '';
    const compassNote = (runeBonus ? ' + ' + runeBonus + '◆' : '') + (compass[col] > 0 ? ` + ${compass[col]}🧭` : (compass[col] < 0 ? ` − ${-compass[col]}🧭` : ''));
    const boostExpr = boostInfo.tiles.length
      ? ' + ' + boostInfo.tiles.map(i => state.grid[i].boost).join(' + ')
      : '';
    const penStr = penalty ? ' − 3💀' : '';
    const baseExpr = top.type === 'stun'
      ? 'сеть'
      : (top.type === 'reflect'
        ? (effective > 0 ? `↑+${effective}` : 'зеркало')
        : (top.id === 'chaos'
          ? `${top.power + (top.aimBonus || 0) + 1}–${top.power + (top.aimBonus || 0) + 7}${boost ? ' +' + boost : ''}${penStr}`
          : (top.id === 'xbow'
            ? `(${basePower}${boostExpr}${ampNote}${compassNote})×2${penalty ? '−3' : ''}`
            : `${basePower}${boostExpr}${ampNote}${compassNote}${penStr}`)));
    bannerShow(`<div class="calc-name">${top.icon} ${top.name}</div>
      <div class="calc-expr">${baseExpr} = <span style="color:#777">…</span></div>
      <div class="calc-totals">${totalsRow(totals)}</div>`);
    await sleep(500);

    let resultStr = '';
    let cls = 'p-' + top.type;

    if (top.type === 'attack') {
      if (top.id === 'chaos') {
        // 1–7 + заточка (и сдвиг от «Прицела»): при +1 диапазон становится 2–8
        const roll = effectivePower(top.power + (top.aimBonus || 0) + 1 + rnd(7), boost, penalty);
        const dealt = dealToEnemy(roll, { canCrit: true, tile: top, col });
        totals.dmg += dealt;
        resultStr = `${dealt} урона`;
        addLog(`🎲 Хаос: выпало ${roll} — нанесено ${dealt}`, 'log-me');
      } else if (top.id === 'bomb') {
        const dealt = dealToEnemy(effective, { canCrit: true, tile: top, col });
        const previousPlayerHp = state.playerHp;
        state.playerHp = damageHp(state.playerHp, 3);
        if (previousPlayerHp > 0 && !state.playerHp) lethalTile = top.name;
        run.damageTaken += previousPlayerHp - state.playerHp;
        totals.dmg += dealt;
        resultStr = `${dealt} урона, −3 HP тебе`;
        addLog(`🧨 Бомба: ${dealt} урона врагу, но 3 HP себе!`, 'log-me');
        floater('playerPanel', '−3', 'fl-dmg');
        playerHitAnim({ amount: 3, source: 'self' });
      } else if (top.id === 'hammer') {
        const dealt = dealToEnemy(effective, { pierce: true, canCrit: true, tile: top, col });
        totals.dmg += dealt;
        resultStr = `${dealt} урона (сквозь броню)`;
        addLog(`🔨 Молот: ${dealt} урона сквозь броню.`, 'log-me');
      } else if (top.id === 'xbow') {
        let dealt = 0;
        for (let k = 0; k < 2 && state.enemyHp > 0; k++) {
          dealt += dealToEnemy(effective, { canCrit: true, tile: top, col });
        }
        totals.dmg += dealt;
        resultStr = `${dealt} урона (2 выстрела)`;
        addLog(`🏹 Арбалет: два выстрела по ${effective} — итого ${dealt} урона`, 'log-me');
      } else if (top.id === 'fire') {
        const dealt = dealToEnemy(effective, { canCrit: true, critMax: 4, tile: top, col });
        totals.dmg += dealt;
        resultStr = `${dealt} урона`;
        addLog(`🔥 Огонь: ${dealt} урона${boost ? ` (${top.power}+${boost})` : ''}${penalty ? ' (проклятие −3)' : ''}`, 'log-me');
      } else if (top.id === 'sting') {
        const dealt = dealToEnemy(effective, { canCrit: true, tile: top, col });
        totals.dmg += dealt;
        const p = state.enemyPoison;
        p.dmg = Math.max(p.dmg, STING_POISON_DMG);
        p.turns = Math.min(MAX_STATUS_TURNS, p.turns + STING_POISON_TURNS);
        totals.poison = p.dmg;
        resultStr = `${dealt} урона + яд 2/ход`;
        addLog(`🐍 Жало: ${dealt} урона и яд 2/ход на 2 хода`, 'log-me');
      } else if (top.id === 'echo') {
        const dealt = dealToEnemy(effective, { canCrit: true, tile: top, col });
        totals.dmg += dealt;
        const adj = adjacentBattleBonus(state.grid, col, top);
        // «Летопись» (P2.1): «Эхо» реально сработало с двумя боевыми соседями по бокам
        if (adj >= ECHO_BONUS_BY_NEIGHBOR * 2) recordLore('echo');
        resultStr = `${dealt} урона${adj ? ` (+${adj} от соседей)` : ''}`;
        addLog(`🪃 Эхо: ${dealt} урона${adj ? ` — соседние боевые плитки добавили +${adj}` : ' (соседей-бойцов нет)'}`, 'log-me');
      } else if (top.id === 'berserk') {
        const dealt = dealToEnemy(effective, { canCrit: true, tile: top, col });
        const selfDmg = berserkSelfDamage(top);
        const previousPlayerHp = state.playerHp;
        state.playerHp = damageHp(state.playerHp, selfDmg);
        if (previousPlayerHp > 0 && !state.playerHp) lethalTile = top.name;
        run.damageTaken += previousPlayerHp - state.playerHp;
        totals.dmg += dealt;
        const doubled = basePower > top.power;
        resultStr = `${dealt} урона, −${selfDmg} HP тебе`;
        addLog(`💢 Берсерк: ${dealt} урона${doubled ? ' (ярость ×2 — HP не больше половины)' : ''}, но −${selfDmg} HP тебе!`, 'log-me');
        floater('playerPanel', `−${selfDmg}`, 'fl-dmg');
        playerHitAnim({ amount: selfDmg, source: 'self' });
      } else {
        const dealt = dealToEnemy(effective, { canCrit: true, tile: top, col });
        totals.dmg += dealt;
        resultStr = `${dealt} урона`;
        addLog(`${top.icon} ${top.name}: ${dealt} урона${boost ? ` (${top.power}+${boost})` : ''}${penalty ? ' (проклятие −3)' : ''}`, 'log-me');
      }
    } else if (top.type === 'vampire') {
      const dealt = dealToEnemy(effective, { canCrit: true, tile: top, col });
      const healed = healHp(state.playerHp, state.playerMaxHp, vampHeal(dealt));
      state.playerHp = healed.hp;
      const amount = healed.healed;
      totals.dmg += dealt;
      totals.heal += amount;
      resultStr = `${dealt} урона, +${amount} HP`;
      addLog(`🩸 Клык: ${dealt} урона и +${amount} HP`, 'log-me');
      if (amount > 0) { floater('playerPanel', `+${amount}`, 'fl-heal'); playerBuffAnim('heal'); }
    } else if (top.type === 'poison') {
      const p = state.enemyPoison;
      // «Чума» складывается с текущим ядом (не выше POISON_MAX_DMG), «Яд» — правило «максимум».
      if (top.id === 'plague') {
        p.dmg = Math.max(p.dmg, Math.min(POISON_MAX_DMG, p.dmg + effective));
      } else {
        p.dmg = Math.max(p.dmg, effective);
      }
      p.turns = Math.min(MAX_STATUS_TURNS, p.turns + POISON_TURNS);
      totals.poison = p.dmg;
      resultStr = `яд ${p.dmg}/ход на ${p.turns} ${turnsWord(p.turns)}`;
      addLog(`${top.icon} ${top.name}: враг отравлен — ${p.dmg} урона в ход, ещё ${p.turns} ${turnsWord(p.turns)}.`, 'log-me');
      floater('enemyPanel', '☠️', 'fl-poison');
      sfx('poison');
    } else if (top.type === 'trap') {
      state.enemyAtkCut = (state.enemyAtkCut || 0) + effective;
      resultStr = `атака врага −${effective}`;
      addLog(`🪤 Капкан: следующая атака врага слабее на ${effective} (итого −${state.enemyAtkCut})`, 'log-me');
      floater('enemyPanel', `−${effective} атака`, 'fl-ice');
      sfx('trap');
    } else if (top.type === 'thorns') {
      const spent = Math.min(effective, state.block);
      if (spent <= 0) {
        resultStr = 'блока нет';
        addLog('🦔 Шипы: блока нет — бить нечем.', 'log-me');
        floater('playerPanel', 'нет блока', 'fl-miss');
      } else {
        state.block -= spent;
        const dealt = dealToEnemy(spent, { tile: top, col });
        totals.dmg += dealt;
        resultStr = `${dealt} урона (блок −${spent})`;
        addLog(`🦔 Шипы: ${spent} блока превращены в ${dealt} урона врагу!`, 'log-me');
      }
    } else if (top.type === 'debuff') {
      const f = state.enemyFrost;
      f.amt = Math.min(FROST_MAX, Math.max(f.amt, effective));
      f.turns = Math.min(MAX_STATUS_TURNS, f.turns + FROST_TURNS);
      resultStr = `обморожение −${f.amt} к атаке на ${f.turns} ${turnsWord(f.turns)}`;
      addLog(`❄️ Лёд: враг обморожен — атака −${f.amt} на ${f.turns} ${turnsWord(f.turns)}.`, 'log-me');
      floater('enemyPanel', '❄️', 'fl-ice');
      sfx('ice');
    } else if (top.type === 'reflect') {
      if (Math.random() < MIRROR_WEB_CHANCE) {
        state.reflectNext = true;
        reflectBonus += effective;
        resultStr = effective > 0 ? `отражение +${effective}` : 'отражение готово';
        addLog(effective > 0
          ? `🪞 Зеркало: отразит атаку врага и добавит +${effective} урона от ↑+!`
          : '🪞 Зеркало: атака врага в этом ходу ударит в него же!', 'log-me');
        floater('enemyPanel', '🪞', 'fl-reflect');
        sfx('reflect');
      } else {
        resultStr = 'не сработало';
        addLog(`🪞 Зеркало: не сработало (шанс ${Math.round(MIRROR_WEB_CHANCE * 100)}%).`, 'log-me');
        floater('enemyPanel', 'промах', 'fl-miss');
        sfx('miss');
      }
    } else if (top.type === 'heal') {
      const result = healHp(state.playerHp, state.playerMaxHp, effective);
      state.playerHp = result.hp;
      const healed = result.healed;
      totals.heal += healed;
      resultStr = `+${healed} HP`;
      addLog(`${top.icon} ${top.name}: +${healed} HP${penalty ? ' (проклятие −3)' : ''}`, 'log-me');
      if (healed > 0) { floater('playerPanel', `+${healed}`, 'fl-heal'); playerBuffAnim('heal'); sfx('heal'); }
    } else if (top.type === 'block') {
      state.block = gainBlock(state.block, effective);
      totals.block += effective;
      resultStr = `+${effective} блока`;
      addLog(`${top.icon} ${top.name}: +${effective} блока${penalty ? ' (проклятие −3)' : ''}`, 'log-me');
      floater('playerPanel', `+${effective}🛡`, 'fl-block');
      playerBuffAnim('block');
      sfx('block');
    } else if (top.type === 'stun') {
      if (Math.random() < MIRROR_WEB_CHANCE) {
        state.enemyStun = true;
        resultStr = 'враг оглушён';
        addLog('🕸️ Сеть: враг запутался и пропустит атаку!', 'log-me');
        floater('enemyPanel', 'ОГЛУШЁН', 'fl-stun');
        sfx('web');
      } else {
        resultStr = 'не сработала';
        addLog(`🕸️ Сеть: не сработала (шанс ${Math.round(MIRROR_WEB_CHANCE * 100)}%).`, 'log-me');
        floater('enemyPanel', 'промах', 'fl-miss');
        sfx('miss');
      }
    } else if (top.type === 'gold') {
      meta.gold += effective;
      run.goldEarned += effective;
      saveMeta();
      resultStr = `+${effective} золота`;
      addLog(`💰 Сундук: +${effective} золота!`, 'log-me');
      floater('playerPanel', `+${effective}🪙`, 'fl-gold');
      playerBuffAnim('gold');
      sfx('coin');
    } else if (top.type === 'trade') {
      meta.gold += effective;
      run.goldEarned += effective;
      saveMeta();
      state.block = gainBlock(state.block, effective);
      totals.block += effective;
      resultStr = `+${effective} золота, +${effective} блока`;
      addLog(`⚖️ Весы: +${effective} золота и +${effective} блока (блок сохранён)`, 'log-me');
      floater('playerPanel', `+${effective}🪙 +🛡`, 'fl-gold');
      playerBuffAnim('block');
      sfx('coin');
    } else if (top.type === 'cleanse') {
      const result = healHp(state.playerHp, state.playerMaxHp, effective);
      state.playerHp = result.hp;
      const healed = result.healed;
      totals.heal += healed;
      const hadPoison = state.playerPoison.turns > 0;
      if (hadPoison) state.playerPoison = { dmg: 0, turns: 0 };
      resultStr = `+${healed} HP${hadPoison ? ', яд снят' : ''}`;
      addLog(`🌿 Травы: +${healed} HP${hadPoison ? ' и яд снят' : ''}`, 'log-me');
      if (healed > 0 || hadPoison) { floater('playerPanel', `+${healed}`, 'fl-heal'); playerBuffAnim('heal'); sfx('heal'); }
    }

    // Обновляем баннер: выражение = результат
    bannerShow(`<div class="calc-name">${top.icon} ${top.name}</div>
      <div class="calc-expr">${baseExpr} = <b class="${cls}">${resultStr}</b></div>
      <div class="calc-totals">${totalsRow(totals)}</div>`);

    updateUI();
    await sleep(550);

    if (el) { el.classList.remove('active-glow'); el.style.transform = ''; }
    clearBoardFocus();
    await sleep(120);
  }

  if (runeUsed && rune.xp < 8) {
    state.runeXP[rune.id] = rune.xp + 1;
    const next = runePlan(state);
    if (next.level > rune.level) {
      meta.gold += RUNE_LEVEL_GOLD;
      run.goldEarned += RUNE_LEVEL_GOLD;
      floater('playerPanel', next.name + ' • ур. ' + next.level + '  +' + RUNE_LEVEL_GOLD + ' 🪙', 'fl-gold');
      addLog('◆ ' + next.name + ' достигла уровня ' + next.level + '. Бонус +' + next.power + ', получено золота ' + RUNE_LEVEL_GOLD, 'win');
      sfx('smith');
    }
  }

  // «Прицел» действует до конца хода: после залпа бонус с плиток снимается
  for (const tile of state.grid) if (tile && tile.aimBonus) tile.aimBonus = 0;

  // Итог хода
  bannerShow(`<div class="calc-name">Итог хода ${state.turn}</div>
    <div class="calc-expr"><b style="color:#ff8a8a">${totals.dmg} урона</b>${totals.heal ? ` · <b style="color:#6bffb0">+${totals.heal} HP</b>` : ''}${totals.block ? ` · <b style="color:#7db8ff">${totals.block} блока</b>` : ''}${totals.poison ? ` · <b style="color:#c9ff4f">яд ${totals.poison}/ход</b>` : ''}</div>
    <div class="calc-totals">Враг: ${state.enemyHp}/${state.enemyMaxHp} HP</div>`);
  sfx('turnEnd'); // магический звон в конце хода
  await sleep(700);
  bannerHide();

  if (state.enemyHp <= 0) { victory(); return; }
  if (state.playerHp <= 0) { defeat(lethalTile ? `Последние HP отняла плитка «${lethalTile}».` : 'Здоровье закончилось во время залпа.'); return; }

  // Яд тикает в конце хода игрока
  if (state.enemyPoison.turns > 0) {
    const dealt = dealToEnemy(state.enemyPoison.dmg, { element: 'poison' });
    state.enemyPoison.turns--;
    addLog(`☠️ Яд разъедает врага: ${dealt} урона (осталось ${state.enemyPoison.turns} ${turnsWord(state.enemyPoison.turns)})`, 'log-me');
    floater('enemyPanel', '−' + dealt, 'fl-poison');
    bannerShow(`<div class="calc-name">☠️ Яд</div>
      <div class="calc-expr"><b style="color:#c9ff4f">−${dealt} HP врагу</b></div>
      <div class="calc-totals">осталось ${state.enemyPoison.turns} ${turnsWord(state.enemyPoison.turns)}</div>`);
    updateUI();
    await sleep(600);
    bannerHide();
    if (state.enemyHp <= 0) { victory(); return; }
  }

  await sleep(300);
  // Атака врага
  let incoming = state.enemyAtk;
  let rageNote = false;
  if (state.enemy.trait === 'rage' && state.turn % RAGE_TURN_PERIOD === 0) {
    incoming *= 2;
    rageNote = true;
    addLog('🐉 Огненное дыхание! Двойная атака!', 'log-enemy');
  }
  // «Охотник»: наказывает за долгую подготовку хода — много потраченных сдвигов
  const spentMoves = Math.max(0, (state.maxMoves || 0) - (state.movesLeft || 0));
  const hunterNote = state.enemy.trait === 'hunter' && spentMoves >= HUNTER_MOVE_THRESHOLD;
  if (hunterNote) {
    incoming += HUNTER_ATTACK_BONUS;
    addLog(`🏹 Охотник засекает вас: потрачено ${spentMoves} сдвигов — атака +${HUNTER_ATTACK_BONUS}!`, 'log-enemy');
  }
  const frostCut = calcFrostCut(incoming, state.enemyFrost);
  incoming -= frostCut;
  // «Капкан»: ослабляет эту атаку (не ниже 1) и расходуется
  const trapCut = Math.min(state.enemyAtkCut || 0, Math.max(0, incoming - 1));
  if (trapCut > 0) {
    incoming -= trapCut;
    addLog(`🪤 Капкан ослабляет удар врага на ${trapCut}`, 'log-me');
  }
  state.enemyAtkCut = 0;

  // Сеть: оглушённый враг пропускает атаку
  const enemyWasStunned = !!state.enemyStun;
  if (state.enemyStun) {
    state.enemyStun = false;
    enemyStunnedAnim(); // враг запутался: покачивание/сетевые искры вместо выпада
    bannerShow(`<div class="calc-name">🕸️ Враг в сети</div>
      <div class="calc-expr">Атака пропущена!</div>
      <div class="calc-totals">Враг: ${state.enemyHp}/${state.enemyMaxHp} HP</div>`);
    addLog(`🕸️ ${state.enemy.name} запутался в сети и пропустил атаку!`, 'log-me');
    floater('enemyPanel', 'ПРОПУСК', 'fl-stun');
    updateUI();
    await sleep(650);
    bannerHide();
  // Зеркало: враг бьёт сам себя, блок и игрок не трогаются
  } else if (state.reflectNext) {
    state.reflectNext = false;
    const reflectTotal = incoming + reflectBonus;
    const reflectBonusStr = reflectBonus > 0 ? ` + ↑+${reflectBonus}` : '';
    bannerShow(`<div class="calc-name">🪞 Отражение</div>
      <div class="calc-expr">атака врага ${incoming}${reflectBonusStr} возвращается ему = <b style="color:#d0d0ff">−… HP врагу</b></div>`);
    await sleep(240);
    enemyAttackAnim(); // враг делает выпад — и удар возвращается зеркалом
    await sleep(260);
    reflectAnim();     // щит героя вспыхивает, снаряд летит обратно врагу
    await sleep(120);
    const dealt = dealToEnemy(reflectTotal, { element: 'reflect' });
    addLog(`🪞 Зеркало отразило удар${reflectBonus > 0 ? ` (+${reflectBonus} от ↑+ под зеркалом)` : ''}: враг получает ${dealt} урона своим же ударом!`, 'log-me');
    bannerShow(`<div class="calc-name">🪞 Отражение</div>
      <div class="calc-expr">атака врага ${incoming}${reflectBonusStr} = <b style="color:#d0d0ff">−${dealt} HP врагу</b></div>`);
    updateUI();
    await sleep(650);
    bannerHide();
    if (state.enemyHp <= 0) { victory(); return; }
  } else {
    // «Защитный талисман»: первая атака врага в бою гасит часть урона и расходуется
    const talismanCut = talismanCutFor(state, meta, incoming);
    if (talismanCut > 0) {
      incoming -= talismanCut;
      state.talismanUsed = true;
      addLog(`🪬 Защитный талисман поглощает ${talismanCut} урона!`, 'log-me');
      floater('playerPanel', `🪬−${talismanCut}`, 'fl-block');
      sfx('block');
    }
    const attack = applyBlock(incoming, state.block);
    const blocked = attack.blocked;
    const damage = attack.damage;
    state.block = attack.block; // непробитый блок сохраняется!
    // «Летопись» (P2.1): полный блок ПОЛОЖИТЕЛЬНОГО удара врага только блоком — без оглушения,
    // отражения, обморожения, капкана и талисмана (здесь мы уже в ветке обычной атаки).
    if (state.enemyAtk > 0 && incoming > 0 && damage === 0 && blocked === incoming &&
        talismanCut === 0 && frostCut === 0 && trapCut === 0) {
      recordLore('block');
    }

    bannerShow(`<div class="calc-name">${state.enemy.icon} Атака врага</div>
      <div class="calc-expr">${state.enemyAtk}${rageNote ? ' ×2 🐉' : ''}${hunterNote ? ` + 🏹${HUNTER_ATTACK_BONUS}` : ''}${frostCut ? ` − ❄️${frostCut}` : ''}${trapCut ? ` − 🪤${trapCut}` : ''}${talismanCut ? ` − 🪬${talismanCut}` : ''}${blocked ? ` − блок ${blocked}` : ''} = <b style="color:#ff8a8a">−${damage} HP</b>${state.block > 0 ? ` <span style="font-size:12px;color:#7db8ff">(🛡 осталось ${state.block})</span>` : ''}</div>`);
    await sleep(240);
    enemyAttackAnim(); // враг явно выпадает в сторону героя перед ударом
    await sleep(280);

    if (frostCut > 0) addLog(`❄️ Обморожение ослабляет удар врага на ${frostCut}`, 'log-me');
    if (blocked > 0) addLog(`🛡️ Блок поглощает ${blocked} урона (осталось ${state.block})`, 'log-me');
    if (damage > 0) {
      const previousPlayerHp = state.playerHp;
      state.playerHp = damageHp(state.playerHp, damage);
      run.damageTaken += previousPlayerHp - state.playerHp;
      addLog(`${state.enemy.icon} ${state.enemy.name} наносит ${damage} урона!`, 'log-enemy');
      shakeBoard();
      playerHitAnim({ amount: damage, blocked: blocked > 0 ? blocked : 0 }); // отскок/вспышка героя
      floater('playerPanel', '−' + damage, 'fl-dmg');
      sfx('enemy');
    } else if (state.enemyAtk > 0) {
      if (blocked > 0) {
        addLog('🛡️ Атака полностью поглощена блоком!', 'log-me');
        playerBlockAnim({ amount: blocked }); // синяя защитная вспышка вместо потери HP
        sfx('block');
      } else {
        addLog(`${state.enemy.icon} Атака ослаблена до нуля (обморожение/капкан)!`, 'log-me');
        enemyMissAnim(); // отдельный эффект промаха: бледный свист, не блок и не урон
        floater('playerPanel', 'мимо', 'fl-miss');
        sfx('miss');
      }
    }
    if (state.enemy.trait === 'drain' && damage > 0 && state.playerHp > 0) {
      const drain = healHp(state.enemyHp, state.enemyMaxHp, ENEMY_DRAIN_HEAL);
      const healed = drain.healed;
      if (healed > 0) {
        state.enemyHp = drain.hp;
        addLog(`🦇 Вампир высасывает жизнь: +${healed} HP`, 'log-enemy');
        floater('enemyPanel', '+' + healed, 'fl-heal');
      }
    }
    if (state.enemy.trait === 'venom' && damage > 0 && state.playerHp > 0) {
      state.playerPoison = { dmg: ENEMY_VENOM_DMG, turns: ENEMY_VENOM_TURNS };
      addLog('🕷️ Яд паука: вы отравлены (−2 HP/ход, 2 хода)', 'log-enemy');
      floater('playerPanel', '☠️', 'fl-poison');
    }
    // «Мимик-грабитель»: крадёт часть золота при удачном ударе (не больше, чем у игрока)
    if (state.enemy.trait === 'robber' && damage > 0 && state.playerHp > 0) {
      const stolen = Math.min(meta.gold, ROBBER_STEAL);
      if (stolen > 0) {
        meta.gold -= stolen;
        addLog(`💰 ${state.enemy.name} крадёт ${stolen} золота!`, 'log-enemy');
        floater('playerPanel', `−${stolen}🪙`, 'fl-dmg');
      }
    }
  }
  if (state.enemy.trait === 'regen' && state.enemyHp > 0) {
    const regen = healHp(state.enemyHp, state.enemyMaxHp, ENEMY_REGEN_HEAL);
    const healed = regen.healed;
    if (healed > 0) {
      state.enemyHp = regen.hp;
      addLog(`🧟 Зомби регенерирует: +${healed} HP`, 'log-enemy');
      floater('enemyPanel', '+' + healed, 'fl-heal');
    }
  }
  // «Страж»: в конце хода наращивает временный щит (до предела). Оглушение останавливает рост —
  // это контр-игра: «Сеть» и урон наперегонки решают, пробьёте вы щит или он накопится.
  if (state.enemy.trait === 'warden' && state.enemyHp > 0 && !enemyWasStunned) {
    const before = state.enemyShield || 0;
    const next = Math.min(WARDEN_SHIELD_CAP, before + WARDEN_SHIELD_GAIN);
    if (next > before) {
      state.enemyShield = next;
      addLog(`🛡 Страж наращивает щит: ${before} → ${next}`, 'log-enemy');
      floater('enemyPanel', `🛡+${next - before}`, 'fl-block');
    }
  }
  if (state.enemy.trait === 'hex' && state.turn % HEX_TURN_PERIOD === 0) {
    state.nextMovePenalty = HEX_MOVE_PENALTY;
    addLog('🧙 Сглаз! Некромант крадёт 2 сдвига на следующий ход', 'log-enemy');
    floater('playerPanel', '−2 сдвига', 'fl-debuff');
    // Временное проклятие — особая механика врага: не больше одного проклятия одновременно,
    // не верхний ряд и не лечащие плитки; через CURSE_TURNS полных ходов плитка вернётся.
    if (!state.tempCurse) {
      const curse = injectTemporaryCurse(state.grid, Math.random, { rows: [1, 2, 3] });
      if (curse) {
        state.tempCurse = { curseTile: curse.curseTile, originalTile: curse.originalTile, turnsLeft: CURSE_TURNS };
        curseAppliedThisTurn = true;
        addLog(`💀 Некромант насылает проклятие: «${curse.originalTile.name}» становится проклятием на ${CURSE_TURNS} хода!`, 'log-enemy');
      }
    }
  }
  // Обморожение тает
  if (state.enemyFrost.turns > 0) {
    state.enemyFrost.turns--;
    if (state.enemyFrost.turns === 0) {
      state.enemyFrost.amt = 0;
      addLog('❄️ Обморожение растаяло');
    }
  }
  // Яд на игроке тикает после атаки врага
  const poisonTick = state.playerPoison.turns > 0 && state.playerHp > 0;
  if (poisonTick) {
    const pd = state.playerPoison.dmg;
    const previousPlayerHp = state.playerHp;
    state.playerHp = damageHp(state.playerHp, pd);
    run.damageTaken += previousPlayerHp - state.playerHp;
    state.playerPoison.turns--;
    addLog(`☠️ Яд: −${pd} HP (осталось ${state.playerPoison.turns} ${turnsWord(state.playerPoison.turns)})`, 'log-enemy');
    floater('playerPanel', '−' + pd, 'fl-poison');
    sfx('poison');
  }
  updateUI();
  await sleep(250);
  bannerHide();

  if (state.playerHp <= 0) { defeat(poisonTick ? 'Последние HP отнял яд.' : 'Смертельный удар нанёс враг.'); return; }

  // Новый ход: враг крепчает, плиты перемешиваются
  state.turn++;
  state.movesLeft = Math.max(0, state.maxMoves - (state.nextMovePenalty || 0));
  state.nextMovePenalty = 0;
  state.enemyAtkCut = 0; // капкан действует только на одну атаку
  state.enemyAtk = state.enemy.atk + Math.floor((state.turn - 1) / ENEMY_TURN_ATK_PERIOD) + (Math.random() < ENEMY_TURN_ATK_CHANCE ? 1 : 0);
  addLog(`👹 Атака врага теперь ${state.enemyAtk}`, 'log-enemy');

  // Перемешивание — собранная комбинация не «залипает»
  const kept = nextTurnShuffle(state);
  addLog(kept < 0 ? '🔀 Плитки перемешаны!' : '◆ Закреплено в столбце ' + (kept + 1) + ' — ' + state.grid[kept].name);

  // Временное проклятие некроманта: действует CURSE_TURNS полных ходов, затем исходная плитка
  // возвращается на место проклятия (поиск по ссылке — перемешивание и обмен не мешают).
  if (state.tempCurse && !curseAppliedThisTurn) {
    state.tempCurse.turnsLeft--;
    if (state.tempCurse.turnsLeft <= 0) {
      const restored = restoreTemporaryCurse(state.grid, state.tempCurse.curseTile, state.tempCurse.originalTile);
      if (restored >= 0) addLog(`💀 Проклятие рассеялось — «${state.tempCurse.originalTile.name}» возвращается в колоду!`);
      state.tempCurse = null;
    }
  }

  // Замена плиток после хода отключена: состав колоды сохраняется (кроме особых механик врагов).
  // Контролируемая замена (та же категория, лимит копий) на будущее — drawReplacementTile в board.js.

  // «Обмен» и перезарядка навыков: лимит обменов в ходу восстанавливается,
  // перезарядка уменьшается в начале каждого нового хода
  state.swapsLeft = swapBudget(meta);
  tickSkillCooldowns();
  if (state.skillTarget) { state.skillTarget = null; state.swapMode = false; view.swapSel = null; }

  state.busy = false;
  render();
  saveRunNow(); // новый ход готов — снимок партии (не посреди расчёта залпа)
}

function victory() {
  state.busy = false;
  state.gameOver = true;
  clearForecastDelta(); // фаза меняется — дельты сводки убираем
  state.tempCurse = null; // бой окончен — временное проклятие сбрасывается
  clearSkillTargeting();   // бой окончен — режим выбора цели сбрасывается
  bannerHide();
  clearBoardFocus();
  // Награда растёт вместе с врагом + бонусы за победы, клевер и остаток HP
  const hpBonus = hpRewardBonus(state.playerHp);
  const winBonus = ENEMY_SCALING.rewardPerWin * run.wins;
  let reward = enemyRewardWithProgress(state.enemy.reward, run.wins) + meta.luck + hpBonus;
  const parts = [`враг ${state.enemy.reward}`, `победы +${winBonus}`];
  if (meta.luck) parts.push(`клевер +${meta.luck}`);
  if (hpBonus) parts.push(`HP +${hpBonus}`);
  // «Мимик-грабитель»: за победу платит больше (компенсация за украденное в бою)
  if (state.enemy.trait === 'robber') { reward += ROBBER_LOOT_BONUS; parts.push(`грабёжник +${ROBBER_LOOT_BONUS}`); }
  if (meta.rareBought.greed) { reward += GREED_REWARD_BONUS; parts.push(`корона +${GREED_REWARD_BONUS}`); }
  if (meta.rareBought.charm) { reward = Math.max(0, reward - CHARM_REWARD_PENALTY); parts.push(`оберег −${CHARM_REWARD_PENALTY}`); }
  // «Трофейная печать»: платит за элиту и босса, но обычные бои дешевле
  const node = nodeAt(run.map, run.map.currentId);
  if (meta.rareBought.seal) {
    if (node && node.type === 'elite') { reward += SEAL_ELITE_BONUS; parts.push(`печать +${SEAL_ELITE_BONUS}`); }
    else if (node && node.type === 'boss') { reward += SEAL_BOSS_BONUS; parts.push(`печать +${SEAL_BOSS_BONUS}`); }
    else { reward = Math.max(0, reward - SEAL_BATTLE_PENALTY); parts.push(`печать −${SEAL_BATTLE_PENALTY}`); }
  }
  // «Перо Феникса»: спасённый бой оплачивается частью добычи
  if (meta.rareBought.phoenix && state.phoenixUsed) {
    reward = Math.max(0, reward - PHOENIX_REWARD_PENALTY);
    parts.push(`феникс −${PHOENIX_REWARD_PENALTY}`);
  }
  meta.wins++;
  if (meta.wins > (meta.best || 0)) meta.best = meta.wins; // рекорд = лучший забег: врагов убито за одну кампанию (3 жизни)
  meta.gold += reward;
  run.wins++;
  run.goldEarned += reward;
  saveMeta();
  addLog(`🎉 Победа! ${state.enemy.name} повержен! Награда: +${reward} 🪙 (${parts.join(' + ')})`, 'win');
  enemyDeathAnim(); // GSAP: взрыв врага — кольцо, вспышка, зум-панч
  victoryBurst();   // GSAP: золотой фейерверк из точки гибели
  floater('playerPanel', `+${reward}🪙`, 'fl-gold');
  sfx('win');

  const discovery = !bestiary.defeated.includes(state.enemy.id) && ENEMIES.some(e => e.id === state.enemy.id);
  if (discovery) {
    bestiary.defeated.push(state.enemy.id);
    platform.saveBestiary(bestiary);
    addLog('Бестиарий пополнен • ' + state.enemy.name, 'win');
  }

  const actAtVictory = run.map.act; // глубина драфта — по акту, в котором добыт трофей
  // Босс повержен: акт пройден — полное лечение и новая карта глубже
  if (node && node.type === 'boss') {
    const healed = state.playerMaxHp - state.playerHp;
    state.playerHp = state.playerMaxHp;
    run.map = generateMap({ act: run.map.act + 1 });
    addLog(`👑 Акт пройден! Силы восстановлены, и вас ждёт Акт ${run.map.act}.`, 'win');
    if (healed > 0) floater('playerPanel', `+${healed} ❤️`, 'fl-heal');
    sfx('heal');
  }

  // Трофей победителя: выбор новой плитки взамен одной из колоды.
  // Редкость драфта зависит от источника (бой/элита/босс) и глубины забега (акт, победы).
  const source = node ? node.type : 'battle';
  const premium = source === 'elite' || source === 'boss';
  state.phase = 'draft';
  state.draft = {
    reward, discovery,
    offers: rollDraftOffers(run.deck, { source, premium, act: actAtVictory, wins: run.wins }),
    picked: null,
    premium,
    source,
    act: actAtVictory,
    rerolled: false, // трофей можно обновить один раз за драфт (Разведывательная карта)
  };
  addLog(premium ? 'Редкий трофей. Выбери плитку для колоды.' : '🎁 Трофей победителя: выбери плитку для колоды.');
  renderDraft();
  render();
  saveRunNow(); // победа обработана ровно один раз: награда и трофей уже в снимке
}

function defeat(reason) {
  // Перо Феникса (редкий предмет): один раз за бой смерть отступает
  if (meta.rareBought.phoenix && !state.phoenixUsed && state.playerHp <= 0) {
    state.phoenixUsed = true;
    state.playerHp = 1;
    state.busy = false;
    clearSkillTargeting();
    bannerHide();
    clearBoardFocus();
    addLog('🪶 Перо Феникса вспыхивает — вы возвращаетесь в бой с 1 HP!', 'log-me');
    floater('playerPanel', '+1 HP', 'fl-heal');
    playerBuffAnim('heal');
    sfx('heal');
    updateUI();
    render();
    saveRunNow();
    return;
  }
  // Поражение обрабатывается ровно один раз за смерть: повторный вызов (двойной обработчик,
  // повторная анимация) не должен списать вторую жизнь и перерисовать итог.
  if (run.lifeSpent || state.phase === 'gameover') {
    state.busy = false;
    state.gameOver = true;
    return;
  }
  state.busy = false;
  state.gameOver = true;
  state.phase = 'gameover';
  clearForecastDelta(); // фаза меняется — дельты сводки убираем
  state.tempCurse = null; // поражение — временное проклятие сбрасывается
  clearSkillTargeting();  // поражение — режим выбора цели сбрасывается
  run.defeatReason = reason;
  // Жизнь кампании тратится ровно одна; забег (run) НЕ сбрасываем — смерть не обнуляет прогресс
  run.lifeSpent = true;
  const livesLeft = spendLife(campaign);
  // Смерть снимает 30% золота, но предметы, заточки, колода и карта остаются:
  // после «Продолжить» бой начнётся заново с тем же врагом, от которого герой погиб.
  const goldBefore = meta.gold;
  meta.gold = Math.floor(meta.gold * (1 - DEATH_GOLD_PENALTY));
  saveMeta();
  bannerHide();
  clearBoardFocus();
  addLog(`💀 ПОРАЖЕНИЕ... ${reason}`, 'lose');
  if (meta.gold < goldBefore) addLog(`💰 Со счёта снято 30% золота: −${goldBefore - meta.gold} 🪙 (осталось ${meta.gold}).`);
  addLog(livesLeft > 0
    ? `💔 Жизнь потеряна. Осталось: ${livesLeft} из ${campaign.maxLives}. Бой с ${state.enemy.name} начнётся заново.`
    : 'Кампания окончена.');
  sfx('lose');
  heroDeathAnim(); // GSAP: виньетка смерти, падение героя, отъезд камеры
  render();
  saveRunNow(); // смерть уже учтена: повторная загрузка не спишет жизнь и золото второй раз
  renderResult(livesLeft > 0 ? 'run' : 'campaign');
}

/* ===== Кампания: жизни, продолжение боя с тем же врагом, новая кампания ===== */

// Кнопка на экране итогов: есть жизни → «Повторить бой» с тем же врагом
// (забег сохраняется: предметы, колода, карта, золото уже без 30%);
// жизни кончились → «Новая кампания» (жизни снова 3, всё с нуля). Победа/босс/Escape жизни не трогают.
// Работает только на экране итогов: случайно сбросить бой этой кнопкой нельзя.
function resultAction() {
  if (!state || state.phase !== 'gameover') return;
  if (isCampaignOver(campaign)) { startNewCampaign(); return; }
  restartBattle();
}

// Новая кампания: жизни снова 3, забег и счётчик врагов кампании — с нуля. Рекорд (лучший забег) и звук остаются.
// Старый снимок партии инвалидируется: продолжать прошлую партию после новой кампании нельзя.
function startNewCampaign() {
  resetCampaign(campaign);
  saveMeta();
  campaignMenuArmed = false;
  pendingSnapshot = null;
  clearRunSnapshot();
  hideContinueMenu();
  init();
}

// Меню кампании (кнопка с жизнями в HUD). Сброс требует подтверждения, чтобы не сбросить забег случайно.
let campaignMenuArmed = false;

function openCampaignMenu() {
  if (!state || state.busy) return;
  campaignMenuArmed = false;
  renderCampaignMenu(campaignMenuArmed);
}

function closeCampaignMenu() {
  campaignMenuArmed = false;
  hideCampaignMenu();
}

function campaignRestartClick() {
  if (!campaignMenuArmed) { campaignMenuArmed = true; renderCampaignMenu(true); return; }
  startNewCampaign();
}

// Витрина лавки: неповторяющиеся предложения из каталога (улучшения/расходники/реликвии/навыки).
// Правила отбора и гарантия дешёвого товара — в src/game/shop.js (там же их проверяют тесты).
function rollShopOffers() {
  return shopRollOffers({ meta, random: Math.random });
}

function openShop() {
  migrateLegacySkills(meta); // совместимость: старая «Перчатка вора» → навык «Обмен» до прилавка
  hideResult();
  hideOverlays(); // карта/драфт/пикер/костёр уступают место лавке
  state.shopOpen = true;
  state.phase = 'shop';
  clearForecastDelta(); // смена фазы — дельты сводки убираем
  // Отсутствующее поле встречается в старом состоянии забега: считаем его первой лавкой.
  const shopsVisited = Number.isInteger(run.shopsVisited) ? Math.max(0, run.shopsVisited) : 0;
  const guaranteedSkill = shopsVisited === 0 && !meta.skills.swap ? 'swap' : null;
  state.shopOffers = shopRollOffers({ meta, random: Math.random, guaranteedSkill });
  run.shopsVisited = shopsVisited + 1;
  document.getElementById('shopOverlay').classList.remove('hidden');
  renderShop();
  saveRunNow(); // прилавок выдан один раз: после F5 товары и цены те же, повторной генерации нет
}

/* ===== Карта и узлы ===== */

function openMap() {
  state.phase = 'map';
  state.draft = null;
  state.pick = null;
  state.shopOpen = false;
  clearForecastDelta(); // смена фазы — дельты сводки убираем
  renderMap();
  render();
  saveRunNow(); // карта — устойчивая фаза
}

// Вход в узел карты (клик по доступному узлу)
function enterNode(id) {
  if (state.phase !== 'map') return;
  const node = nodeAt(run.map, id);
  if (!node) return;
  if (!availableNodes(run.map).some(n => n.id === id)) return;
  enterMapNode(run.map, id);
  addLog(`🚩 ${mapNodeTitle(node)} — путь выбран.`);
  switch (node.type) {
    case 'battle':
    case 'elite':
    case 'boss':
      startBattle(node);
      break;
    case 'shop':
      openShop();
      addLog('🏪 Лавка! Покупай улучшения, точи плитки — и снова в путь.');
      break;
    case 'campfire':
      state.phase = 'campfire';
      renderCampfire();
      addLog('🔥 Костёр — отдохни, тренируй или преобрази одну плитку.');
      saveRunNow();
      break;
    case 'treasure':
      treasureNode(node);
      break;
  }
}

function mapNodeTitle(node) {
  const titles = { battle: '⚔️ Бой', elite: '💀 Элитный бой', shop: '🏪 Лавка', campfire: '🔥 Костёр', treasure: '💎 Сокровищница', boss: '👑 Босс' };
  return titles[node.type] || 'Узел';
}

// Сокровищница: золото + редкий трофей (без боя)
function treasureNode(node) {
  const gold = treasureGold(run.map.act, run.wins);
  meta.gold += gold;
  run.goldEarned += gold;
  saveMeta();
  addLog(`💎 Сокровищница: +${gold} 🪙 и редкий трофей на выбор!`, 'win');
  floater('playerPanel', `+${gold}🪙`, 'fl-gold');
  sfx('coin');
  state.phase = 'draft';
  state.draft = {
    offers: rollDraftOffers(run.deck, { source: 'treasure', premium: true, act: run.map.act, wins: run.wins }),
    picked: null, premium: true, source: 'treasure',
    act: run.map.act,
    rerolled: false, // трофей можно обновить один раз за драфт (Разведывательная карта)
  };
  renderDraft();
  render();
  saveRunNow(); // сокровищница: золото и трофей выданы один раз
}

// Костёр: отдых или тренировка плитки
function campfireChoice(choice) {
  if (state.phase !== 'campfire') return;
  if (choice === 'rest') {
    const heal = campfireHeal(state.playerMaxHp);
    const before = state.playerHp;
    state.playerHp = Math.min(state.playerMaxHp, state.playerHp + heal);
    const healed = state.playerHp - before;
    addLog(`🔥 Отдых у костра: +${healed} HP (из ${heal} возможных).`, 'log-me');
    if (healed > 0) { floater('playerPanel', `+${healed} ❤️`, 'fl-heal'); sfx('heal'); }
    openMap();
  } else if (choice === 'evolve') {
    if (!run.deck.some((_, i) => evolutionFor(run.deck, i))) return;
    state.pick = { purpose: 'evolve', back: 'campfire' };
    state.phase = 'pick';
    renderPick();
    saveRunNow();
  } else if (choice === 'train') {
    state.pick = { purpose: 'train', back: 'campfire' };
    state.phase = 'pick';
    addLog('🔥 Тренировка: выбери плитку — +1 к её силе до конца забега.');
    renderPick();
    saveRunNow(); // фаза выбора плитки у костра — в снимке
  } else if (choice === 'skip') {
    addLog('🔥 Вы идёте дальше, не задерживаясь у костра.');
    openMap();
  }
}

/* ===== Трофеи и замена плиток колоды ===== */

function pickDraftOffer(idx) {
  if (state.phase !== 'draft' || !state.draft) return;
  const offer = state.draft.offers[idx];
  if (!offer) return;
  state.draft.picked = offer;
  state.pick = { purpose: 'replace', newId: offer, back: 'draft' };
  state.phase = 'pick';
  addLog(`🎯 «${tileName(offer)}» выбран — теперь реши, какую плитку она заменит (или отменись).`);
  renderPick();
  saveRunNow(); // выбор трофея зафиксирован: после F5 предложения и цель pick те же
}

function skipDraft() {
  if (state.phase !== 'draft' || !state.draft) return;
  addLog('Награда пропущена.');
  state.draft = null;
  openMap();
}

function cancelPick() {
  if (state.phase !== 'pick' || !state.pick) return;
  const back = state.pick.back;
  state.pick = null;
  if (state.draft && back === 'draft') {
    state.phase = 'draft';
    state.draft.picked = null;
    renderDraft();
  } else if (back === 'campfire') {
    state.phase = 'campfire';
    renderCampfire();
  } else if (back === 'shop') {
    state.phase = 'shop';
    renderShop();
  } else {
    openMap();
    return;
  }
  saveRunNow(); // отмена выбора — тоже переход фазы
}

// Выбор плитки колоды (жертва трофея / тренировка / кузнец).
// ref — ИНДЕКС копии в колоде (новый путь от UI: точим конкретную копию) либо id
// (совместимый путь: первая копия с этим id).
function deckTilePick(ref) {
  if (state.phase !== 'pick' || !state.pick) return;
  const idx = typeof ref === 'number' && Number.isInteger(ref) && ref >= 0 && ref < (run.deck || []).length
    ? ref : (run.deck || []).indexOf(ref);
  if (idx < 0) return;
  const tileId = run.deck[idx];
  const purpose = state.pick.purpose;
  const newId = state.pick.newId;
  if (purpose === 'evolve') {
    const to = evolutionFor(run.deck, idx);
    if (!to) return;
    run.deck = replaceDeckTile(run.deck, tileId, to, idx);
    state.pick = null;
    sfx('smith');
    addLog('Преображение • ' + tileName(tileId) + ' → ' + tileName(to), 'win');
    openMap();
    return;
  }
  // Заточка/тренировка: плитки, которым +1 к силе ничего не даёт («Сеть»), не берём
  if ((purpose === 'train' || purpose === 'smith') && !isUpgradable(tileId)) return;
  state.pick = null;

  if (purpose === 'replace' && newId && state.draft) {
    run.deck = replaceDeckTile(run.deck, tileId, newId, idx);
    run.deckUps[idx] = 0; // новая плитка приходит без заточки
    run.draftsTaken++;
    addLog(`🎁 Колода: «${tileName(tileId)}» → «${tileName(newId)}». Трофеев влито: ${run.draftsTaken}.`, 'log-me');
    state.draft = null;
    sfx('swap');
    // сетка не пересобирается до следующего боя — состав поля боя актуален в новом бою
    openMap();
  } else if (purpose === 'train') {
    run.deckUps[idx] = (run.deckUps[idx] || 0) + 1;
    addLog(`🔥 Тренировка: «${tileName(tileId)}» +1 к силе до конца забега (эта копия).`, 'log-me');
    sfx('boost-done');
    openMap();
  } else if (purpose === 'smith') {
    const cost = smithCost();
    if (meta.gold < cost) { cancelPick(); return; }
    meta.gold -= cost;
    run.smithUsed++;
    run.deckUps[idx] = (run.deckUps[idx] || 0) + 1;
    addLog(`🔨 Кузнец заточил «${tileName(tileId)}»: +1 к силе этой копии до конца забега (−${cost} 🪙).`, 'log-me');
    saveMeta();
    state.phase = 'shop';
    // renderShop сам управляет видимостью оверлеев: окно выбора закрывается, лавка возвращается
    renderShop();
    updateUI();
    sfx('smith'); // отдельный звук наковальни
    floater('shopOverlay', '+1', 'fl-forge'); // «+1» всплывает над лавкой
    saveRunNow(); // кузнец оплачен один раз, заточка копии — в снимке
  }
}

function tileName(id) {
  const def = tileDef(id);
  return def ? def.name : id;
}

/* ===== Лавка: услуги ===== */

// Текущий акт забега — от него зависит наценка глубины (со 2-го акта +20% за акт)
function currentAct() {
  return (run.map && run.map.act) || 1;
}

// Кузнец: 12 + 4 за каждого следующего найма, плюс наценка глубины
function smithCost() {
  return smithPrice(run.smithUsed || 0, currentAct());
}

// Обновление прилавка: 4 + 3 за каждый следующий реролл, плюс наценка глубины
function rerollCost() {
  return rerollPrice(state.shopRerolls || 0, currentAct());
}

// Обновление прилавка: сначала тратится бесплатный реролл (Разведывательная карта),
// затем золото по растущей цене. Бесплатный реролл не поднимает цену следующего.
function shopReroll() {
  if (state.phase !== 'shop') return;
  const free = (meta.freeRerolls || 0) > 0;
  const cost = free ? 0 : rerollCost();
  if (meta.gold < cost) return;
  if (free) {
    meta.freeRerolls -= 1;
    addLog(`🗺 Прилавок обновлён по разведывательной карте (в запасе ${meta.freeRerolls}).`, 'log-me');
  } else {
    meta.gold -= cost;
    state.shopRerolls = (state.shopRerolls || 0) + 1;
    addLog(`🔄 Прилавок обновлён (−${cost} 🪙).`, 'log-me');
  }
  sfx(free ? 'swap' : 'coin');
  // перегенерация трёх неповторяющихся предложений
  state.shopOffers = rollShopOffers();
  renderShop();
  updateUI();
  saveRunNow(); // новый прилавок и потраченный реролл — в снимке
}

// Реролл трофея (Разведывательная карта): один раз за драфт, бесплатно, набор — не прежний.
function rerollDraft() {
  if (state.phase !== 'draft' || !state.draft) return;
  if (state.draft.rerolled) return;
  if ((meta.freeRerolls || 0) <= 0) {
    addLog('🗺 Для нового трофея нужна разведывательная карта — её продают в лавке.', 'log-me');
    return;
  }
  meta.freeRerolls -= 1;
  state.draft.offers = rollDraftOffers(run.deck, {
    source: state.draft.source,
    premium: state.draft.premium,
    act: state.draft.act || currentAct(),
    wins: run.wins,
    exclude: state.draft.offers,
  });
  state.draft.picked = null;
  state.draft.rerolled = true;
  addLog(`🗺 Разведывательная карта: трофей обновлён (в запасе ${meta.freeRerolls}).`, 'log-me');
  sfx('swap');
  renderDraft();
  updateUI();
  saveRunNow();
}

function smithStart() {
  if (state.phase !== 'shop') return;
  const cost = smithCost();
  if (meta.gold < cost) return;
  state.pick = { purpose: 'smith', back: 'shop' };
  state.phase = 'pick';
  addLog(`🔨 Кузнец (−${cost} 🪙 при выборе): укажи плитку для заточки.`);
  renderPick();
  saveRunNow(); // цель выбора кузнеца — в снимке
}

/* ===== Бой из узла ===== */

// Замена старого nextBattle(): новый бой назначается узлом карты.
function startBattle(node) {
  migrateLegacySkills(meta); // совместимость: старая «Перчатка вора» → навык «Обмен»
  // Тип узла, победы забега и глубина карты определяют силу врага.
  beginBattle(makeEnemy(run.wins, Math.random, node, { act: currentAct() }));
}

// Возрождение после смерти (кнопка «Продолжить» на экране итогов): бой заново
// с ТЕМ ЖЕ врагом, от которого герой погиб. Забег сохраняется целиком: колода, предметы,
// заточки, карта и золото (уже оштрафованное на 30% в момент смерти) остаются.
function restartBattle() {
  if (!state || !state.enemy) { init(); return; } // страховка: врага нет — честный новый забег
  run.lifeSpent = false; // смерть обработана; следующая гибель снова спишет жизнь
  state.playerHp = state.playerMaxHp; // смерть обнуляет HP: возрождение — с полным здоровьем
  addLog(`🔄 Бой с ${state.enemy.name} начинается заново: предметы, колода и карта при тебе.`, 'log-me');
  beginBattle(state.enemy);
}

// Общая подготовка боя — и из узла карты, и после смерти: сетка из колоды,
// счётчики, статусы и заряды навыков — с нуля.
function beginBattle(enemy) {
  state.pin = null;
  state.enemy = enemy;
  state.grid = makeGridFromDeck(run.deck, battleContext()); // сетка — из постоянной колоды
  state.enemyHp = enemy.hp;
  state.enemyMaxHp = enemy.hp;
  state.enemyAtk = enemy.atk;
  state.enemyShield = 0; // новый бой — щит стража с нуля
  state.enemyPoison = { dmg: 0, turns: 0 };
  state.enemyFrost = { amt: 0, turns: 0 };
  state.playerPoison = { dmg: 0, turns: 0 };
  state.block = levelBonus(meta.itemLv.armor || 0);
  state.turn = 1;
  state.maxMoves = baseMaxMoves();
  state.movesLeft = state.maxMoves;
  state.nextMovePenalty = 0;
  state.enemyAtkCut = 0; // новый бой — капканы прошлого боя не переносятся
  state.reflectNext = false;
  state.enemyStun = false;
  state.phoenixUsed = false;
  state.talismanUsed = false; // талисман снова готов погасить первый удар врага
  state.skillUses = initialSkillUses(); // активные навыки: заряды на бой
  state.skillCooldown = {};             // перезарядка навыков — с нуля
  state.skillTarget = null;             // режим выбора цели сброшен
  state.swapsLeft = swapBudget(meta);   // «Обмен»: обмены в ходу
  state.swapMode = false;
  state.busy = false;
  state.gameOver = false;
  state.shopOpen = false;
  state.lastMoved = null;
  state.tempCurse = null; // новый бой — временное проклятие сброшено
  state.phase = 'battle';
  state.draft = null;
  state.pick = null;
  state.tutorial = null; // новый бой — подсказка первого хода не переносится
  view.swapSel = null;
  view.pendingSlide = null;
  clearForecastDelta();
  resetAnimations();
  hideResult();
  hideOverlays();
  document.getElementById('shopOverlay').classList.add('hidden');
  addLog(enemyIntro());
  render();
  saveRunNow(); // новый бой — точка возврата (враг, сетка и счётчики в снимке)
}

// Заряды активных навыков на новый бой: у каждого купленного навыка — свой запас
// (уровень навыка его увеличивает). Старый профиль (флаг true / itemLv.gauntlet)
// мигрирует в уровни и навык «Обмен» до расчёта.
function initialSkillUses() {
  migrateLegacySkills(meta);
  return buildSkillUses(meta);
}

// Перезарядка навыков уменьшается в начале каждого нового хода (и сгорает в 0).
function tickSkillCooldowns() {
  if (!state || !state.skillCooldown) return;
  for (const id of Object.keys(state.skillCooldown)) {
    const left = (state.skillCooldown[id] || 0) - 1;
    if (left > 0) state.skillCooldown[id] = left;
    else delete state.skillCooldown[id];
  }
}

// Трата навыка: минус заряд за бой, затем перезарядка в ходах (если есть).
function spendSkill(skill, level) {
  state.skillUses[skill.id] = Math.max(0, (state.skillUses[skill.id] || 0) - 1);
  const cooldown = skillCooldownFor(skill, level);
  if (cooldown > 0) state.skillCooldown[skill.id] = cooldown;
}

function baseMaxMoves() {
  return BASE_MAX_MOVES + levelBonus(meta.itemLv.sandglass || 0) - (meta.rareBought.greed ? GREED_MOVES_PENALTY : 0);
}

function baseMaxHp() {
  return playerMaxBaseHp(meta.itemLv.heart || 0);
}

// Обёртки боевых расчётов над текущей сеткой.
function colBoostInfo(col) { return gridBoostInfo(state.grid, col); }
function colCurse(col) { return gridCurse(state.grid, col, meta); }

let tempo = platform.loadTempo();
const sleep = ms => new Promise(r => setTimeout(r, Math.round(ms / tempo)));

function selectRune(id) {
  if (!state || state.phase !== 'battle' || state.gameOver || state.busy || state.skillTarget ||
      anyOverlayOpen() || !RUNES.some(r => r.id === id)) return false;
  const before = forecastNow();
  state.rune = state.rune === id ? null : id;
  if (state.tutorial && !state.tutorial.resolved) finishTutorial('moved');
  state.tutorial = null;
  sfx('boost-charge');
  render();
  publishForecastDelta(before);
  saveRunNow();
  return true;
}

function togglePin(col) {
  if (!state || state.phase !== 'battle' || state.gameOver || state.busy || state.skillTarget ||
      anyOverlayOpen() || !Number.isInteger(col) || col < 0 || col > 3 || !state.grid[col]) return false;
  if (state.movesLeft < PIN_RESERVE) {
    floater('playerPanel', 'Нужно ' + PIN_RESERVE + ' сдвигов', 'fl-debuff');
    return false;
  }
  state.pin = state.pin === state.grid[col] ? null : state.grid[col];
  sfx('move');
  render();
  saveRunNow();
  return true;
}

// Сброс режима выбора цели навыка (без отрисовки): конец хода, победа, поражение.
function clearSkillTargeting() {
  if (!state) return;
  state.skillTarget = null;
  state.swapMode = false;
  view.swapSel = null;
}

// Отмена выбора цели (Escape, повторный клик по навыку).
function cancelSkillTarget() {
  if (!state || !state.skillTarget) return;
  clearSkillTargeting();
  render();
}

// Совместимость: старая кнопка/режим обмена теперь = навык «Обмен» (цель — две плитки).
function setSwapMode(on) {
  if (!state) return;
  if (on) {
    const skill = skillById('swap');
    const level = skill ? skillLevel(meta, 'swap') : 0;
    const status = skill ? skillStatus({ skill, meta, state }) : null;
    if (!skill || level <= 0 || !status || status.status !== 'ready') return;
    state.skillTarget = { id: 'swap', level };
    state.swapMode = true;
    view.swapSel = null;
  } else {
    clearSkillTargeting();
  }
  render();
}

// Контекст эффекта навыка: состояние, профиль, забег, уровень и утилиты (в т.ч. shuffle из board.js).
function skillContext(level) {
  return { state, meta, run, level, addLog, floater, shuffle };
}

function playSkillSound(id) {
  const cues = { mend: 'heal', ward: 'block', barrier: 'block', shuffle: 'swap', aim: 'boost-charge' };
  sfx(cues[id] || 'boost-done');
}

// Клик по плитке в режиме выбора цели: «Обмен» ждёт две плитки, «Прицел» — одну.
function skillTargetClick(index) {
  const target = state.skillTarget;
  const skill = target ? skillById(target.id) : null;
  if (!skill) { clearSkillTargeting(); render(); return; }
  const level = skillLevel(meta, skill.id);
  const status = skillStatus({ skill, meta, state });
  if (level <= 0 || !status || ['busy', 'gameover', 'not-battle', 'no-charges'].includes(status.reason)) {
    clearSkillTargeting();
    render();
    return;
  }
  const first = skill.target === 'pair' ? view.swapSel : null;
  // Повторный клик по уже выбранной плитке — снять выбор (без траты навыка)
  if (skill.target === 'pair' && first !== null && first === index) {
    view.swapSel = null;
    sfx('move');
    render();
    return;
  }
  if (!isValidSkillTarget(skill, state, index, first)) {
    // Недопустимая цель: рамка мигает, навык не тратится, режим остаётся
    const el = document.getElementById('board').children[index];
    if (el) {
      el.style.borderColor = '#ff6b6b';
      setTimeout(() => { el.style.borderColor = ''; }, 200);
    }
    return;
  }
  if (skill.target === 'pair') {
    if (view.swapSel === null) {
      view.swapSel = index;
      sfx('move');
      render();
      return;
    }
    const from = view.swapSel;
    const beforeGrid = state.grid.slice(); // до обмена — для детекта зарядки цепочки ↑+
    const forecastBefore = forecastNow();   // прогноз «до» — для дельт сводки (P0.2)
    const text = skill.apply({ ...skillContext(level), from, to: index });
    if (!text) { view.swapSel = null; render(); return; }
    if (state.pin && state.grid.indexOf(state.pin) >= 4) state.pin = null;
    view.pendingSlide = [{ from, to: index }, { from: index, to: from }]; // визуал: обе плитки скользят навстречу
    view.swapSel = null;
    state.swapsLeft = Math.max(0, (state.swapsLeft || 0) - 1); // лимит обменов в этом ходу
    spendSkill(skill, level);
    addLog(`${skill.name}: ${text} (в ходу ${state.swapsLeft}, за бой ${state.skillUses[skill.id]})`, 'log-me');
    sfx('swap');
    skillCastAnim(skill.id); // GSAP: аура навыка «Обмен» поверх скольжения плиток
    // Лимит хода или заряды кончились — выходим из режима выбора цели
    if (state.swapsLeft <= 0 || (state.skillUses[skill.id] || 0) <= 0) clearSkillTargeting();
    updateUI();
    render();
    publishForecastDelta(forecastBefore);
    const charges = boostChargeEvents(beforeGrid, state.grid);
    if (charges.length) boostChargeAnim(charges); // обмен собрал цепочку ↑+ — зарядка с «+N» наверху
    saveRunNow(); // обмен завершён — точка возврата
    return;
  }
  // Цель с одним выбором («Прицел»): применяем сразу и выходим из режима
  const forecastBefore = forecastNow();   // прогноз «до» — для дельт сводки (P0.2)
  const text = skill.apply({ ...skillContext(level), index });
  if (!text) { clearSkillTargeting(); render(); return; }
  clearSkillTargeting();
  spendSkill(skill, level);
  addLog(`${skill.name}: ${text} (осталось ${state.skillUses[skill.id]})`, 'log-me');
  playSkillSound(skill.id);
  updateUI();
  render();
  publishForecastDelta(forecastBefore);
  skillCastAnim(skill.id); // GSAP: аура навыка и золотые рамки верхнего ряда
  saveRunNow(); // навык применён — заряд и эффект уже в снимке
}

function onTileClick(i) {
  if (state.busy || state.gameOver) return;
  if (state.phase !== 'battle') return; // плитки работают только в бою (окна лавки/карты — модальные)

  // Режим выбора цели навыка (активный «Обмен» или «Прицел»)
  if (state.skillTarget) { skillTargetClick(i); return; }
  if (state.grid[i] === null) return;

  if (state.movesLeft <= 0) return;
  const emptyIdx = state.grid.indexOf(null);

  if (!isAdjacent(i, emptyIdx)) {
    const el = document.getElementById('board').children[i];
    if (el) {
      el.style.borderColor = '#ff6b6b';
      setTimeout(() => { el.style.borderColor = ''; }, 200);
    }
    return;
  }

  const beforeGrid = state.grid.slice(); // до сдвига — для детекта зарядки цепочки ↑+
  const forecastBefore = forecastNow();   // прогноз «до» — для дельт сводки (P0.2)
  const tut = state.tutorial;
  state.grid[emptyIdx] = state.grid[i];
  state.grid[i] = null;
  state.movesLeft--;
  if (state.movesLeft < PIN_RESERVE || (state.pin && state.grid.indexOf(state.pin) >= 4)) state.pin = null;
  state.lastMoved = emptyIdx;
  view.pendingSlide = { from: i, to: emptyIdx }; // визуал: упругое скольжение плитки
  sfx('move');
  handleTutorialMove(tut, i, emptyIdx);
  render();
  publishForecastDelta(forecastBefore);
  const charges = boostChargeEvents(beforeGrid, state.grid);
  if (charges.length) boostChargeAnim(charges); // под верхней плиткой встала ↑+ — зарядка с «+N» наверху
  setTimeout(() => {
    state.lastMoved = null;
    clearTileFlash(); // снимаем только вспышку, без полной перерисовки поля
  }, 250);
  saveRunNow(); // завершённый сдвиг — точка возврата
}

/* Реакция обучения на фактический сдвиг (P0.1):
   - верный сдвиг из подсказки → расчёт силы до крита и «Можно завершить ход»;
   - любой другой сдвиг → устаревший совет снимается, обучение закрывается;
   - повторный ход после верного сдвига → текст расчёта убирается. */
function handleTutorialMove(tut, from, to) {
  if (!tut) return;
  if (!tut.resolved) {
    if (isHintMove(tut.hint, from, to)) {
      tut.result = tutorialResultText(tut.hint);
      finishTutorial('done', `🎓 ${tut.result}`);
    } else {
      finishTutorial('moved', 'Обучение пропущено.');
    }
    return;
  }
  if (tut.result) tut.result = null; // любой следующий ход убирает прежний расчёт
}

// Запись рюкзака относится к тому же предмету: по id, либо по имени (старый формат сохранения без id)
function isSameInvItem(entry, offer) {
  if (!entry) return false;
  if (entry.id) return entry.id === offer.id;
  const name = String(entry.name || '');
  return name === offer.name || name.startsWith(offer.name + ' ');
}

// Покупка товара с прилавка: списывает золото, применяет эффект, пишет запись в рюкзак.
// Уровневые улучшения (costs) ставят meta.itemLv; реликвии — уникальные покупки на забег;
// навык занимает первый свободный слот панели (4 слота), повторная покупка — уровень.
// Если все слоты заняты новым навыком — покупка блокируется ДО списания золота.
function purchaseOffer(offer, idx, lv, cost) {
  if (state.phase !== 'shop' || !offer) return;
  if (meta.gold < cost) return;
  migrateLegacySkills(meta); // совместимость: старая «Перчатка вора» → навык «Обмен»
  const isSkill = goodGroup(offer) === 'skill';
  if (isSkill) {
    // Слоты/уровень: нельзя молча вытеснить купленный навык или превысить максимум
    const acquire = skillAcquireState(meta, skillById(offer.id));
    if (!acquire.ok) {
      addLog(`✨ ${offer.name}: ${skillBlockedBuyText(acquire)} — покупка не прошла, золото не списано.`, 'log-me');
      return;
    }
    // Цена в карточке должна соответствовать уровню покупки: устаревшее предложение не проводим
    if (lv !== acquire.level) return;
  }
  if (!goodAvailable(offer, meta)) return; // реликвия уже куплена или уровень на максимуме
  const leveled = isLeveledGood(offer);
  if (leveled && lv > goodMaxLv(offer)) return;
  meta.gold -= cost;
  const context = { state, meta, run, upgrades, rnd, saveMeta, addLog, floater };
  let effect;
  if (isSkill) {
    // Навык сам записывает уровень (новый — в первый свободный слот, иначе повышает уровень)
    effect = offer.apply(context, lv);
    if (!effect) { meta.gold += cost; return; } // не записался — золото возвращается
  } else if (leveled) {
    meta.itemLv[offer.id] = lv;
    effect = offer.apply(context, lv);
  } else {
    effect = offer.apply(context); // реликвия сама отмечает владение (rareBought)
  }
  // Рюкзак: одна запись на товар. Уровневое улучшение заменяет прошлый уровень,
  // расходник накапливает счётчик, реликвия и навык просто фиксируются.
  const entry = inventoryEntry(offer, lv, effect);
  const prev = meta.inventory.find(it => isSameInvItem(it, offer));
  if (prev && goodGroup(offer) === 'consumable') {
    prev.count = (prev.count || 1) + 1;
    prev.effect = effect;
    prev.duration = entry.duration;
  } else {
    meta.inventory = meta.inventory.filter(it => !isSameInvItem(it, offer));
    meta.inventory.push(entry);
  }
  if (meta.inventory.length > SHOP_MAX_INVENTORY) meta.inventory = meta.inventory.slice(-SHOP_MAX_INVENTORY);
  run.itemsBought++;
  saveMeta();
  state.shopOffers.splice(idx, 1);
  addLog(`🛒 Куплено: ${offer.name}${leveled && lv > 1 ? ' ур. ' + lv : ''} (−${cost} 🪙)`, 'log-me');
  sfx('coin');
  renderShop();
  renderInventory(true);
  updateUI();
  saveRunNow(); // покупка списана один раз: после F5 повторной платы нет
}

// Активный навык в бою: кнопка панели или клавиша 1–4.
// Заряд и перезарядка списываются только при фактическом применении эффекта;
// навыки с целью сначала включают режим выбора цели (Escape — отмена).
function useSkill(id) {
  if (!state || state.phase !== 'battle' || state.busy || state.gameOver) return;
  migrateLegacySkills(meta);
  const skill = skillById(id);
  if (!skill) return;
  const level = skillLevel(meta, skill.id);
  if (level <= 0) return;
  // Повторный клик по тому же навыку в режиме выбора цели — отмена
  if (state.skillTarget && state.skillTarget.id === skill.id) { cancelSkillTarget(); return; }
  if (state.skillTarget) clearSkillTargeting();
  const status = skillStatus({ skill, meta, state });
  if (!status || status.status !== 'ready') {
    addLog(`${skill.name}: ${skillBlockedText(status)}.`, 'log-me');
    return; // недоступный навык: ничего не тратим
  }
  if (skill.target) {
    if (!skillHasTargets(skill, state)) {
      addLog(`${skill.name}: нет подходящей цели на поле.`, 'log-me');
      return;
    }
    state.skillTarget = { id: skill.id, level };
    state.swapMode = skill.target === 'pair';
    view.swapSel = null;
    addLog(`${skill.name}: ${skill.target === 'pair' ? 'выбери две плитки' : 'выбери боевую плитку верхнего ряда'} · Escape — отмена.`, 'log-me');
    sfx('move');
    render();
    return;
  }
  const beforeGrid = state.grid.slice(); // до применения — для детекта зарядки цепочки ↑+
  const forecastBefore = forecastNow();   // прогноз «до» — для дельт сводки (P0.2)
  const text = skill.apply({ ...skillContext(level) });
  if (state.pin && state.grid.indexOf(state.pin) >= 4) state.pin = null;
  if (!text) {
    addLog(`${skill.name}: сейчас без эффекта — заряд не потрачен.`, 'log-me');
    return; // эффект не сработал — заряд не тратится
  }
  spendSkill(skill, level);
  addLog(`${skill.name}: ${text} (осталось ${state.skillUses[skill.id]})`, 'log-me');
  playSkillSound(skill.id);
  updateUI();
  render();
  publishForecastDelta(forecastBefore);
  skillCastAnim(skill.id); // GSAP: аура навыка, вспышка и частицы
  const charges = boostChargeEvents(beforeGrid, state.grid);
  if (charges.length) boostChargeAnim(charges); // «Перемешивание» собрало цепочки ↑+ — тоже зарядка
  saveRunNow(); // навык применён — точка возврата
}

async function shareResult() {
  const wins = meta.wins || 0;
  const best = meta.best || 0;
  const gold = meta.gold || 0;
  let line = `Fifteen Battle — Лучший забег: ${best} · Убито в этой кампании: ${wins} · Золото: ${gold}`;
  if (state && state.enemy) {
    line += state.gameOver
      ? ` · Последний враг: ${state.enemy.name}`
      : ` · Сейчас бой ${wins + 1}: ${state.enemy.name} (${state.enemyHp}/${state.enemyMaxHp} HP)`;
  }
  try {
    const result = await platform.share('Fifteen Battle', line);
    if (result === 'copied') {
      addLog('📣 Результат скопирован в буфер — вставляй в Reels и сторис!', 'log-me');
      sfx('coin');
    } else if (result === 'unavailable') {
      addLog('📣 ' + line);
    }
  } catch (e) {
    addLog('📣 ' + line);
  }
}

function toggleSound() {
  meta.sound = !meta.sound;
  saveMeta();
  renderSoundBtn();
  if (meta.sound) sfx('boost-done');
}

function bindUI() {
  document.getElementById('endTurn').onclick = endTurn;
  const tempoButton = document.getElementById('tempoBtn');
  if (tempoButton) {
    tempoButton.textContent = 'Темп ×' + tempo;
    tempoButton.onclick = () => {
      tempo = tempo === 4 ? 1 : tempo * 2;
      tempoButton.textContent = 'Темп ×' + tempo;
      platform.saveTempo(tempo);
      tempoButton.blur?.();
    };
  }
  // Окно «Продолжить» (P1.1): явное продолжение партии или явный сброс на новую игру
  const contBtn = document.getElementById('continueBtn');
  if (contBtn) contBtn.onclick = continueRun;
  const newRunBtn = document.getElementById('newRunBtn');
  if (newRunBtn) newRunBtn.onclick = newRunFromMenu;
  document.getElementById('toMapBtn').onclick = openMap; // выход из лавки на карту
  // Рестарта рядом с «Завершить ход» больше нет: новая жизнь/кампания — только с экрана итогов
  // или через меню кампании (с подтверждением), чтобы не сбросить бой случайным кликом.
  document.getElementById('resultRestart').onclick = resultAction;

  // Меню кампании: жизни, рекорд и «Новая кампания» с подтверждением
  document.getElementById('campaignBtn').onclick = openCampaignMenu;
  document.getElementById('campaignRestart').onclick = campaignRestartClick;
  document.getElementById('campaignClose').onclick = closeCampaignMenu;

  // Кнопка «Колода» в шапке: посмотреть состав своей колоды в любой момент
  document.getElementById('deckBtn').onclick = () => {
    if (!state || state.busy) return;
    const ov = document.getElementById('deckOverlay');
    if (ov.classList.contains('hidden')) renderDeckView('deck');
    else ov.classList.add('hidden');
  };
  // Вкладки окна колоды (P2.1): состав колоды и «Летопись»
  const deckTabDeckBtn = document.getElementById('deckTabDeck');
  if (deckTabDeckBtn) deckTabDeckBtn.onclick = () => renderDeckView('deck');
  const deckTabLoreBtn = document.getElementById('deckTabLore');
  if (deckTabLoreBtn) deckTabLoreBtn.onclick = () => renderDeckView('lore');

  // Статические кнопки оверлеев саги
  document.getElementById('draftSkip').onclick = skipDraft;
  document.getElementById('draftReroll').onclick = rerollDraft;
  document.getElementById('pickCancel').onclick = cancelPick;
  document.getElementById('campfireHeal').onclick = () => campfireChoice('rest');
  document.getElementById('campfireEvolve').onclick = () => campfireChoice('evolve');
  document.getElementById('deckTabBestiary').onclick = () => renderDeckView('bestiary');
  document.getElementById('campfireTrain').onclick = () => campfireChoice('train');
  document.getElementById('campfireSkip').onclick = () => campfireChoice('skip');
  document.getElementById('deckClose').onclick = () => {
    document.getElementById('deckOverlay').classList.add('hidden');
  };
  document.getElementById('shopRerollBtn').onclick = shopReroll;
  document.getElementById('shopSmithBtn').onclick = smithStart;

  // Кнопка «Лавка» в шапке: лавка открывается в узлах 🏺 на карте
  document.getElementById('shopBtn').onclick = () => {
    if (!state || state.busy) return;
    const ov = document.getElementById('shopOverlay');
    const btn = document.getElementById('shopBtn');
    if (state.phase !== 'shop') {
      addLog('🏪 Лавка встречается на карте — ищи узел 🏺 и срежь к нему путь.');
      btn.classList.remove('nudge'); void btn.offsetWidth; btn.classList.add('nudge');
      return;
    }
    ov.classList.toggle('hidden');
    btn.classList.toggle('nudge', !ov.classList.contains('hidden'));
  };

  // Кнопки навыков создаёт renderSkills (панель #skillBar): клик вызывает onSkillUse → useSkill.
  // Старая отдельная кнопка «Обмен» убрана — механика обмена теперь навык «Обмен» (слот панели).

  // Тап/клик по панели врага — показать/скрыть способности
  document.getElementById('enemyPanel').onclick = () => {
    document.getElementById('enemyTip').classList.toggle('hidden');
  };

  ['rowDmg', 'rowHeal', 'rowBlock', 'rowIncoming'].forEach(id => {
    const row = document.getElementById(id);
    row.addEventListener('mouseenter', showPreviewTip);
    row.addEventListener('mouseleave', hidePreviewTip);
    row.addEventListener('click', ev => {
      if (document.getElementById('previewTip').classList.contains('hidden')) showPreviewTip(ev);
      else hidePreviewTip();
    });
  });

  // Кнопка «Поделиться» — результат для Reels и сторис (Web Share API, иначе буфер обмена)
  document.getElementById('shareBtn').onclick = shareResult;

  // Клик мимо рюкзака прячет подсказку предмета (тап по слоту её открывает/закрывает)
  document.addEventListener('click', ev => {
    if (!ev.target || !ev.target.closest || !ev.target.closest('.inv-slot')) hideInvTip();
  });

  // Кнопка звука
  bindSound();
  document.getElementById('soundBtn').onclick = toggleSound;
  renderSoundBtn();

  document.addEventListener('keydown', e => {
    if (e.defaultPrevented) return;
    const target = e.target;
    // Escape: просмотр колоды → меню кампании → выбор цели навыка → окно выбора плитки
    if (e.key === 'Escape') {
      const deckOv = document.getElementById('deckOverlay');
      if (deckOv && !deckOv.classList.contains('hidden')) {
        deckOv.classList.add('hidden');
        e.preventDefault();
        return;
      }
      const campOv = document.getElementById('campaignOverlay');
      if (campOv && !campOv.classList.contains('hidden')) {
        closeCampaignMenu(); // Escape только закрывает меню кампании — жизни не тратятся
        e.preventDefault();
        return;
      }
      if (!state) return; // игра ещё не начата: показано окно «Продолжить» (P1.1)
      if (state.skillTarget) {
        cancelSkillTarget(); // отмена режима выбора цели навыка — заряд не тратится
        e.preventDefault();
        return;
      }
      if (state.phase === 'pick' && state.pick) {
        cancelPick();
        e.preventDefault();
        return;
      }
      return;
    }
    if (!state) return; // окно «Продолжить»: поле ещё не создано, клавиши хода не работают
    // В поле ввода и при открытом модальном окне клавиши навыков не перехватываем
    const tag = target && target.tagName ? String(target.tagName).toLowerCase() : '';
    const inField = tag === 'input' || tag === 'textarea' || tag === 'select' ||
      !!(target && (target.isContentEditable || (target.closest && target.closest('input, textarea, select, [contenteditable="true"]'))));
    if (!inField && !anyOverlayOpen()) {
      if (!state.skillTarget && !state.busy && !state.gameOver && state.phase === 'battle' &&
          !e.altKey && !e.ctrlKey && !e.metaKey && e.key.startsWith('Arrow')) {
        // Стрелка задаёт направление движения плитки в пустую клетку.
        const gap = state.grid.indexOf(null);
        const delta = {ArrowLeft:1, ArrowRight:-1, ArrowUp:4, ArrowDown:-4}[e.key];
        const i = gap + delta;
        e.preventDefault();
        if (i >= 0 && i < 16 && isAdjacent(i, gap)) onTileClick(i);
        return;
      }
      // Клавиши 1–4: применение навыка из соответствующего слота панели (только в бою)
      if (/^[1-4]$/.test(e.key) && state && state.phase === 'battle' && !state.busy && !state.gameOver) {
        const id = skillSlots(meta)[Number(e.key) - 1];
        if (id) {
          e.preventDefault();
          useSkill(id);
        }
        return;
      }
    }
    if (inField) return;
    if (target && target.closest && target.closest('button, [role="button"], a, input, textarea, select')) return;
    if (e.key === 'Enter' && !e.repeat && !anyOverlayOpen() && !state.busy && !state.gameOver) endTurn();
  });
}

// Открыто ли модальное окно (сага, лавка, колода, меню кампании, итоги):
// пока оно на экране, клавиши 1–4 не должны применяться к полю боя.
function anyOverlayOpen() {
  const ids = ['mapOverlay', 'draftOverlay', 'pickOverlay', 'campfireOverlay', 'deckOverlay',
    'campaignOverlay', 'shopOverlay', 'resultOverlay', 'continueOverlay'];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el && el.classList && !el.classList.contains('hidden')) return true;
  }
  return false;
}


export {
  upgrades, meta, campaign, lore, run as runStats, state as gameState, saveMeta, baseMaxMoves, baseMaxHp,
  selectRune, togglePin, bestiary, wearRobe, init, boot, continueRun, newRunFromMenu, saveRunNow,
  endTurn, victory, defeat, openShop, openMap, enterNode, startBattle, restartBattle, treasureNode, setSwapMode, onTileClick,
  pickDraftOffer, skipDraft, rerollDraft, deckTilePick, cancelPick, campfireChoice, shopReroll, smithStart,
  purchaseOffer, useSkill, cancelSkillTarget, skipTutorial,
  resultAction, startNewCampaign, openCampaignMenu, closeCampaignMenu, campaignRestartClick,
  shareResult, toggleSound, bindUI,
};
