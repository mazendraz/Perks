import type { Language } from '../../../../packages/contracts/src/index.js';
import type { MerchantMenu } from '../../../../packages/contracts/src/merchant-menu.js';
import { intlLocale } from '../locale.js';

/** The text in the wanted language, or the other language when only one was written. */
export const menuText = (value: MerchantMenu['title'], lang: Language) =>
  value[lang].trim() || value[lang === 'ar' ? 'en' : 'ar'].trim();

/** "49.50" (or "٤٩٫٥٠") -> 4950. Returns undefined for anything that is not a price with at most 2 decimals. */
export function parsePrice(value: string): number | undefined {
  const western = value
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace('٫', '.');
  const match = /^(\d{1,6})(?:[.,](\d{0,2}))?$/.exec(western);
  if (!match) return undefined;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
/** 4950 -> "49.50", 4000 -> "40". */
export function priceInput(cents: number) {
  return cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100);
}

/** 4950 -> "49.50 ج.م." / "EGP 49.50"; whole pounds have no decimals. Western digits, as in the app. */
export function formatPrice(cents: number, lang: Language) {
  const digits = cents % 100 ? 2 : 0;
  return new Intl.NumberFormat(intlLocale(lang), {
    style: 'currency',
    currency: 'EGP',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(cents / 100);
}
