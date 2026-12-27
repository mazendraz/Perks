import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  menuChanges,
  menuProblems,
  menuToEdit,
  menuToSave,
  nameFromFile,
  unfinishedItems,
} from '../../apps/web/src/features/merchant-menu-format.js';
import type { MerchantMenu } from '../../packages/contracts/src/merchant-menu.js';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const copy = (ar: string, en = '') => ({ ar, en });
const item = (n: number, name: string, price: number) => ({
  id: id(n),
  name: copy(name),
  description: copy(''),
  price,
  available: true,
});
const live = (): MerchantMenu => ({
  title: copy('منيو'),
  description: copy(''),
  layout: 'photo',
  hero: 'compact',
  categories: [
    {
      id: id(1),
      name: copy('سخن'),
      items: [item(2, 'إسبريسو', 4500), item(3, 'لاتيه', 6500)],
    },
    { id: id(4), name: copy('حلويات'), items: [] },
  ],
});

test('a photo named by a person names its item; a camera or an app does not', () => {
  for (const [file, name] of [
    ['لاتيه.jpg', 'لاتيه'],
    ['iced-latte (2).png', 'Iced latte'],
    ['قهوة_تركي.jpeg', 'قهوة تركي'],
    ['V60.jpg', 'V60'],
    ['photo latte.webp', 'Latte'],
    ['كابتشينو نسخة.jpg', 'كابتشينو'],
  ] as const)
    assert.equal(nameFromFile(file), name, file);
  for (const file of [
    'IMG_1234.HEIC',
    'IMG20261228101522.jpg',
    'DSC00012.JPG',
    'PXL_20261228_101522123.jpg',
    'WhatsApp Image 2026-12-28 at 10.15.22 PM.jpeg',
    'IMG-20261228-WA0007.jpg',
    'Screenshot 2026-12-28.png',
    '20261228_101522.jpg',
    'a8f3c9d2e1b7.png',
    '3f2504e0-4f89-41d3-9a0c-0305e82c3301.jpg',
    'close-up-of-a-hot-latte-coffee-on-a-table-123456.jpg',
    'image.png',
    'صورة 12.jpg',
    '.jpg',
  ])
    assert.equal(nameFromFile(file), '', file);
});

test('the summary before publishing says what changes, old before new', () => {
  const draft = live();
  draft.categories[0]!.items[0]!.price = 4600;
  draft.categories[0]!.items[1]!.available = false;
  assert.deepEqual(menuChanges(draft, live(), 'ar'), ['إسبريسو: 45 ← 46', 'لاتيه: خلص']);
  assert.deepEqual(menuChanges(draft, live(), 'en'), ['إسبريسو: 45 → 46', 'لاتيه: sold out']);

  const more = live();
  more.categories[1]!.items.push(...more.categories[0]!.items.splice(1, 1));
  more.categories[1]!.items.push(item(5, 'كوكيز', 3500));
  more.categories[0]!.name.ar = 'قهوة';
  more.layout = 'price';
  const lines = menuChanges(more, live(), 'ar');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'اسم القسم: «سخن» ← «قهوة»');
  assert.equal(lines[1], 'لاتيه: اتنقل لقسم «حلويات»');
  assert.match(lines[2]!, /^صنف جديد: كوكيز، 35/);
  assert.equal(lines[3], 'القالب');

  const less = live();
  less.categories[0]!.items.pop();
  assert.deepEqual(menuChanges(less, live(), 'ar'), ['صنف اتشال: لاتيه']);
  assert.deepEqual(menuChanges(live(), live(), 'ar'), []);
  assert.deepEqual(menuChanges(live(), null, 'ar'), []);
});

test('photos waiting for a name and a price are counted as items, not as mistakes', () => {
  const menu = live();
  menu.categories[1]!.items.push(item(6, '', 0), item(7, '', 0));
  const count = (prices: Record<string, string>) =>
    unfinishedItems(menu, prices, menuProblems(menu, prices, 'ar'));
  assert.deepEqual(count({ [id(6)]: '', [id(7)]: '' }), {
    count: 2,
    names: true,
    prices: true,
    only: true,
  });
  // A price that can't be read is a mistake: the calm line gives way to the real reason.
  assert.equal(count({ [id(6)]: '', [id(7)]: 'abc' }).only, false);
  assert.deepEqual(count({}), { count: 2, names: true, prices: false, only: true });
});

test('an empty price box is saved as missing, not as free, and opens empty again', () => {
  const item = (id: string, extra = {}) => ({
    id,
    name: { ar: id, en: '' },
    description: { ar: '', en: '' },
    price: 0,
    available: true,
    ...extra,
  });
  const size = (ar: string) => ({ name: { ar, en: '' }, price: 100 });
  const menu = {
    title: { ar: 'منيو', en: '' },
    description: { ar: '', en: '' },
    layout: 'photo' as const,
    hero: 'centered' as const,
    categories: [
      {
        id: 'c',
        name: { ar: 'قهوة', en: '' },
        items: [item('empty'), item('free'), item('sized', { sizes: [size('ص'), size('ك')] })],
      },
    ],
  };
  const kept = menuToSave(menu, { empty: '', sized: '' });
  assert.deepEqual(
    kept.categories[0]!.items.map((entry) => entry.needsPrice),
    [true, undefined, undefined],
  );
  const opened = menuToEdit(kept);
  assert.deepEqual(opened.prices, { empty: '' });
  assert.deepEqual(opened.menu, menu);
});
