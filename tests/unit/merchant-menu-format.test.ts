import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatPrice,
  menuProblems,
  menuText,
  parsePrice,
  priceInput,
  priceProblem,
  sameMenu,
  searchKey,
} from '../../apps/web/src/features/merchant-menu-format.js';
import { merchantMenuSchema } from '../../packages/contracts/src/merchant-menu.js';

test('menu prices are whole piasters, typed in pounds', () => {
  assert.equal(parsePrice('49.50'), 4950);
  assert.equal(parsePrice('49.5'), 4950);
  assert.equal(parsePrice('49,50'), 4950);
  assert.equal(parsePrice('49.'), 4900);
  assert.equal(parsePrice('40'), 4000);
  assert.equal(parsePrice('0.05'), 5);
  assert.equal(parsePrice('0.29'), 29);
  assert.equal(parsePrice('٤٩٫٥٠'), 4950);
  assert.equal(parsePrice('۱۲'), 1200);
  for (const bad of ['', 'abc', '49.505', '-1', '1e3', '1234567'])
    assert.equal(parsePrice(bad), undefined, bad);
  assert.equal(priceInput(4950), '49.50');
  assert.equal(priceInput(4000), '40');
  assert.equal(priceInput(5), '0.05');
});

test('prices show Western digits in both languages, with piasters only when present', () => {
  assert.match(formatPrice(4950, 'ar'), /49\.50/);
  assert.match(formatPrice(4950, 'ar'), /ج\.م/);
  assert.doesNotMatch(formatPrice(4950, 'ar'), /[٠-٩]/);
  assert.match(formatPrice(4950, 'en'), /EGP\s?49\.50/);
  assert.match(formatPrice(4000, 'en'), /EGP\s?40$/);
});

test('content written in one language shows in both', () => {
  assert.equal(menuText({ ar: 'لاتيه', en: '' }, 'en'), 'لاتيه');
  assert.equal(menuText({ ar: '', en: 'Latte' }, 'ar'), 'Latte');
  assert.equal(menuText({ ar: 'لاتيه', en: 'Latte' }, 'en'), 'Latte');
});

test('the menu contract rejects fractional piasters and nameless items', () => {
  const item = {
    id: '00000000-0000-4000-8000-000000000011',
    name: { ar: 'لاتيه', en: '' },
    description: { ar: '', en: '' },
    price: 4950,
    available: true,
  };
  const menu = (price: number, name = item.name) => ({
    title: { ar: 'منيو', en: '' },
    description: { ar: '', en: '' },
    layout: 'list',
    hero: 'compact',
    font: 'modern',
    categories: [
      {
        id: '00000000-0000-4000-8000-000000000010',
        name: { ar: 'مشروبات', en: '' },
        items: [{ ...item, price, name }],
      },
    ],
  });
  assert.equal(merchantMenuSchema.safeParse(menu(4950)).success, true);
  assert.equal(merchantMenuSchema.safeParse(menu(49.5)).success, false);
  assert.equal(merchantMenuSchema.safeParse(menu(4950, { ar: ' ', en: '' })).success, false);
});

test('an empty or unreadable price is a problem, never a silent 0 or the old price', () => {
  assert.equal(parsePrice('٤٥'), 4500);
  assert.equal(parsePrice('٤٥،٥'), 4550);
  assert.equal(priceProblem('٤٥', 'ar'), undefined);
  assert.equal(priceProblem('0', 'en'), undefined);
  assert.match(priceProblem('', 'en')!, /Type 0 if it is free/);
  assert.match(priceProblem('   ', 'ar')!, /اكتب سعر/);
  assert.match(priceProblem('-5', 'en')!, /negative/);
  assert.match(priceProblem('abc', 'en')!, /numbers only/);
  assert.match(priceProblem('49.505', 'en')!, /2 decimals/);
  assert.match(priceProblem('1234567', 'en')!, /too high/);
});

test('menu problems name the exact category and item, in page order', () => {
  const blank = { ar: '', en: '' };
  const latte = '00000000-0000-4000-8000-000000000021';
  const nameless = '00000000-0000-4000-8000-000000000022';
  const menu = {
    title: { ar: 'منيو', en: '' },
    description: blank,
    layout: 'list' as const,
    hero: 'compact' as const,
    font: 'modern' as const,
    categories: [
      {
        id: '00000000-0000-4000-8000-000000000020',
        name: { ar: 'مشروبات', en: '' },
        items: [
          {
            id: latte,
            name: { ar: 'لاتيه', en: '' },
            description: blank,
            price: 4500,
            available: true,
          },
          { id: nameless, name: blank, description: blank, price: 0, available: true },
        ],
      },
    ],
  };
  assert.deepEqual(menuProblems(menu, {}, 'ar'), [
    {
      field: `item-${nameless}-name`,
      message: 'الصنف ده محتاج اسم.',
      summary: 'الصنف رقم 2 في «مشروبات» من غير اسم.',
    },
  ]);
  const problems = menuProblems(menu, { [latte]: '', [nameless]: '10' }, 'ar');
  assert.deepEqual(
    problems.map((problem) => problem.field),
    [`item-${latte}-price`, `item-${nameless}-name`],
  );
  assert.match(problems[0]!.summary, /^«لاتيه» في «مشروبات»: /);
  assert.deepEqual(menuProblems({ ...menu, title: blank, categories: [] }, {}, 'en'), [
    { field: 'title', message: 'Give the menu a name.', summary: 'Give the menu a name.' },
  ]);
});

test('search ignores hamza, taa marbuta, alef maqsura and harakat', () => {
  const finds = (value: string, query: string) => searchKey(value).includes(searchKey(query));
  assert.ok(finds('إسبريسو', 'اسبريسو'));
  assert.ok(finds('كرواسون بالزبدة', 'زبده'));
  assert.ok(finds('شاي بالنعناع مع حلوى', 'حلوي'));
  assert.ok(finds('قَهْوَة', 'قهوه'));
  assert.ok(finds('Flat White', 'flat white'));
  assert.ok(!finds('لاتيه', 'موكا'));
});

test('a trailing space mid-typing is not an unsaved change', () => {
  const base = {
    title: { ar: 'منيو', en: '' },
    description: { ar: '', en: '' },
    layout: 'list' as const,
    hero: 'compact' as const,
    font: 'modern' as const,
    categories: [],
  };
  assert.ok(sameMenu(base, { ...base, title: { ar: 'منيو ', en: '' } }));
  assert.ok(!sameMenu(base, { ...base, title: { ar: 'منيو جديد', en: '' } }));
  assert.ok(!sameMenu(base, null));
});
