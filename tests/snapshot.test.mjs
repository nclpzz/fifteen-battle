// P1.1: версионный снимок партии (pyat_run) и явное «Продолжить» при повторном открытии.
// Проверяем каждую фазу, три варианта pick, F5 при залпе, после реролла/покупки/победы/
// поражения/новой кампании, битые снимки, недоступное хранилище и старый pyat_save.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomStub, loadStateModule } from './dom-stub.mjs';
import { makeTile } from '../src/game/board.js';
import {
  SNAPSHOT_VERSION, checksum, decodeSnapshot, encodeSnapshot, snapshotMatchesCampaign,
} from '../src/game/snapshot.js';

const CTX = { upgrades: {}, meta: { rareBought: {} } };
let tagSeq = 0;
// «Перезагрузка страницы»: новый экземпляр state.js читает то же localStorage.
async function reload() {
  return loadStateModule('reload' + (++tagSeq));
}
function readRun() {
  const raw = globalThis.localStorage.getItem('pyat_run');
  return raw ? JSON.parse(raw) : null;
}
function readSave() {
  const raw = globalThis.localStorage.getItem('pyat_save');
  return raw ? JSON.parse(raw) : null;
}
// Продолжить партию после «перезагрузки»: вернуть модуль и применить снимок.
async function resume() {
  const mod = await reload();
  mod.bindUI();
  const started = mod.boot();
  assert.equal(started, false, 'валидный снимок → сразу новая игра не начинается');
  assert.equal(mod.gameState, undefined, 'до выбора «Продолжить» поле ещё не создано');
  assert.equal(document.getElementById('continueOverlay').classList.contains('hidden'), false, 'окно «Продолжить» показано');
  const ok = mod.continueRun();
  assert.equal(ok, true, 'снимок применён');
  assert.equal(document.getElementById('continueOverlay').classList.contains('hidden'), true, 'окно закрыто');
  return mod;
}

test('boot без снимка начинает новый забег и сразу пишет точку возврата', async () => {
  installDomStub();
  const state = await loadStateModule('snapboot');
  state.bindUI();
  const started = state.boot();
  assert.equal(started, true, 'снимка нет — обычный новый забег');
  assert.equal(state.gameState.phase, 'battle');
  const snap = readRun();
  assert.ok(snap, 'снимок записан в отдельный ключ pyat_run');
  assert.equal(snap.v, SNAPSHOT_VERSION, 'версия снимка внутри данных');
  assert.ok(snap.chk, 'контрольная сумма на месте');
  // pyat_save v2 не изменился: только кампания (а до первой записи его может ещё не быть)
  const save = readSave();
  if (save) assert.deepEqual(Object.keys(save).sort(), ['best', 'lives', 'maxLives', 'sound', 'version', 'wins']);
  const rawSave = globalThis.localStorage.getItem('pyat_save') || '';
  assert.ok(!rawSave.includes('pyat_run') && !rawSave.includes('snapshot'), 'снимок не попал в pyat_save');
});

