export function resolveLanguage(saved: string | null, primary: string): 'ar' | 'en' {
  if (saved === 'ar' || saved === 'en') return saved;
  return primary.toLowerCase().startsWith('ar') ? 'ar' : 'en';
}
/** Keeps the language picked on this phone, for the menu, the card and the dashboard alike. */
export function keepLanguage(lang: 'ar' | 'en') {
  try {
    localStorage.setItem('nuqta-language', lang);
  } catch {
    /* Kept for this page only. */
  }
}
/** Takes ?lang= out of the address once it is kept, so a reload follows a later choice. */
export function dropLanguageParam() {
  const url = new URL(location.href);
  if (!url.searchParams.has('lang')) return;
  url.searchParams.delete('lang');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
}
export function savedLanguage(): 'ar' | 'en' | undefined {
  try {
    const saved = localStorage.getItem('nuqta-language');
    return saved === 'ar' || saved === 'en' ? saved : undefined;
  } catch {
    return undefined;
  }
}
export function initialLanguage(): 'ar' | 'en' {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('nuqta-language');
  } catch {
    /* Device language still works without storage. */
  }
  return resolveLanguage(saved, navigator.languages?.[0] || navigator.language || 'en');
}
/**
 * The locale for dates and numbers. Arabic uses Western digits (0-9), as phones in Egypt do,
 * so numbers never mix two digit styles and render in every font.
 */
export function intlLocale(lang: string): string {
  return lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en';
}

/** Arabic noun forms for counts: [singular, dual, plural (3–10)]. */
export const AR_NOUNS = {
  edit: ['تعديل', 'تعديلين', 'تعديلات'],
  day: ['يوم', 'يومين', 'أيام'],
  month: ['شهر', 'شهرين', 'شهور'],
  minute: ['دقيقة', 'دقيقتين', 'دقايق'],
  branch: ['فرع', 'فرعين', 'فروع'],
  customer: ['عميل', 'عميلين', 'عملاء'],
  stamp: ['ختم', 'ختمين', 'أختام'],
  message: ['رسالة', 'رسالتين', 'رسايل'],
  shop: ['محل', 'محلين', 'محلات'],
  visit: ['زيارة', 'زيارتين', 'زيارات'],
  reward: ['مكافأة', 'مكافأتين', 'مكافآت'],
  item: ['صنف', 'صنفين', 'أصناف'],
  section: ['قسم', 'قسمين', 'أقسام'],
  visitor: ['زائر', 'زائرين', 'زوار'],
  order: ['طلب', 'طلبين', 'طلبات'],
  request: ['طلب', 'طلبين', 'طلبات'],
} as const satisfies Record<string, readonly [string, string, string]>;
export type ArNoun = keyof typeof AR_NOUNS;

/**
 * A number with its Arabic noun: "1 يوم", "يومين", "3 أيام", "11 يوم", "103 أيام".
 * `shown` is how the number is printed (e.g. already formatted "1,250"); it defaults to the number.
 */
export function arCount(n: number, noun: ArNoun, shown: string | number = n): string {
  const [one, two, few] = AR_NOUNS[noun];
  const rest = Math.abs(n) % 100;
  if (n === 2) return two;
  return shown + ' ' + (rest >= 3 && rest <= 10 ? few : one);
}

/** Fills "{key}" and, in Arabic copy, "{key:noun}" (a count with the right noun form). */
export function fillCount(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)(?::(\w+))?\}/g, (_, key: string, noun?: string) => {
    const value = values[key] ?? '';
    if (!noun || !(noun in AR_NOUNS)) return String(value);
    const n = typeof value === 'number' ? value : Number(String(value).replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? arCount(n, noun as ArNoun, value) : String(value);
  });
}
