import type { Language } from '../../../../packages/contracts/src/index.js';
import { menuSections } from '../../../../packages/contracts/src/menu-options.js';
import type {
  MenuAllergen,
  MenuItem,
  MenuOffer,
  MerchantMenu,
} from '../../../../packages/contracts/src/merchant-menu.js';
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

/** 4950 -> "49.50 ج.م" / "49.50 EGP"; whole pounds have no decimals. Western digits, as in the app. */
export function formatPrice(cents: number, lang: Language) {
  const digits = cents % 100 ? 2 : 0;
  const amount = new Intl.NumberFormat(intlLocale(lang), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(cents / 100);
  return amount + (lang === 'ar' ? ' ج.م' : ' EGP');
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
  | `offer-${string}-price`
  | `offer-${string}-dates`
  | `item-${string}-options`;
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
      // With sizes, the sizes carry the prices.
      const problem =
        typed === undefined || item.sizes?.length ? undefined : priceProblem(typed, lang);
      if (problem)
        problems.push({
          field: `item-${item.id}-price`,
          message: problem,
          summary: `${label}: ${problem}`,
        });
      if (
        [
          ...(item.sizes ?? []),
          ...(item.extras ?? []),
          ...(item.groups ?? []).flatMap((group) => [group, ...group.options]),
        ].some((option) => !menuText(option.name, lang))
      ) {
        const message = ar
          ? 'فيه حجم أو اختيار أو إضافة من غير اسم.'
          : 'A size, choice or extra has no name.';
        problems.push({
          field: `item-${item.id}-options`,
          message,
          summary: `${label}: ${message}`,
        });
      }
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
    if (offer.startsOn && offer.endsOn && offer.startsOn > offer.endsOn) {
      const message = ar
        ? 'تاريخ النهاية قبل البداية. غيّر واحد منهم.'
        : 'The end date is before the start. Change one of them.';
      problems.push({
        field: `offer-${offer.id}-dates`,
        message,
        summary: (ar ? `العرض رقم ${index + 1}: ` : `Offer ${index + 1}: `) + message,
      });
    }
  });
  return problems;
}

/**
 * One text for equal content. The database returns a menu with its keys in another order, the
 * server trims text, and an optional setting may be missing, null or empty: none is an edit.
 */
function tidy(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value.trim());
  if (Array.isArray(value)) return '[' + value.map(tidy).join() + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .filter(
          ([key, entry]) =>
            entry != null &&
            !(Array.isArray(entry) && !entry.length) &&
            !(
              typeof entry === 'object' &&
              !Array.isArray(entry) &&
              !Object.values(entry as object).some((part) => part != null)
            ) &&
            !(key === 'featured' && entry === false) &&
            !(key === 'autoplay' && entry === true) &&
            !(key === 'lettering' && entry === 'style'),
        )
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, entry]) => JSON.stringify(key) + ':' + tidy(entry))
        .join() +
      '}'
    );
  return JSON.stringify(value ?? null);
}
/** The same menu for the owner, whoever wrote it down. */
export const sameMenu = (a: MerchantMenu | null | undefined, b: MerchantMenu | null | undefined) =>
  tidy(a) === tidy(b);

const settingNames = {
  title: ['اسم المنيو', 'Menu name'],
  description: ['وصف المنيو', 'Menu description'],
  layout: ['القالب', 'Template'],
  hero: ['أول الصفحة', 'Top of the page'],
  theme: ['الألوان', 'Colors'],
  lettering: ['الخط', 'Lettering'],
  look: ['تفاصيل الشكل', 'Look details'],
  priceNote: ['توضيح الأسعار', 'What prices include'],
} as const;

/**
 * The edits customers don't see yet, one line each: every item, category or offer added, removed
 * or changed, every reordered list, and every changed setting.
 */