test('повторное открытие с валидным снимком: «Продолжить» восстанавливает партию точно', async () => {
  installDomStub();
  const state = await loadStateModule('snap1');
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  const empty = st.grid.indexOf(null);
  const from = [empty - 4, empty + 4, empty - 1, empty + 1].find(i => i >= 0 && i < 16 && st.grid[i]);
  state.onTileClick(from);
  state.meta.gold = 17;
  state.meta.skills = { surge: 2, swap: 1 };
  state.meta.itemLv = { heart: 1 };
  state.runStats.deckUps[0] = 2;
  st.enemyHp = 41;
  st.block = 3;
  st.turn = 3;
  st.movesLeft = 7;
  st.playerPoison = { dmg: 2, turns: 2 };
  st.enemyFrost = { amt: 3, turns: 1 };
  state.saveRunNow();
  const before = {
    grid: st.grid.map(t => (t ? `${t.id}:${t.power}:${t.boost}` : null)),
    movesLeft: st.movesLeft, turn: st.turn, enemyHp: st.enemyHp, block: st.block,
    poison: { ...st.playerPoison }, frost: { ...st.enemyFrost },
    gold: state.meta.gold, skills: Object.keys(state.meta.skills), itemLv: { ...state.meta.itemLv },
    deck: state.runStats.deck.slice(), deckUps: state.runStats.deckUps.slice(),
    enemyId: st.enemy.id, enemyMax: st.enemyMaxHp,
  };

  const resumed = await resume();
  const rs = resumed.gameState;
  assert.deepEqual(rs.grid.map(t => (t ? `${t.id}:${t.power}:${t.boost}` : null)), before.grid, 'точная сетка и силы копий');
  assert.equal(rs.movesLeft, before.movesLeft);
  assert.equal(rs.turn, before.turn);
  assert.equal(rs.enemyHp, before.enemyHp);
  assert.equal(rs.block, before.block);
  assert.deepEqual(rs.playerPoison, before.poison);
  assert.deepEqual(rs.enemyFrost, before.frost);
  assert.equal(resumed.meta.gold, before.gold);
  assert.deepEqual(Object.keys(resumed.meta.skills), before.skills, 'порядок навыков = слоты панели');
  assert.deepEqual(resumed.meta.itemLv, before.itemLv);
  assert.deepEqual(resumed.runStats.deck, before.deck);
  assert.deepEqual(resumed.runStats.deckUps, before.deckUps);
  assert.equal(rs.enemy.id, before.enemyId);
  assert.equal(rs.enemyMaxHp, before.enemyMax);
  // профиль: геттеры кампании и общая ссылка upgrades целы
  assert.equal(resumed.meta.upgrades, resumed.upgrades, 'upgrades — та же ссылка');
  resumed.campaign.best = 5;
  assert.equal(resumed.meta.best, 5, 'геттер рекорда работает');
  resumed.campaign.sound = false;
  assert.equal(resumed.meta.sound, false, 'геттер звука работает');
  assert.equal(rs.phase, 'battle');
  assert.equal(document.getElementById('board').children.length, 16, 'поле отрисовано');
});

test('F5 посреди залпа: снимок от прошлого завершённого действия, награда не удваивается', async () => {
  installDomStub();
  const state = await loadStateModule('snap2');
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  st.enemyHp = 3; // один удар в верхнем ряду добьёт врага
  st.grid[0] = makeTile('sword', CTX);
  state.saveRunNow();
  const snapBefore = JSON.parse(JSON.stringify(readRun()));
  const preDeck = state.runStats.deck.slice();

  const rawRun = globalThis.localStorage.getItem('pyat_run');
  const rawSave = globalThis.localStorage.getItem('pyat_save');
  const pending = state.endTurn(); // запуск залпа: дальше идут паузы-таймеры
  const midSnap = readRun(); // «F5» в момент расчёта: читаем то, что уже лежит в хранилище
  assert.equal(midSnap.data.state.phase, 'battle', 'посреди залпа снимок ещё в фазе боя');
  assert.equal(midSnap.data.run.wins, snapBefore.data.run.wins, 'победа ещё не записана');
  await pending; // залп доиграл (в браузере F5 в этот момент прервал бы страницу)

  // Имитируем F5: возвращаем хранилище к состоянию на момент прерывания залпа
  if (rawRun) globalThis.localStorage.setItem('pyat_run', rawRun);
  if (rawSave) globalThis.localStorage.setItem('pyat_save', rawSave);
  else globalThis.localStorage.removeItem('pyat_save');

  const resumed = await resume();
  assert.equal(resumed.gameState.phase, 'battle');
  assert.equal(resumed.gameState.enemyHp, 3, 'враг с теми же HP — залп не применён дважды');
  assert.deepEqual(resumed.runStats.deck, preDeck, 'колода не изменилась');
  assert.equal(resumed.meta.wins, 0, 'победа не засчитана дважды');
});

