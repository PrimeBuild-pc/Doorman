export const MAX_OFFER_SOURCES = 25;
export const MAX_CATEGORY_LENGTH = 40;
export const OFFER_SECRET_PATTERN = /^[A-Za-z0-9_-]{24,128}$/;
export const TELEGRAM_CHANNEL_PATTERN = /^-100\d{1,16}$/;
export const OFFER_DAY = 24 * 60 * 60 * 1000;
export const OFFER_SUBSCRIPTION_DAYS = 15;

export function offerTitle(value: string): string {
  return value
    .replace(/\p{Cc}+/gu, ' ')
    .trim()
    .slice(0, 120);
}

export function offerUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    return url.href.length <= 500 ? url.href : null;
  } catch {
    return null;
  }
}
