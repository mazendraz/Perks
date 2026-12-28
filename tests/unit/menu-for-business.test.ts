import assert from 'node:assert/strict';
import { test } from 'node:test';
import { menuPage, sharePicture } from '../../apps/api/src/menu-page.js';
import { sawnOff } from '../../apps/web/src/features/menu/menu-image.js';
import {
  hoursOpen,
  minutesText,
  openSections,
  priceNoteText,
  tableOf,
} from '../../apps/web/src/features/merchant-menu-format.js';
import {
  merchantMenuSchema,
  type MerchantMenu,
  type PublicMerchantMenu,
} from '../../packages/contracts/src/merchant-menu.js';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const blank = { ar: '', en: '' };
const item = (n: number, more = {}) => ({
  id: id(n),
  name: { ar: 'صنف ' + n, en: '' },
  description: blank,
  price: 5000,
  available: true,
  ...more,
});
const menu = (more: Partial<MerchantMenu> = {}): MerchantMenu => ({
  layout: 'photo',
  hero: 'compact',
  title: { ar: 'منيو', en: '' },
  description: blank,
  categories: [{ id: id(100), name: { ar: 'قهوة', en: '' }, items: [item(1), item(2)] }],
  ...more,
});

test('a section shows in its hours only, and hours may run past midnight', () => {
  assert.ok(hoursOpen(undefined, '03:00'));
  assert.ok(hoursOpen({ from: '08:00', to: '12:00' }, '08:00'));
  assert.ok(!hoursOpen({ from: '08:00', to: '12:00' }, '12:00'));
  assert.ok(hoursOpen({ from: '22:00', to: '02:00' }, '23:30'));
  assert.ok(hoursOpen({ from: '22:00', to: '02:00' }, '01:59'));
  assert.ok(!hoursOpen({ from: '22:00', to: '02:00' }, '15:00'));
  const whole = menu();
  assert.equal(openSections(whole, '10:00'), whole);
  const timed = menu({
    categories: [
      ...whole.categories,
      { id: id(101), name: blank, hours: { from: '08:00', to: '12:00' }, items: [item(3)] },
    ],
  });
  assert.equal(openSections(timed, '09:00').categories.length, 2);
  assert.equal(openSections(timed, '13:00').categories.length, 1);
});

test('the table in a QR link is a short number or name, never a sentence or markup', () => {
  assert.equal(tableOf('12'), '12');
  assert.equal(tableOf('تراس 3'), 'تراس 3');
  for (const bad of [null, '', '<b>1</b>', 'https://x.y', 'a table with a long name'])
    assert.equal(tableOf(bad), undefined);
});

test('service time reads naturally', () => {
  assert.equal(minutesText(5, 'ar'), '5 دقايق');
  assert.equal(minutesText(45, 'ar'), '45 دقيقة');
  assert.equal(minutesText(60, 'ar'), 'ساعة');
  assert.equal(minutesText(90, 'ar'), 'ساعة ونص');
  assert.equal(minutesText(135, 'ar'), 'ساعتين وربع');
  assert.equal(minutesText(90, 'en'), '1 h 30 min');
});

test('a product cut by the edge of its photo is told from a whole one', () => {
  const soft = Array.from({ length: 100 }, () => 60);
  const cut = soft.map((alpha, at) => (at > 40 && at < 60 ? 255 : alpha));
  const touch = soft.map((alpha, at) => (at > 48 && at < 53 ? 255 : alpha));
  assert.equal(sawnOff([soft, soft, soft, soft]), false);
  assert.equal(sawnOff([soft, touch, soft, soft]), false, 'a round cup may touch the edge');
  assert.equal(sawnOff([soft, soft, cut, soft]), true);
});

test('the new menu settings are saved, checked, and optional', () => {
  assert.ok(merchantMenuSchema.safeParse(menu()).success);
  assert.equal(priceNoteText(undefined, 'ar'), undefined, 'nothing is claimed unasked');
  const full = menu({ priceNote: 'final', look: { character: 'bold', folded: true } });
  full.categories[0]!.hours = { from: '08:00', to: '12:00' };
  Object.assign(full.categories[0]!.items[0]!, {
    minutes: 45,
    calories: 220,
    allergens: ['milk', 'nuts'],
  });
  assert.deepEqual(merchantMenuSchema.parse(full), full);
  const refused = (change: (value: MerchantMenu) => void) => {
    const value = structuredClone(full);
    change(value);
    return !merchantMenuSchema.safeParse(value).success;
  };
  assert.ok(refused((value) => (value.categories[0]!.hours = { from: '8am', to: '12:00' })));
  assert.ok(refused((value) => (value.categories[0]!.items[0]!.minutes = -5)));
  assert.ok(refused((value) => (value.categories[0]!.items[0]!.calories = 1.5)));
  assert.ok(
    refused((value) => (value.categories[0]!.items[0]!.allergens = ['dust'] as unknown as [])),
  );
});

const shell = '<html><head>\n    <title>Perks</title>\n  </head><body></body></html>';
const shared = (name: string, value = menu()) =>
  ({ menu: value, merchant: { name } }) as unknown as PublicMerchantMenu;

test('a shared menu link carries the shop’s name, a line and a picture', () => {
  const page = menuPage(shell, shared('بُن وحكاية'), {
    origin: 'https://perks.test',
    code: 'a'.repeat(32),
  });
  assert.match(page, /<title>بُن وحكاية · المنيو<\/title>/);
  assert.match(page, /og:description" content="شوف الأصناف والأسعار: قهوة"/);
  assert.match(
    page,
    /og:image" content="https:\/\/perks\.test\/api\/v1\/public\/menus\/a{32}\/share\.jpg"/,
  );
});

test('a shop name can never become markup in the page', () => {
  const page = menuPage(shell, shared('"><script>alert(1)</script> $& $\''), {
    origin: 'https://perks.test',
    code: 'a'.repeat(32),
  });
  assert.ok(!page.includes('<script>'));
  assert.ok(page.includes("$&amp; $'"));
  assert.equal(page.match(/<\/head>/g)?.length, 1);
});

test('the shared picture: an offer, then the best seller, then any photo, never a sold-out one', () => {
  const items = [
    item(1, { image: id(51), available: false }),
    item(2, { image: id(52) }),
    item(3, { image: id(53), cutout: id(63), tags: ['best'] }),
  ];
  const value = menu({ categories: [{ id: id(100), name: blank, items }] });
  assert.equal(sharePicture(shared('x', value)), id(63));
  value.categories[0]!.items.pop();
  assert.equal(sharePicture(shared('x', value)), id(52));
  assert.equal(sharePicture(shared('x')), null);
});