test('победа → драфт: после F5 те же предложения, награда не начислена второй раз', async () => {
  installDomStub();
  const state = await loadStateModule('snap3');
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  st.enemyHp = 1;
  st.grid[0] = makeTile('sword', CTX);
  await state.endTurn();
  assert.equal(st.phase, 'draft');
  const goldAfterWin = state.meta.gold;
  const offers = st.draft.offers.slice();
  assert.equal(offers.length, 3);

  const resumed = await resume();
  const rs = resumed.gameState;
  assert.equal(rs.phase, 'draft');
  assert.deepEqual(rs.draft.offers, offers, 'уже выданные предложения те же');
  assert.equal(resumed.meta.gold, goldAfterWin, 'золото не начислено повторно');
  assert.equal(resumed.meta.wins, 1, 'счётчик побед не вырос второй раз');
  assert.equal(document.getElementById('draftOverlay').classList.contains('hidden'), false, 'окно трофея открыто');
  resumed.meta.freeRerolls = 1;
  resumed.rerollDraft();
  assert.equal(rs.draft.rerolled, true);
  assert.notDeepEqual(rs.draft.offers, offers, 'реролл выдал другой набор');
});

test('pick: три варианта (замена трофея, тренировка у костра, кузнец) переживают F5', async () => {
  installDomStub();
  const state = await loadStateModule('snap4');
  state.init();
  const st = state.gameState;
  st.tutorial = null;

  // 1) замена трофея: выбран «Эхо», цель pick — draft
  st.phase = 'draft';
  st.draft = { offers: ['echo', 'axe', 'shield'], picked: null, premium: false, source: 'battle', act: 1, rerolled: false };
  state.pickDraftOffer(0);
  assert.equal(st.phase, 'pick');
  assert.equal(st.pick.purpose, 'replace');
  let resumed = await resume();
  let rs = resumed.gameState;
  assert.equal(rs.phase, 'pick');
  assert.equal(rs.pick.purpose, 'replace', 'цель pick восстановлена');
  assert.equal(rs.pick.newId, 'echo');
  assert.equal(rs.pick.back, 'draft');
  assert.equal(rs.draft.picked, 'echo', 'выбранная плитка трофея сохранена');
  assert.equal(document.getElementById('pickOverlay').classList.contains('hidden'), false, 'окно выбора открыто');
  resumed.deckTilePick(0);
  assert.equal(resumed.runStats.deck[0], 'echo');
  assert.equal(resumed.gameState.phase, 'map');

  // 2) тренировка у костра
  installDomStub();
  const s2 = await loadStateModule('snap5');
  s2.init();
  s2.gameState.tutorial = null;
  s2.gameState.phase = 'campfire';
  s2.campfireChoice('train');
  assert.equal(s2.gameState.pick.purpose, 'train');
  resumed = await resume();
  rs = resumed.gameState;
  assert.equal(rs.phase, 'pick');
  assert.equal(rs.pick.purpose, 'train');
  assert.equal(rs.pick.back, 'campfire');
  resumed.deckTilePick(3);
  assert.equal(resumed.runStats.deckUps[3], 1, 'тренировка применилась один раз');
  assert.equal(resumed.gameState.phase, 'map');

  // 3) кузнец из лавки
  installDomStub();
  const s3 = await loadStateModule('snap6');
  s3.init();
  s3.gameState.tutorial = null;
  s3.meta.gold = 20;
  s3.openShop();
  const offersBefore = s3.gameState.shopOffers.map(o => o.id);
  s3.smithStart();
  assert.equal(s3.gameState.pick.purpose, 'smith');
  resumed = await resume();
  rs = resumed.gameState;
  assert.equal(rs.phase, 'pick');
  assert.equal(rs.pick.purpose, 'smith');
  assert.equal(rs.pick.back, 'shop');
  assert.deepEqual(rs.shopOffers.map(o => o.id), offersBefore, 'прилавок восстановлен через каталог');
  assert.equal(resumed.meta.gold, 20, 'золото до выбора не списано');
  resumed.deckTilePick(2);
  assert.equal(resumed.runStats.deckUps[2], 1);
  assert.equal(resumed.meta.gold, 20 - 12, 'кузнец списал ровно один раз');
  assert.equal(resumed.gameState.phase, 'shop');
});

