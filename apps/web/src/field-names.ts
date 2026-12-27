type Lang = 'ar' | 'en';
export type InvalidField = { path: string; code: string };
/** What each field the server can refuse is called on screen. */
const names: Record<string, [string, string]> = {
  alias: ['الاسم على الكارت', 'Card name'],
  name: ['الاسم', 'Name'],
  displayName: ['الاسم', 'Name'],
  slug: ['رابط التسجيل', 'Enrollment slug'],
  email: ['الإيميل', 'Email'],
  phone: ['رقم الموبايل', 'Mobile number'],
  password: ['كلمة السر', 'Password'],
  contactEmail: ['بريد التواصل', 'Contact email'],
  contactPhone: ['واتساب صاحب المحل', 'Owner WhatsApp number'],
  primaryColor: ['اللون الأساسي', 'Primary color'],
  accentColor: ['اللون الثانوي', 'Accent color'],
  surfaceColor: ['لون الخلفية', 'Surface color'],
  template: ['شكل الكارت', 'Card style'],
  acceptedTerms: ['الموافقة على الشروط', 'Terms acceptance'],
  acceptedTermsHash: ['نسخة الشروط', 'Terms version'],
  programId: ['البرنامج', 'Program'],
  branchId: ['الفرع', 'Branch'],
  quantity: ['عدد الأختام', 'Stamp quantity'],
  'purchaseReference.reference': ['رقم الإيصال', 'Receipt number'],
  'purchaseReference.businessDate': ['تاريخ الشراء', 'Purchase date'],
  code: ['الكود', 'Code'],
  reason: ['السبب', 'Reason'],
  note: ['الملاحظة', 'Note'],
  address: ['العنوان', 'Address'],
  threshold: ['عدد أختام المكافأة', 'Reward threshold'],
  rewardTitle: ['اسم المكافأة', 'Reward title'],
  rewardTerms: ['شروط المكافأة', 'Reward terms'],
  maxPerTx: ['حد الأختام', 'Stamp limit'],
  maxQty: ['حد الأختام', 'Stamp limit'],
  validityDays: ['مدة صلاحية المكافأة', 'Reward validity'],
  'program.name': ['اسم البرنامج', 'Program name'],
  terms: ['شروط التسجيل', 'Enrollment terms'],
  branchIds: ['الفروع', 'Branches'],
  branches: ['بيانات الفروع', 'Branch details'],
  staff: ['بيانات الفريق', 'Team details'],
  price: ['السعر', 'Price'],
  bodyAr: ['الرسالة بالعربي', 'Arabic message'],
  bodyEn: ['الرسالة بالإنجليزي', 'English message'],
};
export const cleanPath = (path: string) => path.replace(/^(data|award)\./, '');
/** The field's name in the person's words, or undefined for one no screen has a name for. */
export function fieldName(path: string, lang: Lang): string | undefined {
  const clean = cleanPath(path);
  const known = names[clean] ?? names[clean.replace(/^(program|setup)\./, '')];
  return known?.[lang === 'ar' ? 0 : 1];
}
/** Turns a validation code into what is actually wrong with the field. */
export function fieldProblem(code: string, ar: boolean, alone = false) {
  // `alone`: shown under the field itself, so it reads as a full sentence.
  const en = (s: string) => (alone ? s[0]!.toUpperCase() + s.slice(1) : s);
  switch (code) {
    case 'too_small':
      return ar ? 'ناقص أو أقصر من المطلوب.' : en('missing or too short.');
    case 'too_big':
      return ar ? 'أطول أو أكبر من المسموح.' : en('too long or too large.');
    case 'invalid_format':
    case 'invalid_string':
      return ar ? 'مكتوب بشكل مش مظبوط.' : en('not in the right format.');
    case 'invalid_type':
    case 'invalid_value':
    case 'invalid_enum_value':
      return ar ? 'لسه متختارش أو متكتبش.' : en('not filled in yet.');
    default:
      return ar ? 'محتاج يتراجع.' : en('needs a second look.');
  }
}
/** One line naming what the server refused, or undefined when none of it has a name. */
export function invalidFieldsText(fields: InvalidField[], lang: Lang): string | undefined {
  const lines = new Map<string, string>();
  for (const field of fields) {
    const name = fieldName(field.path, lang);
    if (name && !lines.has(name)) lines.set(name, fieldProblem(field.code, lang === 'ar'));
  }
  if (!lines.size) return undefined;
  return [...lines].map(([name, problem]) => name + ': ' + problem).join(' ');
}
