/*
 * Платформенный слой.
 * Сейчас используется браузер. Яндекс Игры и Steam подключаются здесь:
 * загрузка/сохранение прогресса и общий доступ к результату.
 */
export const platform = {
  loadSave() {
    try {
      return localStorage.getItem('pyat_save');
    } catch (e) {
      return null;
    }
  },

  saveMeta(meta) {
    try {
      localStorage.setItem('pyat_save', JSON.stringify(meta));
    } catch (e) {}
  },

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