test('лавка: прилавок, цены, рероллы и покупка переживают F5 без второй платы', async () => {
  installDomStub();
  const state = await loadStateModule('snap7');
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  state.meta.gold = 30;
  state.openShop();
  state.shopReroll(); // платный реролл (4 золота)
  const goldAfterReroll = state.meta.gold;
  const offers = st.shopOffers.map(o => ({ id: o.id, lv: o.lv }));
  assert.equal(st.shopRerolls, 1);
  assert.equal(goldAfterReroll, 26);

  const resumed = await resume();
  const rs = resumed.gameState;
  assert.equal(rs.phase, 'shop');
  assert.equal(rs.shopOpen, true);
  assert.deepEqual(rs.shopOffers.map(o => ({ id: o.id, lv: o.lv })), offers, 'товары и уровни те же');
  assert.equal(rs.shopRerolls, 1, 'счётчик рероллов сохранён');
  assert.equal(resumed.meta.gold, goldAfterReroll, 'золото после реролла не списано второй раз');
  assert.equal(typeof rs.shopOffers[0].apply, 'function', 'функции товаров восстановлены из каталога');
  assert.equal(document.getElementById('shopOverlay').classList.contains('hidden'), false, 'окно лавки открыто');
  const offer = rs.shopOffers[0];
  const cost = offer.costs ? offer.costs[(offer.lv || 1) - 1] : offer.cost;
  const goldBefore = resumed.meta.gold;
  resumed.purchaseOffer(offer, 0, offer.lv || 1, cost);
  // «Рискованный контракт» сам добавляет золото (+14) — учитываем его эффект
  const effectGold = offer.id === 'contract' ? 14 : 0;
  assert.equal(resumed.meta.gold, goldBefore - cost + effectGold, 'цена списана один раз');
  assert.equal(rs.shopOffers.length, offers.length - 1, 'купленный товар ушёл с прилавка');
});

test('поражение: ровно одна жизнь и 30% золота; при нуле жизней возрождения нет', async () => {
  installDomStub();
  const state = await loadStateModule('snap8');
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  state.meta.gold = 100;
  state.campaign.lives = 2;
  state.saveRunNow();
  st.playerHp = 1;
  st.enemyHp = 999; st.enemyMaxHp = 999;
  st.enemyAtk = 99;
  st.block = 0;
  // верхний ряд без «Сундука» и лечения — иначе золото/HP изменятся до расчёта 30%
  for (let c = 0; c < 4; c++) st.grid[c] = makeTile('shield', CTX);
  await state.endTurn();
  assert.equal(st.phase, 'gameover');
  assert.equal(state.campaign.lives, 1, 'списана одна жизнь');
  assert.equal(state.meta.gold, 70, 'снято 30% золота');
  const enemyName = st.enemy.name;

  const resumed = await resume();
  const rs = resumed.gameState;
  assert.equal(rs.phase, 'gameover');
  assert.equal(resumed.campaign.lives, 1, 'жизнь не списана второй раз');
  assert.equal(resumed.meta.gold, 70, '30% не сняты повторно');
  assert.equal(rs.enemy.name, enemyName, 'тот же враг');
  assert.equal(document.getElementById('resultOverlay').classList.contains('hidden'), false, 'экран итогов показан');
  resumed.resultAction();
  assert.equal(resumed.gameState.phase, 'battle');
  assert.equal(resumed.gameState.enemy.name, enemyName, 'бой с тем же врагом');

  // ноль жизней: только завершение кампании
  installDomStub();
  const s2 = await loadStateModule('snap9');
  s2.init();
  s2.gameState.tutorial = null;
  s2.campaign.lives = 1;
  s2.meta.gold = 50;
  const st2 = s2.gameState;
  st2.playerHp = 1;
  st2.enemyHp = 999; st2.enemyMaxHp = 999; st2.enemyAtk = 99; st2.block = 0;
  await s2.endTurn();
  assert.equal(s2.campaign.lives, 0);
  assert.equal(st2.phase, 'gameover');
  const reloaded = await reload();
  reloaded.bindUI();
  reloaded.boot(); // при нуле жизней «Продолжить» не предлагается
  assert.equal(reloaded.campaign.lives, 0);
  assert.equal(reloaded.gameState.phase, 'gameover', 'показано завершение кампании');
  assert.equal(document.getElementById('continueOverlay').classList.contains('hidden'), true, 'окна «Продолжить» нет');
});

