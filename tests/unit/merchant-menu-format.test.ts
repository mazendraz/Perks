import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  formatPrice,
  menuText,
  parsePrice,
  priceInput,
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