export function menuChanges(
  draft: MerchantMenu,
  live: MerchantMenu | null,
  lang: Language,
): string[] {
  if (!live) return [];
  const ar = lang === 'ar';
  const say = (arabic: string, english: string) => (ar ? arabic : english);
  const quote = (name: string) => (ar ? `«${name}»` : `“${name}”`);
  const to = (before: string, after: string) => `${before} ${ar ? '←' : '→'} ${after}`;
  const lines: string[] = [];
  const moved = (next: { id: string }[], before: { id: string }[]) => {
    const kept = next.filter((entry) => before.some((previous) => previous.id === entry.id));
    const order = before.filter((entry) => next.some((current) => current.id === entry.id));
    return kept.some((entry, index) => entry.id !== order[index]!.id);
  };

  const sections = new Map(live.categories.map((category) => [category.id, category]));
  const sectionName = (category: MerchantMenu['categories'][number] | undefined) =>
    quote((category && menuText(category.name, lang)) || say('من غير اسم', 'no name'));
  for (const category of draft.categories) {
    const previous = sections.get(category.id);
    if (!previous) lines.push(say('قسم جديد: ', 'New category: ') + sectionName(category));
    else if (tidy(previous.name) !== tidy(category.name))
      lines.push(
        say('اسم القسم: ', 'Category name: ') +
          (menuText(previous.name, lang) === menuText(category.name, lang)
            ? sectionName(category)
            : to(sectionName(previous), sectionName(category))),
      );
    if (previous && tidy(previous.hours) !== tidy(category.hours))
      lines.push(say('مواعيد القسم: ', 'Category hours: ') + sectionName(category));
    sections.delete(category.id);
  }
  for (const gone of sections.values())
    lines.push(say('قسم اتشال: ', 'Category removed: ') + sectionName(gone));

  // Items are compared across the menu, so moving one to another category is one change.
  const items = (menu: MerchantMenu) =>
    menu.categories.flatMap((category) => category.items.map((item) => ({ item, category })));
  const old = new Map(items(live).map((entry) => [entry.item.id, entry]));
  for (const { item, category } of items(draft)) {
    const previous = old.get(item.id);
    old.delete(item.id);
    const name = menuText(item.name, lang) || say('صنف من غير اسم', 'Unnamed item');
    if (!previous) {
      lines.push(say('صنف جديد: ', 'New item: ') + `${name}، ${formatPrice(item.price, lang)}`);
      continue;
    }
    const was = previous.item;
    const parts: string[] = [];
    if (tidy(was.name) !== tidy(item.name))
      parts.push(
        menuText(was.name, lang) === menuText(item.name, lang)
          ? say('الاسم التاني', 'the other name')
          : say('كان اسمه ', 'was ') + quote(menuText(was.name, lang)),
      );
    // With sizes, this price is the lowest of them and says little: the sizes line covers it.
    if (was.price !== item.price && !item.sizes?.length)
      parts.push(to(priceInput(was.price), priceInput(item.price)));
    if (was.available !== item.available)
      parts.push(item.available ? say('رجع متاح', 'available again') : say('خلص', 'sold out'));
    if (previous.category.id !== category.id)
      parts.push(say('اتنقل لقسم ', 'moved to ') + sectionName(category));
    if (
      tidy([was.image, was.cutout, was.fit, was.focus]) !==
      tidy([item.image, item.cutout, item.fit, item.focus])
    )
      parts.push(say('الصورة', 'photo'));
    if (tidy(was.description) !== tidy(item.description)) parts.push(say('الوصف', 'description'));
    if (tidy([was.sizes, was.extras, was.groups]) !== tidy([item.sizes, item.extras, item.groups]))
      parts.push(say('الأحجام والاختيارات', 'sizes and choices'));
    if (tidy([was.tags, was.featured]) !== tidy([item.tags, item.featured]))
      parts.push(say('العلامات', 'marks'));
    if (parts.length) lines.push(`${name}: ${parts.join(say('، ', ', '))}`);
    else if (tidy(was) !== tidy(item)) lines.push(name);
  }
  for (const { item } of old.values())
    lines.push(
      say('صنف اتشال: ', 'Item removed: ') +
        (menuText(item.name, lang) || say('من غير اسم', 'no name')),
    );

  if (moved(draft.categories, live.categories))
    lines.push(say('ترتيب الأقسام', 'Order of the categories'));
  for (const category of draft.categories) {
    const previous = live.categories.find((entry) => entry.id === category.id);
    if (previous && moved(category.items, previous.items))
      lines.push(say('ترتيب الأصناف في ', 'Order of the items in ') + sectionName(category));
  }

  const offers = new Map((live.offers ?? []).map((offer) => [offer.id, offer]));
  const offerName = (offer: MenuOffer) => {
    const title = menuText(offer.title, lang);
    return title ? ' ' + quote(title) : '';
  };
  for (const offer of draft.offers ?? []) {
    const previous = offers.get(offer.id);
    if (!previous) lines.push(say('عرض جديد', 'New offer') + offerName(offer));
    else if (tidy(previous) !== tidy(offer))
      lines.push(say('عرض اتعدّل', 'Offer changed') + offerName(offer));
    offers.delete(offer.id);
  }
  for (const gone of offers.values())
    lines.push(say('عرض اتشال', 'Offer removed') + offerName(gone));
  if (moved(draft.offers ?? [], live.offers ?? []))
    lines.push(say('ترتيب العروض', 'Order of the offers'));

  for (const key of Object.keys(settingNames) as (keyof typeof settingNames)[])
    if (tidy({ [key]: draft[key] }) !== tidy({ [key]: live[key] }))
      lines.push(settingNames[key][ar ? 0 : 1]);
  if ((draft.autoplay ?? true) !== (live.autoplay ?? true))
    lines.push(say('حركة العروض', 'Moving offers'));
  return lines;
}