test('карта и костёр переживают F5; позиция на карте сохраняется', async () => {
  installDomStub();
  const state = await loadStateModule('snap10');
  state.init();
  state.gameState.tutorial = null;
  const map = state.runStats.map;
  const next = map.nodes.find(n => n.id !== map.currentId && (map.nodes.find(c => c.id === map.currentId).links || []).includes(n.id));
  map.currentId = next ? next.id : map.currentId;
  state.openMap();
  const act = map.act;
  const cur = map.currentId;
  const resumed = await resume();
  assert.equal(resumed.gameState.phase, 'map');
  assert.equal(resumed.runStats.map.act, act, 'акт карты сохранён');
  assert.equal(resumed.runStats.map.currentId, cur, 'позиция на карте сохранена');
  assert.equal(document.getElementById('mapOverlay').classList.contains('hidden'), false, 'карта открыта');

  // костёр: отдых лечит и ведёт на карту; после F5 в фазе костра — снова костёр
  installDomStub();
  const s2 = await loadStateModule('snap11');
  s2.init();
  s2.gameState.tutorial = null;
  s2.gameState.phase = 'campfire';
  s2.gameState.playerHp = 10;
  s2.gameState.playerMaxHp = 40;
  s2.saveRunNow();
  const res2 = await resume();
  assert.equal(res2.gameState.phase, 'campfire');
  assert.equal(document.getElementById('campfireOverlay').classList.contains('hidden'), false, 'окно костра открыто');
  res2.campfireChoice('rest');
  assert.equal(res2.gameState.playerHp, 10 + Math.ceil(40 * 0.45), 'отдых лечит по правилу 45%');
  assert.equal(res2.gameState.phase, 'map');
});

test('новая кампания инвалидирует старый снимок; чужой снимок не применяется', async () => {
  installDomStub();
  const state = await loadStateModule('snap12');
  state.init();
  state.gameState.tutorial = null;
  state.meta.gold = 42;
  state.saveRunNow();
  const oldSnap = globalThis.localStorage.getItem('pyat_run');

  state.startNewCampaign();
  assert.equal(state.campaign.lives, 3);
  const freshSnap = globalThis.localStorage.getItem('pyat_run');
  assert.notEqual(freshSnap, oldSnap, 'снимок заменён новым');
  assert.equal(readRun().data.meta.gold, 0, 'новая кампания начинается с чистого профиля');

  // Подкладываем старый снимок, но кампания в pyat_save уже другая (врагов кампании 7)
  globalThis.localStorage.setItem('pyat_run', oldSnap);
  globalThis.localStorage.setItem('pyat_save', JSON.stringify({
    version: 2, lives: 3, maxLives: 3, wins: 7, best: 9, sound: true,
  }));
  const reloaded = await reload();
  reloaded.bindUI();
  const started = reloaded.boot();
  assert.equal(started, true, 'чужой снимок отбрасывается — начинается новый забег');
  assert.notEqual(globalThis.localStorage.getItem('pyat_run'), oldSnap, 'неподходящий снимок убран');

  // Проверка чистой функции соответствия кампании
  const snap = decodeSnapshot(encodeSnapshot({ v: SNAPSHOT_VERSION, camp: { lives: 2, wins: 1, best: 1 }, data: {} }));
  assert.equal(snap.ok, false, 'снимок без данных отклоняется');
  const okSnap = JSON.parse(oldSnap);
  assert.equal(snapshotMatchesCampaign(okSnap, { lives: okSnap.camp.lives, wins: okSnap.camp.wins, best: okSnap.camp.best }), true);
  assert.equal(snapshotMatchesCampaign(okSnap, { lives: 1, wins: okSnap.camp.wins, best: okSnap.camp.best }), false);
});

