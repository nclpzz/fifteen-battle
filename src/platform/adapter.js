/*
 * Платформенный слой.
 * Сейчас используется браузер. Яндекс Игры и Steam подключаются здесь:
 * загрузка/сохранение прогресса и общий доступ к результату.
 *
 * Ключи хранилища (формат localStorage['pyat_save'] v2 НЕ меняется — там только кампания):
 *   pyat_save       — профиль кампании (жизни, рекорд, счётчик врагов кампании, звук);
 *   pyat_run        — версионный снимок партии (продолжить с места остановки, этап P1.1);
 *   pyat_tutorial   — однократная отметка обучения (подсказка первого хода, этап P0.1);
 *   pyat_lore       — открытые отметки «Летописи» (этап P2.1).
 * Снимок партии, обучение и Летопись живут ОТДЕЛЬНО от pyat_save и не меняют его схему.
 */
const KEYS = {
  save: 'pyat_save',
  run: 'pyat_run',
  tutorial: 'pyat_tutorial',
  lore: 'pyat_lore',
};

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null || raw === undefined ? null : raw;
  } catch (e) {
    return null;
  }
}

// Возвращает true, если запись прошла; false — хранилище недоступно или квота исчерпана.
function writeRaw(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    return false;
  }
}

function removeKey(key) {
  try {
    localStorage.removeItem(key);
    return true;
  } catch (e) {
    return false;
  }
}

export const platform = {
  loadSave() {
    return readJson(KEYS.save);
  },

  // Возвращает true при успешной записи: вызывающий код не должен выдавать ложное «сохранено».
  saveMeta(meta) {
    return writeRaw(KEYS.save, JSON.stringify(meta));
  },

  // ===== Снимок партии (отдельный ключ, версия внутри данных) =====
  loadRunSnapshot() {
    return readJson(KEYS.run);
  },

  saveRunSnapshot(raw) {
    return writeRaw(KEYS.run, typeof raw === 'string' ? raw : JSON.stringify(raw));
  },

  clearRunSnapshot() {
    return removeKey(KEYS.run);
  },

  // ===== Обучение (однократная подсказка первого хода) =====
  loadTutorial() {
    const raw = readJson(KEYS.tutorial);
    if (!raw) return null;
    try {
      const data = JSON.parse(raw);
      return data && typeof data === 'object' ? data : null;
    } catch (e) {
      return null;
    }
  },

  saveTutorial(flags) {
    return writeRaw(KEYS.tutorial, JSON.stringify(flags || {}));
  },

  // ===== Летопись (три разовые отметки за реально исполненные события) =====
  loadLore() {
    const raw = readJson(KEYS.lore);
    if (!raw) return null;
    try {
      const data = JSON.parse(raw);
      return data && typeof data === 'object' ? data : null;
    } catch (e) {
      return null;
    }
  },

  saveLore(lore) {
    return writeRaw(KEYS.lore, JSON.stringify(lore || {}));
  },

  loadBestiary() {
    try { return JSON.parse(readJson('pyat_codex')) || {}; }
    catch { return {}; }
  },
  saveBestiary(data) { return writeRaw('pyat_codex', JSON.stringify(data)); },

  loadTempo() {
    const n = Number(readJson('pyat_tempo'));
    return [1, 2, 4].includes(n) ? n : 2;
  },

  saveTempo(n) { return writeRaw('pyat_tempo', String(n)); },

  async share(title, text) {
    try {
      if (navigator.share) {
        await navigator.share({ title, text });
        return 'shared';
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return 'aborted';
    }
    try {
      await navigator.clipboard.writeText(text);
      return 'copied';
    } catch (e) {
      return 'unavailable';
    }
  },
};