/** How many edits customers don't see yet. */
export const countChanges = (draft: MerchantMenu, live: MerchantMenu | null) =>
  menuChanges(draft, live, 'ar').length;

/** Items that only wait for a name or a price: not mistakes, just work still to do. */
export function unfinishedItems(
  menu: MerchantMenu,
  prices: Record<string, string>,
  problems: MenuProblem[],
) {
  const names = new Set<string>();
  const costs = new Set<string>();
  for (const item of menu.categories.flatMap((category) => category.items)) {
    if (problems.some((entry) => entry.field === `item-${item.id}-name`)) names.add(item.id);
    if (
      !prices[item.id]?.trim() &&
      problems.some((entry) => entry.field === `item-${item.id}-price`)
    )
      costs.add(item.id);
  }
  return {
    count: new Set([...names, ...costs]).size,
    names: names.size > 0,
    prices: costs.size > 0,
    /** Nothing else is wrong. */
    only: names.size + costs.size === problems.length,
  };
}

/**
 * The menu as the server keeps it: an item whose price box is still empty says so, instead of
 * carrying a zero that would read as "free" when the menu is opened again.
 */
export function menuToSave(menu: MerchantMenu, prices: Record<string, string>): MerchantMenu {
  return {
    ...menu,
    categories: menu.categories.map((category) => ({
      ...category,
      items: category.items.map(({ needsPrice: _, ...item }) =>
        !item.sizes?.length && prices[item.id] !== undefined && !prices[item.id]!.trim()
          ? { ...item, needsPrice: true as const }
          : item,
      ),
    })),
  };
}
/** The other way: the saved menu for the editor, with the price boxes that are still empty. */
export function menuToEdit(saved: MerchantMenu): {
  menu: MerchantMenu;
  prices: Record<string, string>;
} {
  const waiting = saved.categories
    .flatMap((category) => category.items)
    .filter((item) => item.needsPrice);
  return {
    menu: waiting.length ? menuToSave(saved, {}) : saved,
    prices: Object.fromEntries(waiting.map((item) => [item.id, ''])),
  };
}

/** What a camera, a phone or an app calls a picture: says nothing about what is in it. */
const cameraWords =
  /^(img|image|images|dsc|dscn|dscf|dcim|pxl|mvimg|vid|photo|photos|pic|picture|screenshot|screen|shot|capture|scan|whatsapp|fb|received|snapchat|instagram|telegram|signal|download|untitled|unnamed|file|camera|at|am|pm|copy|edited|final|new|صورة|صوره|لقطة|شاشة|واتساب|نسخة|من|جديد)$/i;
/**
 * An item's name from its photo's file name when a person wrote it: "لاتيه.jpg" is "لاتيه" and
 * "iced-latte (2).png" is "Iced latte". Camera and app names ("IMG_1234") give nothing.
 */