test('битый снимок, прерванная запись и неизвестная версия не ломают загрузку', async () => {
  const variants = [
    ['{ не json', 'broken-json'],
    ['', 'empty'],
    [JSON.stringify({ v: 1, camp: { lives: 3, wins: 0, best: 0 }, data: {} }), 'incomplete'],
    [JSON.stringify({ v: 99, camp: { lives: 3, wins: 0, best: 0 }, data: {}, chk: 'x' }), 'unknown-version'],
  ];
  for (const [raw, reason] of variants) {
    const decoded = decodeSnapshot(raw);
    assert.equal(decoded.ok, false, `отклонено: ${reason}`);
    assert.equal(decoded.reason, reason);
  }

  // Обрезанная запись (частичный JSON) в хранилище: boot начинает новый забег и чистит ключ
  installDomStub();
  const first = await loadStateModule('snap13');
  first.init();
  first.gameState.tutorial = null;
  first.saveRunNow();
  const good = globalThis.localStorage.getItem('pyat_run');
  globalThis.localStorage.setItem('pyat_run', good.slice(0, Math.floor(good.length / 2))); // прерванная запись
  const reloaded = await reload();
  reloaded.bindUI();
  const started = reloaded.boot();
  assert.equal(started, true, 'обрезанный снимок не применяется');
  assert.equal(reloaded.gameState.phase, 'battle');

  // Подмена данных без пересчёта контрольной суммы — отклоняется
  installDomStub();
  const s2 = await loadStateModule('snap14');
  s2.init();
  s2.gameState.tutorial = null;
  s2.meta.gold = 5;
  s2.saveRunNow();
  const tampered = readRun();
  tampered.data.meta.gold = 9999;
  globalThis.localStorage.setItem('pyat_run', JSON.stringify(tampered));
  const res2 = await reload();
  res2.bindUI();
  res2.boot();
  assert.equal(res2.meta.gold, 0, 'подделанный снимок не применяется');

  // Неизвестная версия — тоже новый забег
  installDomStub();
  const s3 = await loadStateModule('snap15');
  s3.init();
  globalThis.localStorage.setItem('pyat_run', JSON.stringify({ v: 42, camp: { lives: 3, wins: 0, best: 0 }, data: {}, chk: 'deadbeef' }));
  const res3 = await reload();
  res3.bindUI();
  assert.equal(res3.boot(), true);
  assert.equal(checksum('abc').length, 8);
});

test('недоступное хранилище и квота: игра идёт, ложного «сохранено» нет', async () => {
  installDomStub();
  const state = await loadStateModule('snap16');
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  // Квота: setItem бросает ошибку только для ключа снимка
  const originalSet = globalThis.localStorage.setItem;
  const failures = [];
  globalThis.localStorage.setItem = (k, v) => {
    if (k === 'pyat_run') { failures.push(k); throw new Error('QuotaExceededError'); }
    return originalSet.call(globalThis.localStorage, k, v);
  };
  const ok = state.saveRunNow();
  assert.equal(ok, false, 'запись не удалась — честный false');
  const logHtml = document.getElementById('log').children.map(el => el.innerHTML).join('\n');
  assert.match(logHtml, /Хранилище недоступно/, 'в журнале предупреждение');
  assert.doesNotMatch(logHtml, /сохранено/i, 'ложного «сохранено» нет');
  // игра продолжает работать
  const moves = st.movesLeft;
  const empty = st.grid.indexOf(null);
  const from = [empty - 4, empty + 4, empty - 1, empty + 1].find(i => i >= 0 && i < 16 && st.grid[i]);
  state.onTileClick(from);
  assert.equal(st.movesLeft, moves - 1, 'сдвиг работает и без сохранения');
  globalThis.localStorage.setItem = originalSet;

  // Хранилище недоступно целиком (getItem/setItem бросают): boot не падает
  installDomStub();
  const store = globalThis.localStorage;
  const originalGet = store.getItem;
  const originalPut = store.setItem;
  store.getItem = () => { throw new Error('storage disabled'); };
  store.setItem = () => { throw new Error('storage disabled'); };
  const mod = await reload();
  mod.bindUI();
  const started = mod.boot();
  assert.equal(started, true, 'без хранилища начинается обычный забег');
  assert.equal(mod.gameState.phase, 'battle');
  assert.equal(mod.saveRunNow(), false, 'сохранение честно сообщает о неудаче');
  store.getItem = originalGet;
  store.setItem = originalPut;
});

