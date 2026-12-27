import { fieldMessage, lettersNeeded, markInvalid, revealField } from './form-messages.js';

/*
 * What the server says is wrong with a form, shown on the field itself: the page moves to the box,
 * marks it, and writes the reason under it. A general message is only for what has no box to show.
 */
export interface FieldProblem {
  path: string;
  code: string;
  /** The smallest or largest value allowed, and what it counts. */
  limit?: number;
  of?: string;
}

const labels: Record<string, [string, string]> = {
  alias: ['الاسم على الكارت', 'Card name'],
  name: ['الاسم', 'Name'],
  displayName: ['الاسم', 'Name'],
  phone: ['رقم الموبايل', 'Mobile number'],
  email: ['الإيميل', 'Email'],
  password: ['الباسورد', 'Password'],
  slug: ['رابط التسجيل', 'Enrollment slug'],
  contactEmail: ['بريد التواصل', 'Contact email'],
  acceptedTerms: ['الموافقة على الشروط', 'Terms acceptance'],
  acceptedTermsHash: ['نسخة الشروط', 'Terms version'],
  programId: ['البرنامج', 'Program'],
  quantity: ['عدد الأختام', 'Stamp quantity'],
  'purchaseReference.reference': ['رقم الإيصال', 'Receipt number'],
  'purchaseReference.businessDate': ['تاريخ الشراء', 'Purchase date'],
  code: ['كود المطابقة', 'Matching code'],
  reason: ['السبب', 'Reason'],
  'program.threshold': ['عدد أختام المكافأة', 'Reward threshold'],
  'program.rewardTitle': ['اسم المكافأة', 'Reward title'],
  'program.rewardTerms': ['شروط المكافأة', 'Reward terms'],
  'program.name': ['اسم البرنامج', 'Program name'],
  'program.maxPerTx': ['حد الأختام', 'Stamp limit'],
  'program.validityDays': ['مدة صلاحية المكافأة', 'Reward validity'],
  'setup.branchName': ['اسم الفرع', 'Branch name'],
  'setup.rewardTitle': ['المكافأة', 'Reward'],
  'setup.threshold': ['عدد الأختام للمكافأة', 'Stamps for the reward'],
  terms: ['شروط التسجيل', 'Enrollment terms'],
  contactPhone: ['واتساب صاحب المحل', 'Owner WhatsApp number'],
  primaryColor: ['اللون الأساسي', 'Primary color'],
  accentColor: ['اللون الثانوي', 'Accent color'],
  surfaceColor: ['لون الخلفية', 'Surface color'],
  template: ['شكل الكارت', 'Card style'],
  branchId: ['الفرع', 'Branch'],
  note: ['الملاحظة', 'Note'],
  address: ['العنوان', 'Address'],
  threshold: ['عدد أختام المكافأة', 'Reward threshold'],
  rewardTitle: ['اسم المكافأة', 'Reward title'],
  rewardTerms: ['شروط المكافأة', 'Reward terms'],
  maxPerTx: ['حد الأختام', 'Stamp limit'],
  maxQty: ['حد الأختام', 'Stamp limit'],
  validityDays: ['مدة صلاحية المكافأة', 'Reward validity'],
  branchIds: ['الفروع', 'Branches'],
  price: ['السعر', 'Price'],
  bodyAr: ['الرسالة بالعربي', 'Arabic message'],
  bodyEn: ['الرسالة بالإنجليزي', 'English message'],
  branches: ['بيانات الفروع', 'Branch details'],
  staff: ['بيانات الفريق', 'Team details'],
};
const details: Record<string, [string, string]> = {
  name: ['الاسم', 'Name'],
  location: ['المكان', 'Location'],
  email: ['البريد', 'Email'],
  role: ['الدور', 'Role'],
  maxQty: ['حد الأختام', 'Stamp limit'],
  branchIndexes: ['الفروع المسموحة', 'Allowed branches'],
};
export const fieldPath = (field: FieldProblem) => field.path.replace(/^(?:data|award)\./, '');

