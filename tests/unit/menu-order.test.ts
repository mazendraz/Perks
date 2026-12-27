import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linePrice } from '../../apps/web/src/features/merchant-menu-format.js';
import {
  menuOrderInput,
  menuOrderNext,
  menuOrderPayable,
  menuOrderSteps,
  priceMenuOrder,
} from '../../packages/contracts/src/menu-order.js';
import type { MenuItem, MerchantMenu } from '../../packages/contracts/src/merchant-menu.js';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const blank = { ar: '', en: '' };
const latte: MenuItem = {
  id: id(1),
  name: { ar: 'لاتيه', en: 'Latte' },
  description: blank,
  price: 5000,
  available: true,
  sizes: [
    { name: { ar: 'وسط', en: 'Regular' }, price: 5000 },
    { name: { ar: 'كبير', en: 'Large' }, price: 6000 },
  ],
  groups: [
    {
      id: id(2),
      name: { ar: 'اللبن', en: 'Milk' },
      multiple: false,
      required: true,
      options: [
        { name: { ar: 'عادي', en: 'Whole' }, price: 0 },
        { name: { ar: 'شوفان', en: 'Oat' }, price: 1500 },
      ],
    },
    {
      id: id(3),
      name: { ar: 'صوص', en: 'Sauce' },
      multiple: true,
      required: false,
      max: 2,
      options: [
        { name: { ar: 'كراميل', en: 'Caramel' }, price: 500 },
        { name: { ar: 'بندق', en: 'Hazelnut' }, price: 500 },
        { name: { ar: 'فانيليا', en: 'Vanilla' }, price: 500 },
      ],
    },
  ],
  extras: [{ name: { ar: 'شوت', en: 'Shot' }, price: 1000 }],
};
const water: MenuItem = {
  id: id(4),
  name: { ar: 'مياه', en: 'Water' },
  description: blank,
  price: 1000,
  available: true,
};
const menu: MerchantMenu = {
  layout: 'photo',
  hero: 'compact',
  title: { ar: 'منيو', en: '' },
  description: blank,
  categories: [{ id: id(10), name: { ar: 'قهوة', en: 'Coffee' }, items: [latte, water] }],
};

test('an order is priced from the live menu, the same way the customer saw it', () => {
  const line = { item: latte.id, size: 1, extras: [0], count: 2, choices: [[1], [0, 2]] };
  const priced = priceMenuOrder(menu, [line, { item: water.id, size: 0, extras: [], count: 3 }]);
  assert.ok(priced);
  assert.equal(priced.lines[0]!.unit, linePrice(latte, line));
  assert.equal(priced.lines[0]!.unit, 6000 + 1500 + 500 + 500 + 1000);
  assert.deepEqual(
    priced.lines[0]!.choices.map((c) => c.en),
    ['Large', 'Oat', 'Caramel', 'Vanilla', 'Shot'],
  );
  assert.equal(priced.total, 9500 * 2 + 1000 * 3);
  assert.equal(priced.count, 5);
});

test('a line that no longer fits the menu stops the whole order', () => {
  const ok = { item: latte.id, size: 0, extras: [], count: 1, choices: [[0]] };
  assert.ok(priceMenuOrder(menu, [ok]));
  // Required milk missing.
  assert.equal(priceMenuOrder(menu, [{ ...ok, choices: [] }]), null);
  // Size that does not exist; a size on an item without sizes.
  assert.equal(priceMenuOrder(menu, [{ ...ok, size: 4 }]), null);
  assert.equal(priceMenuOrder(menu, [{ item: water.id, size: 1, extras: [], count: 1 }]), null);
  // Too many sauces, the same sauce twice, an extra twice.
  assert.equal(priceMenuOrder(menu, [{ ...ok, choices: [[0], [0, 1, 2]] }]), null);
  assert.equal(priceMenuOrder(menu, [{ ...ok, choices: [[0], [1, 1]] }]), null);
  assert.equal(priceMenuOrder(menu, [{ ...ok, extras: [0, 0] }]), null);
  // An item taken off or sold out.
  assert.equal(priceMenuOrder(menu, [{ ...ok, item: id(99) }]), null);
  const soldOut: MerchantMenu = {
    ...menu,
    categories: [{ ...menu.categories[0]!, items: [{ ...latte, available: false }] }],
  };
  assert.equal(priceMenuOrder(soldOut, [ok]), null);
});

test('the phone sends choices only, never prices', () => {
  const base = {
    visitor: id(20),
    key: id(21),
    label: '4',
    lines: [{ item: water.id, size: 0, extras: [], count: 1 }],
  };
  assert.ok(menuOrderInput.safeParse(base).success);
  assert.equal(menuOrderInput.safeParse({ ...base, label: ' ' }).success, false);
  assert.equal(
    menuOrderInput.safeParse({ ...base, lines: [{ ...base.lines[0], price: 1 }] }).success,
    false,
  );
  // The total the customer saw travels only to be compared; the server prices the order itself
  // (a different live total stops it, see tests/integration/menu-orders.test.ts).
  assert.ok(menuOrderInput.safeParse({ ...base, total: 1 }).success);
  assert.equal(menuOrderInput.safeParse({ ...base, total: 1.5 }).success, false);
  assert.equal(menuOrderInput.safeParse({ ...base, total: -1 }).success, false);
  assert.equal(menuOrderInput.safeParse({ ...base, lines: [] }).success, false);
});

test('an order moves forward only', () => {
  assert.deepEqual(menuOrderNext.new, ['accepted', 'rejected']);
  assert.deepEqual(menuOrderNext.completed, []);
  assert.ok(!menuOrderNext.ready.includes('new'));
});

test('hand-over needs the payment, and a paid order is no longer rejected', () => {
  assert.deepEqual(menuOrderSteps({ status: 'accepted', paid: false }), ['ready', 'rejected']);
  assert.deepEqual(menuOrderSteps({ status: 'accepted', paid: true }), ['ready', 'completed']);
  assert.deepEqual(menuOrderSteps({ status: 'ready', paid: false }), []);
  assert.deepEqual(menuOrderSteps({ status: 'ready', paid: true }), ['completed']);
  assert.deepEqual(menuOrderSteps({ status: 'new', paid: true }), ['accepted']);
  assert.equal(menuOrderPayable({ status: 'new', paid: false }), true);
  assert.equal(menuOrderPayable({ status: 'ready', paid: true }), false);
  assert.equal(menuOrderPayable({ status: 'rejected', paid: false }), false);
  assert.equal(menuOrderPayable({ status: 'completed', paid: false }), false);
});