test('старый pyat_save без снимка и миграция: игра стартует, формат v2 сохраняется', async () => {
  // Очень старое сохранение: нет жизней и версии; есть постоянные улучшения
  const OLD_SAVE = { wins: 9, best: 12, gold: 999, luck: 5, itemLv: { heart: 3 }, rareBought: { greed: true }, upgrades: { sword: 4 }, inventory: [{ name: 'x' }], sound: false };
  installDomStub(OLD_SAVE);
  const state = await loadStateModule('snap17');
  state.bindUI();
  const started = state.boot();
  assert.equal(started, true, 'снимка нет — старый забег не поднимаем, начинаем новый');
  assert.equal(state.campaign.lives, 3, 'старое сохранение без жизней = полная кампания');
  assert.equal(state.meta.wins, 9, 'счётчик побед кампании перенесён');
  assert.equal(state.meta.best, 12, 'рекорд перенесён');
  assert.equal(state.meta.gold, 0, 'золото старого забега не переносится');
  assert.equal(state.meta.sound, false, 'звук перенесён');
  const save = readSave();
  assert.equal(save.version, 2, 'сохранение переписано в формат v2');
  assert.deepEqual(Object.keys(save).sort(), ['best', 'lives', 'maxLives', 'sound', 'version', 'wins']);
  assert.ok(readRun(), 'новый снимок партии создан');
});

test('снимок: ссылка tempCurse, «Прицел» и сброс незавершённого выбора цели', async () => {
  installDomStub();
  const state = await loadStateModule('snap18');
  state.init();
  const st = state.gameState;
  st.tutorial = null;
  // Временное проклятие некроманта: проклятие в сетке + исходная плитка вне сетки
  const original = makeTile('axe', CTX);
  const curseTile = makeTile('curse', CTX);
  const idx = 9;
  st.grid[idx] = curseTile;
  st.tempCurse = { curseTile, originalTile: original, turnsLeft: 2 };
  // «Прицел» на боевой плите верхнего ряда
  st.grid[0] = makeTile('sword', CTX);
  st.grid[0].aimBonus = 4;
  // Незавершённый выбор цели навыка и «занятое» состояние
  state.meta.skills = { swap: 1 };
  st.skillUses = { swap: 4 };
  st.swapsLeft = 1;
  state.useSkill('swap');
  state.onTileClick(0); // первая цель выбрана — режим ждёт вторую
  assert.ok(st.skillTarget, 'режим выбора цели активен');
  st.busy = true;
  state.saveRunNow();
  const usesBefore = { ...st.skillUses };

  const resumed = await resume();
  const rs = resumed.gameState;
  assert.equal(rs.busy, false, 'busy сброшен');
  assert.equal(rs.skillTarget, null, 'незавершённый выбор цели сброшен');
  assert.equal(rs.swapMode, false);
  assert.deepEqual(rs.skillUses, usesBefore, 'заряды не списаны за отменённый выбор');
  assert.equal(rs.grid[0].aimBonus, 4, 'бонус «Прицела» сохранён на плитке');
  assert.ok(rs.tempCurse, 'временное проклятие восстановлено');
  const curseRef = rs.grid[9];
  assert.equal(rs.grid.indexOf(rs.tempCurse.curseTile) >= 0, true, 'ссылка на проклятие указывает на плитку в сетке');
  assert.equal(rs.tempCurse.originalTile.id, 'axe', 'исходная плитка восстановлена');
  assert.equal(curseRef.id, 'curse');
  assert.equal(rs.tempCurse.turnsLeft, 2);
});
test('Старый бой на 75-м акте сохраняет долю HP и бонус атаки при повторной загрузке', async () => {
  installDomStub();
  const state = await reload();
  state.init();
  state.runStats.wins = 1;
  state.startBattle({ type: 'battle' });
  state.runStats.map.act = 75;
  state.gameState.enemyHp = 65;
  state.gameState.enemyAtk += 2;
  state.saveRunNow();
  for (let i = 0; i < 2; i++) {
    const game = await resume();
    assert.equal(game.gameState.enemy.id, 'zombie');
    assert.equal(game.gameState.enemyMaxHp, 1638);
    assert.equal(game.gameState.enemyHp, 1170);
    assert.equal(game.gameState.enemyAtk, 62);
    game.saveRunNow();
  }
});