export function nameFromFile(file: string): string {
  const words = file
    .normalize('NFC')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[_\-–—.,+()[\]{}]+/g, ' ')
    .split(/\s+/)
    .filter((word) => word && !/^[\d٠-٩]+$/.test(word));
  const own = words.filter((word) => !cameraWords.test(word));
  if (!own.length || own.length > 5) return '';
  // "IMG20261228", "a8f3c9d2e1", a UUID: letters and digits mixed by a machine.
  if (
    own.some((word) => /\d/.test(word) && (word.length > 6 || /^(img|dsc|vid|wa|pxl)/i.test(word)))
  )
    return '';
  const name = own.join(' ');
  if ((name.match(/\p{L}/gu) ?? []).length < 2 && !/^[a-z]\d{2}$/i.test(name)) return '';
  return (name[0]!.toUpperCase() + name.slice(1)).slice(0, 100);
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

/** Whether customers see this offer today, will later, or no longer do. */
export const offerState = (offer: MenuOffer, today = localDay()) =>
  offer.endsOn && offer.endsOn < today
    ? 'ended'
    : offer.startsOn && offer.startsOn > today
      ? 'later'
      : 'live';

/**
 * An item the customer put in their order: a size, one list of picked options per choice group
 * (in the item's group order), extras, how many, and an optional note.
 */
export type ListLine = {
  item: string;
  size: number;
  extras: number[];
  count: number;
  choices?: number[][];
  note?: string;
};
export function linePrice(
  item: MenuItem,
  line: Pick<ListLine, 'size' | 'extras'> & Pick<Partial<ListLine>, 'choices'>,
) {
  return (
    (item.sizes?.[line.size]?.price ?? item.price) +
    line.extras.reduce((total, index) => total + (item.extras?.[index]?.price ?? 0), 0) +
    (item.groups ?? []).reduce(
      (total, group, at) =>
        total +
        (line.choices?.[at] ?? []).reduce(
          (sum, index) => sum + (group.options[index]?.price ?? 0),
          0,
        ),
      0,
    )
  );
}
const choiceKey = (line: ListLine) =>
  [
    line.item,
    line.size,
    line.extras.join(),
    (line.choices ?? []).map((c) => c.join()).join('|'),
    line.note?.trim() ?? '',
  ].join('/');
/** The same choice twice is one line with a higher count. */
export function addLine(list: ListLine[], line: ListLine): ListLine[] {
  const key = choiceKey(line);
  const same = list.findIndex((entry) => choiceKey(entry) === key);
  return same < 0
    ? [...list, line]
    : list.map((entry, index) =>
        index === same ? { ...entry, count: Math.min(99, entry.count + line.count) } : entry,
      );
}
/** Whether a saved line still fits the item as the menu now has it. */
export function lineFits(item: MenuItem | undefined, line: ListLine) {
  if (!item?.available || line.count < 1) return false;
  if (item.sizes ? !item.sizes[line.size] : line.size !== 0) return false;
  if (!line.extras.every((extra) => item.extras?.[extra])) return false;
  const groups = item.groups ?? [];
  return groups.every((group, at) => {
    const picked = line.choices?.[at] ?? [];
    return (
      picked.every((index) => group.options[index]) &&
      (!group.required || picked.length > 0) &&
      (group.multiple ? picked.length <= (group.max ?? group.options.length) : picked.length <= 1)
    );
  });
}
/** Anything the customer chose for an item, in words, for the order and the cashier. */
export function lineChoices(item: MenuItem, line: ListLine, lang: Language) {
  return [
    item.sizes?.[line.size],
    ...(item.groups ?? []).flatMap((group, at) =>
      (line.choices?.[at] ?? []).map((index) => group.options[index]),
    ),
    ...line.extras.map((extra) => item.extras?.[extra]),
  ].flatMap((entry) => (entry ? [menuText(entry.name, lang)] : []));
}
/** Something to choose first: a size, a choice group or extras. */
export const hasChoices = (item: MenuItem) =>
  !!(item.sizes?.length || item.extras?.length || item.groups?.length);

/** The first page's sections in the owner's order; any the owner never placed come last, on. */
export function homeSections(menu: MerchantMenu) {
  const placed = menu.look?.sections ?? [];
  return [
    ...placed,
    ...menuSections
      .filter((kind) => !placed.some((entry) => entry.kind === kind))
      .map((kind) => ({ kind, on: true })),
  ];
}
/** Best sellers: the owner's picks, else the items marked as best sellers. Available only. */
export function bestSellers(menu: MerchantMenu) {
  const all = menu.categories.flatMap((category) => category.items);
  const picked = menu.look?.best?.length
    ? menu.look.best.flatMap((id) => all.filter((item) => item.id === id))
    : all.filter((item) => item.tags?.includes('best'));
  return picked.filter((item) => item.available).slice(0, 12);
}

