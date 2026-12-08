import type { Language } from '../../../../packages/contracts/src/index.js';
import type { MerchantMenu } from '../../../../packages/contracts/src/merchant-menu.js';
import { intlLocale } from '../locale.js';

/** The text in the wanted language, or the other language when only one was written. */
export const menuText = (value: MerchantMenu['title'], lang: Language) =>
  value[lang].trim() || value[lang === 'ar' ? 'en' : 'ar'].trim();

const westernDigits = (value: string) =>
  value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/[٫،]/g, '.');

/** "49.50" (or "٤٩٫٥٠") -> 4950. Returns undefined for anything that is not a price with at most 2 decimals. */
export function parsePrice(value: string): number | undefined {
  const match = /^(\d{1,6})(?:[.,](\d{0,2}))?$/.exec(westernDigits(value.trim()));
  if (!match) return undefined;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
/** 4950 -> "49.50", 4000 -> "40". */
export function priceInput(cents: number) {
  return cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100);
}

/** Why a typed price can't be saved, or undefined when it can. An empty box is never read as 0. */
export function priceProblem(value: string, lang: Language): string | undefined {
  const ar = lang === 'ar';
  const text = westernDigits(value.trim());
  if (!text)
    return ar ? 'اكتب سعر الصنف. لو ببلاش اكتب 0.' : 'Enter a price. Type 0 if it is free.';
  if (parsePrice(text) !== undefined) return undefined;
  if (/^-/.test(text)) return ar ? 'السعر مايبقاش بالسالب.' : 'A price can’t be negative.';
  if (/^\d+[.,]\d{3,}$/.test(text))
    return ar ? 'السعر فيه رقمين بس بعد العلامة، زي 49.50.' : 'Use at most 2 decimals, like 49.50.';
  if (/^\d{7,}/.test(text))
    return ar ? 'السعر كبير أوي. أقصى سعر 999999.' : 'That price is too high. The most is 999999.';
  return ar ? 'اكتب السعر بالأرقام بس، زي 45 أو 49.50.' : 'Use numbers only, like 45 or 49.50.';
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

/** Folds the spellings people mix up when typing Arabic, so "اسبريسو" finds "إسبريسو" and "زبده" finds "زبدة". */
export function searchKey(value: string) {
  return value
    .toLocaleLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A field in the menu editor. Problems point at one so the editor can show the message under it. */
export type MenuField =
  | 'title'
  | `category-${string}-name`
  | `item-${string}-name`
  | `item-${string}-price`
  | `offer-${string}-price`;
export type MenuProblem = { field: MenuField; message: string; summary: string };

/**
 * Everything that stops this menu from being saved, in page order. `prices` holds what the owner
 * typed in each price box that doesn't simply show the saved price (new items start empty).
 */
export function menuProblems(
  menu: MerchantMenu,
  prices: Record<string, string>,
  lang: Language,
): MenuProblem[] {
  const ar = lang === 'ar';
  const problems: MenuProblem[] = [];
  if (!menuText(menu.title, lang)) {
    const message = ar ? 'اكتب اسم للمنيو.' : 'Give the menu a name.';
    problems.push({ field: 'title', message, summary: message });
  }
  menu.categories.forEach((category, categoryIndex) => {
    const categoryName =
      menuText(category.name, lang) || (ar ? 'قسم ' : 'Category ') + (categoryIndex + 1);
    if (!menuText(category.name, lang))
      problems.push({
        field: `category-${category.id}-name`,
        message: ar ? 'القسم ده محتاج اسم.' : 'This category needs a name.',
        summary: ar
          ? `القسم رقم ${categoryIndex + 1} من غير اسم.`
          : `Category ${categoryIndex + 1} has no name.`,
      });
    category.items.forEach((item, itemIndex) => {
      const itemName = menuText(item.name, lang);
      const label = itemName
        ? ar
          ? `«${itemName}» في «${categoryName}»`
          : `“${itemName}” in “${categoryName}”`
        : ar
          ? `الصنف رقم ${itemIndex + 1} في «${categoryName}»`
          : `Item ${itemIndex + 1} in “${categoryName}”`;
      if (!itemName)
        problems.push({
          field: `item-${item.id}-name`,
          message: ar ? 'الصنف ده محتاج اسم.' : 'This item needs a name.',
          summary: ar ? `${label} من غير اسم.` : `${label} has no name.`,
        });
      const typed = prices[item.id];
      const problem = typed === undefined ? undefined : priceProblem(typed, lang);
      if (problem)
        problems.push({
          field: `item-${item.id}-price`,
          message: problem,
          summary: `${label}: ${problem}`,
        });
    });
  });
  (menu.offers ?? []).forEach((offer, index) => {
    const typed = prices[offer.id];
    // An offer's price is optional: only something unreadable is a problem.
    const problem = typed?.trim() ? priceProblem(typed, lang) : undefined;
    if (problem)
      problems.push({
        field: `offer-${offer.id}-price`,
        message: problem,
        summary: (ar ? `العرض رقم ${index + 1}: ` : `Offer ${index + 1}: `) + problem,
      });
  });
  return problems;
}

/** The same menu once the server trims it, so a trailing space mid-typing doesn't count as a change. */
export function sameMenu(a: MerchantMenu | null | undefined, b: MerchantMenu | null | undefined) {
  const tidy = (menu: MerchantMenu | null | undefined) =>
    JSON.stringify(menu ?? null, (_key, value: unknown) =>
      typeof value === 'string' ? value.trim() : value,
    );
  return tidy(a) === tidy(b);
}

const tidy = (value: unknown) =>
  JSON.stringify(value ?? null, (_key, entry: unknown) =>
    typeof entry === 'string' ? entry.trim() : entry,
  );

/**
 * How many edits customers don't see yet: each item, category or offer added, removed or
 * changed counts once, each reordered list once, and each changed setting once.
 */
export function countChanges(draft: MerchantMenu, live: MerchantMenu | null) {
  if (!live) return 0;
  let changes = 0;
  const diff = <T extends { id: string }>(
    next: T[],
    before: T[],
    same: (a: T, b: T) => boolean,
  ) => {
    const old = new Map(before.map((entry) => [entry.id, entry]));
    for (const entry of next) {
      const previous = old.get(entry.id);
      if (!previous || !same(entry, previous)) changes++;
      old.delete(entry.id);
    }
    changes += old.size;
    const kept = next.filter((entry) => before.some((previous) => previous.id === entry.id));
    const order = before.filter((entry) => next.some((current) => current.id === entry.id));
    if (kept.some((entry, index) => entry.id !== order[index]!.id)) changes++;
  };
  diff(draft.categories, live.categories, (a, b) => tidy(a.name) === tidy(b.name));
  const items = (menu: MerchantMenu) =>
    menu.categories.flatMap((category) =>
      category.items.map((item) => ({ ...item, category: category.id })),
    );
  const before = items(live);
  // Items are compared across the menu, so moving one to another category is one change.
  const old = new Map(before.map((item) => [item.id, item]));
  for (const item of items(draft)) {
    const previous = old.get(item.id);
    if (!previous || tidy(previous) !== tidy(item)) changes++;
    old.delete(item.id);
  }
  changes += old.size;
  for (const category of draft.categories) {
    const previous = live.categories.find((entry) => entry.id === category.id);
    if (!previous) continue;
    const kept = category.items.filter((item) => previous.items.some((p) => p.id === item.id));
    const order = previous.items.filter((item) => kept.some((k) => k.id === item.id));
    if (kept.some((item, index) => item.id !== order[index]!.id)) changes++;
  }
  diff(draft.offers ?? [], live.offers ?? [], (a, b) => tidy(a) === tidy(b));
  for (const key of ['title', 'description', 'layout', 'hero', 'theme'] as const)
    if (tidy(draft[key]) !== tidy(live[key])) changes++;
  if ((draft.autoplay ?? true) !== (live.autoplay ?? true)) changes++;
  return changes;
}

/** "2026-12-08" in the viewer's own calendar, to compare with an offer's dates. */
export const localDay = (date = new Date()) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0'))
    .join('-');

/** The offers showing today: an offer with dates disappears by itself once it ends. */
export function activeOffers(menu: MerchantMenu, today = localDay()) {
  return (menu.offers ?? []).filter(
    (offer) =>
      (!offer.startsOn || offer.startsOn <= today) && (!offer.endsOn || today <= offer.endsOn),
  );
}