/** The field's name as people know it, or null when there is none to show. */
export function fieldLabel(field: FieldProblem, ar: boolean): string | null {
  const path = fieldPath(field),
    at = ar ? 0 : 1,
    row = /^(branches|staff)\.(\d+)(?:\.(\w+))?/.exec(path);
  const known = labels[path] ?? labels[path.replace(/^(program|setup)\./, '')];
  if (known) return known[at];
  if (!row) return null;
  const kind = row[1] === 'branches' ? ['الفرع', 'Branch'] : ['عضو الفريق', 'Staff member'],
    detail = details[row[3] ?? '']?.[at];
  return `${kind[at]} ${Number(row[2]) + 1}${detail ? ': ' + detail : ''}`;
}

/** What is wrong with the field and how to fix it, as one short sentence. */
export function problemText({ code, limit, of }: FieldProblem, ar: boolean, empty = false): string {
  if (empty) return ar ? 'الخانة دي مطلوبة.' : 'This field is required.';
  switch (code) {
    case 'too_small':
      if (limit !== undefined && of === 'string' && limit > 1)
        return ar ? lettersNeeded(limit) : `Use at least ${limit} characters.`;
      if (limit !== undefined && of === 'number')
        return ar ? `أقل رقم مسموح ${limit}.` : `The smallest allowed number is ${limit}.`;
      return ar ? 'ناقص أو أقصر من المطلوب.' : 'Missing or too short.';
    case 'too_big':
      if (limit !== undefined && of === 'string')
        return ar ? `أقصى طول ${limit} حرف.` : `Use ${limit} characters at most.`;
      if (limit !== undefined && of === 'number')
        return ar ? `أكبر رقم مسموح ${limit}.` : `The largest allowed number is ${limit}.`;
      return ar ? 'أطول أو أكبر من المسموح.' : 'Too long or too large.';
    case 'invalid_format':
      if (of === 'email')
        return ar
          ? 'اكتب إيميل صحيح، زي name@gmail.com'
          : 'Enter a valid email, like name@gmail.com';
      return ar ? 'مكتوب بشكل مش مظبوط.' : 'Not in the right format.';
    case 'invalid_type':
    case 'invalid_value':
      return ar ? 'لسه متختارش أو متكتبش.' : 'Not filled in yet.';
    default:
      return ar ? 'محتاج يتراجع.' : 'Needs a second look.';
  }
}

/** For problems with no box on the page: which value it is, never "look for the red one". */
export const unplacedText = (fields: FieldProblem[], ar: boolean) =>
  fields
    .map((field) => {
      const label = fieldLabel(field, ar);
      return label && label + ': ' + problemText(field, ar);
    })
    .filter(Boolean)
    .join(' ');

type Input = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const at = (body: unknown, path: string) =>
  path
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined,
      body,
    );

/**
 * The box a problem belongs to: by its name, else by what was sent from it. A value is only
 * trusted when a single box holds it, so the wrong field is never blamed.
 */
function boxFor(field: FieldProblem, body: unknown, root: ParentNode): Input | null {
  const path = fieldPath(field),
    named =
      document.querySelector<Input>(`[name="${CSS.escape(path)}"]`) ??
      document.querySelector<Input>(`[name^="${CSS.escape(path)}."]`);
  if (named) return named;
  const sent = at(body, field.path);
  if (typeof sent !== 'string' && typeof sent !== 'number') return null;
  const same = [...root.querySelectorAll<Input>('input, textarea, select')].filter(
    (box) =>
      !['hidden', 'checkbox', 'radio', 'file', 'color'].includes(box.type) &&
      box.getClientRects().length > 0 &&
      (typeof sent === 'number'
        ? box.value.trim() !== '' && Number(box.value) === sent
        : box.value.trim() === sent.trim()),
  );
  return same.length === 1 ? same[0]! : null;
}

/** Marks every problem that has a box and goes to the first one; returns the ones without. */
export function showProblems(
  fields: FieldProblem[],
  { body, root = document, go = true }: { body?: unknown; root?: ParentNode; go?: boolean } = {},
): FieldProblem[] {
  const ar = document.documentElement.lang !== 'en';
  let first: Input | undefined;
  const left = fields.filter((field) => {
    const box = boxFor(field, body, root);
    if (!box) return true;
    const own = 'validity' in box && !box.validity.valid ? fieldMessage(box, ar) : '';
    markInvalid(box, own || problemText(field, ar, 'value' in box && !box.value.trim()));
    if (!first || box.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING)
      first = box;
    return false;
  });
  if (first && go) revealField(first);
  return left;
}