/** "ختم واحد", "ختمين", "3 أختام", "11 ختم" / "1 stamp", "3 stamps". */
export function stampsText(count: number, lang: Language) {
  if (lang === 'en') return count + (count === 1 ? ' stamp' : ' stamps');
  if (count === 1) return 'ختم واحد';
  if (count === 2) return 'ختمين';
  return count + (count <= 10 ? ' أختام' : ' ختم');
}

/** A shop name in at most two lines of similar length, so it can be set large like lettering. */
export function nameLines(name: string): string[] {
  const words = name.trim().split(/\s+/);
  if (words.length < 2) return words;
  let best: string[] = [];
  for (let at = 1; at < words.length; at++) {
    const lines = [words.slice(0, at).join(' '), words.slice(at).join(' ')];
    const longest = (value: string[]) => Math.max(...value.map((line) => line.length));
    if (!best.length || longest(lines) < longest(best)) best = lines;
  }
  return best;
}

/** 30 -> "30 دقيقة", 90 -> "ساعة ونص". */
export function minutesText(minutes: number, lang: Language) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (lang === 'en')
    return [hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(' ');
  const hour =
    hours === 1 ? 'ساعة' : hours === 2 ? 'ساعتين' : `${hours} ${hours > 10 ? 'ساعة' : 'ساعات'}`;
  if (!hours) return `${rest} ${rest > 2 && rest < 11 ? 'دقايق' : 'دقيقة'}`;
  if (!rest) return hour;
  return hour + (rest === 30 ? ' ونص' : rest === 15 ? ' وربع' : ` و${rest} دقيقة`);
}

export const allergenNames: Record<MenuAllergen, { ar: string; en: string }> = {
  gluten: { ar: 'جلوتين (قمح)', en: 'Gluten (wheat)' },
  milk: { ar: 'لبن', en: 'Milk' },
  egg: { ar: 'بيض', en: 'Egg' },
  nuts: { ar: 'مكسرات', en: 'Tree nuts' },
  peanut: { ar: 'فول سوداني', en: 'Peanut' },
  sesame: { ar: 'سمسم', en: 'Sesame' },
  soy: { ar: 'صويا', en: 'Soy' },
  fish: { ar: 'سمك', en: 'Fish' },
  shellfish: { ar: 'جمبري وقشريات', en: 'Shellfish' },
};

/** What the owner says the prices mean, in the customer's words. Unsaid, nothing is claimed. */
export const priceNoteText = (note: MerchantMenu['priceNote'], lang: Language) =>
  note === 'final'
    ? lang === 'ar'
      ? 'الأسعار نهائية، شاملة الضريبة والخدمة.'
      : 'Prices are final, with tax and service included.'
    : note === 'plus'
      ? lang === 'ar'
        ? 'الأسعار بتتضاف عليها الضريبة والخدمة عند الدفع.'
        : 'Tax and service are added when you pay.'
      : undefined;

export type SectionHours = { from: string; to: string };
/** Whether a section shows at this time of the day ("HH:MM"). 22:00 to 02:00 runs past midnight. */
export const hoursOpen = (hours: SectionHours | null | undefined, clock: string) =>
  !hours ||
  hours.from === hours.to ||
  (hours.from < hours.to
    ? clock >= hours.from && clock < hours.to
    : clock >= hours.from || clock < hours.to);
export const clockNow = (now = new Date()) =>
  String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
/** The menu customers can order from now: sections outside their hours are left out. */
export const openSections = (menu: MerchantMenu, clock: string): MerchantMenu =>
  menu.categories.every((category) => hoursOpen(category.hours, clock))
    ? menu
    : {
        ...menu,
        categories: menu.categories.filter((category) => hoursOpen(category.hours, clock)),
      };

/** The table on a menu's QR (?t=12): a short number or name, or nothing when it isn't one. */
export const tableOf = (value: string | null) =>
  value && /^[\p{L}\p{N}][\p{L}\p{N} -]{0,11}$/u.test(value) ? value : undefined;
