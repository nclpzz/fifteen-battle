/*
 * Кампания — профиль игрока: то, что переживает перезапуски и перезагрузки страницы.
 * Чистые правила без DOM: сколько жизней осталось, рекорд
 * (лучший забег), счётчик врагов текущей кампании, звук.
 *
 * Кампания = 3 жизни = один «забег». Смерть тратит ровно одну жизнь и 30% золота,
 * но забег не сбрасывает: предметы, заточки, колода, карта и оставшееся золото
 * остаются, а бой начинается заново с тем же врагом, от которого герой погиб.
 * Когда жизни закончились — забег окончен: «Новая кампания»
 * возвращает 3 жизни и начинает всё с нуля. Рекорд (лучший забег) и звук переживают перезапуски.
 */

export const CAMPAIGN_LIVES = 3; // с этого числа жизней начинается (и перезапускается) кампания

export function createCampaign() {
  return { lives: CAMPAIGN_LIVES, maxLives: CAMPAIGN_LIVES, wins: 0, best: 0, sound: true };
}

// Безопасная загрузка/миграция: из старого pyat_save берём только рекорд, общий счётчик
// побед и звук. Старые постоянные улучшения (gold/luck/itemLv/rareBought/upgrades/inventory)
// игнорируются — они больше не переносятся между жизнями. Сохранения без `lives`
// получают полную кампанию (3 жизни).
export function normalizeCampaign(saved) {
  const base = createCampaign();
  if (!saved || typeof saved !== 'object') return base;
  const int = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : fallback);
  const maxLives = Math.max(1, int(saved.maxLives, base.maxLives));
  const wins = int(saved.wins, 0);
  return {
    lives: Math.min(maxLives, int(saved.lives, maxLives)),
    maxLives,
    wins,
    best: Math.max(int(saved.best, 0), wins),
    sound: saved.sound !== false,
  };
}

// Поражение: ровно одна жизнь. Возвращает остаток жизней (0 — кампания окончена).
export function spendLife(campaign) {
  if (!campaign || campaign.lives <= 0) return 0;
  campaign.lives -= 1;
  return campaign.lives;
}

export function isCampaignOver(campaign) {
  return !campaign || campaign.lives <= 0;
}

// Задел на будущую покупку/награду жизней: +count к запасу (максимум растёт вместе с запасом).
export function grantLives(campaign, count) {
  if (!campaign) return 0;
  const add = Math.max(0, Math.floor(Number(count) || 0));
  if (!add) return campaign.lives;
  campaign.lives += add;
  if (campaign.lives > campaign.maxLives) campaign.maxLives = campaign.lives;
  return campaign.lives;
}

// Новая кампания = новый «забег» из 3 жизней: жизни снова полные,
// счётчик врагов кампании — с нуля. Рекорд (лучший забег) и звук остаются.
export function startNewCampaign(campaign) {
  const c = campaign || createCampaign();
  c.lives = CAMPAIGN_LIVES;
  c.maxLives = CAMPAIGN_LIVES;
  c.wins = 0;
  return c;
}

// Снимок для сохранения: жизни, рекорд (лучший забег), счётчик врагов текущей кампании, звук.
export function campaignSnapshot(campaign) {
  return {
    version: 2,
    lives: campaign.lives,
    maxLives: campaign.maxLives,
    wins: campaign.wins,
    best: campaign.best,
    sound: campaign.sound,
  };
}
