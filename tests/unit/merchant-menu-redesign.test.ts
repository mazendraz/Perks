import assert from 'node:assert/strict';
import { test } from 'node:test';
import { photoSurface } from '../../apps/web/src/features/menu/menu-image.js';
import {
  lookStyle,
  menuPresets,
  withTemplate,
} from '../../apps/web/src/features/menu/menu-theme.js';
import { sampleCategories, sampleKinds } from '../../apps/web/src/features/menu/menu-sample.js';
import {
  addLine,
  bestSellers,
  hasChoices,
  homeSections,
  lineChoices,
  lineFits,
  linePrice,
  sameMenu,
} from '../../apps/web/src/features/merchant-menu-format.js';
import {
  menuImageIds,
  merchantMenuSchema,
  type MenuItem,
  type MerchantMenu,
} from '../../packages/contracts/src/merchant-menu.js';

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
const menu = (more: Partial<MerchantMenu> = {}): MerchantMenu => ({
  layout: 'photo',
  hero: 'compact',
  title: { ar: 'منيو', en: '' },
  description: blank,
  categories: [{ id: id(10), name: { ar: 'قهوة', en: 'Coffee' }, items: [latte] }],
  ...more,
});

test('choices add their prices: size, then each choice group, then extras', () => {
  const line = { item: latte.id, size: 1, extras: [0], count: 1, choices: [[1], [0, 2]] };
  assert.equal(linePrice(latte, line), 6000 + 1500 + 500 + 500 + 1000);
  assert.deepEqual(lineChoices(latte, line, 'en'), ['Large', 'Oat', 'Caramel', 'Vanilla', 'Shot']);
  assert.equal(hasChoices(latte), true);
  assert.equal(
    hasChoices({ ...latte, sizes: undefined, groups: undefined, extras: undefined }),
    false,
  );
});

test('the same choice twice counts up; another choice or note is its own line', () => {
  const one = { item: latte.id, size: 0, extras: [], count: 1, choices: [[0], []] };
  let list = addLine([], one);
  list = addLine(list, { ...one, count: 2 });
  assert.equal(list.length, 1);
  assert.equal(list[0]!.count, 3);
  list = addLine(list, { ...one, choices: [[1], []] });
  list = addLine(list, { ...one, note: 'no sugar' });
  assert.equal(list.length, 3);
});

test('a saved order line must still fit the item: required choices, limits, sold out', () => {
  const line = { item: latte.id, size: 0, extras: [], count: 1, choices: [[0], [0, 1]] };
  assert.equal(lineFits(latte, line), true);
  assert.equal(lineFits(latte, { ...line, choices: [[], []] }), false, 'milk is required');
  assert.equal(lineFits(latte, { ...line, choices: [[0], [0, 1, 2]] }), false, 'at most 2 sauces');
  assert.equal(lineFits(latte, { ...line, choices: [[0, 1], []] }), false, 'one milk only');
  assert.equal(lineFits({ ...latte, available: false }, line), false);
  assert.equal(lineFits(undefined, line), false);
});

test('first-page sections keep the owner order; any never placed come last, on', () => {
  assert.deepEqual(
    homeSections(menu()).map((entry) => entry.kind),
    ['offers', 'best', 'categories', 'loyalty'],
  );
  const placed = homeSections(
    menu({
      look: {
        sections: [
          { kind: 'loyalty', on: false },
          { kind: 'best', on: true },
        ],
      },
    }),
  );
  assert.deepEqual(
    placed.map((entry) => [entry.kind, entry.on]),
    [
      ['loyalty', false],
      ['best', true],
      ['offers', true],
      ['categories', true],
    ],
  );
});

test('best sellers: the owner’s picks, else the marked items, never sold-out ones', () => {
  const marked = { ...latte, id: id(4), tags: ['best' as const] };
  const gone = { ...latte, id: id(5), tags: ['best' as const], available: false };
  const base = menu({
    categories: [{ id: id(10), name: { ar: 'قهوة', en: '' }, items: [latte, marked, gone] }],
  });
  assert.deepEqual(
    bestSellers(base).map((item) => item.id),
    [id(4)],
  );
  assert.deepEqual(
    bestSellers({ ...base, look: { best: [id(1), id(5)] } }).map((item) => item.id),
    [id(1)],
  );
});

test('a photo on one even background is a studio shot; a photograph with a scene is not', () => {
  const size = 32;
  const plain = new Uint8ClampedArray(size * size * 4);
  for (let at = 0; at < plain.length; at += 4) plain.set([246, 244, 240, 255], at);
  // The product in the middle doesn't matter.
  for (let y = 10; y < 22; y++)
    for (let x = 10; x < 22; x++) plain.set([90, 50, 30, 255], (y * size + x) * 4);
  assert.equal(photoSurface(plain, size), '#f6f4f0');
  const scene = new Uint8ClampedArray(size * size * 4);
  for (let at = 0; at < scene.length; at += 4)
    scene.set([(at * 37) % 255, (at * 11) % 255, (at * 5) % 255, 255], at);
  assert.equal(photoSurface(scene, size), null);
});

test('menus saved before the redesign still load, and new settings are checked', () => {
  assert.equal(merchantMenuSchema.safeParse(menu()).success, true);
  const full = menu({
    look: {
      start: 'home',
      sections: [{ kind: 'best', on: true }],
      hero: 'image',
      heroImage: id(20),
      fit: 'auto',
      ratio: 'portrait',
      radius: 'round',
      density: 'compact',
      customize: 'steps',
      notes: true,
    },
    offers: [{ id: id(30), image: id(31), title: blank, subtitle: blank, item: latte.id }],
  });
  assert.equal(merchantMenuSchema.safeParse(full).success, true);
  assert.ok(menuImageIds(full).includes(id(20)), 'the first-page picture is checked as the shop’s');
  assert.equal(
    merchantMenuSchema.safeParse(menu({ look: { ratio: 'wide' as never } })).success,
    false,
  );
  const lonely = {
    ...latte,
    groups: [{ ...latte.groups![0]!, options: [latte.groups![0]!.options[0]!] }],
  };
  assert.equal(
    merchantMenuSchema.safeParse(
      menu({ categories: [{ id: id(10), name: { ar: 'ق', en: '' }, items: [lonely] }] }),
    ).success,
    false,
    'a choice needs two options',
  );
});

test('an empty look is no edit', () => {
  assert.equal(sameMenu(menu(), menu({ look: {} })), true);
  assert.equal(sameMenu(menu(), menu({ look: { notes: true } })), false);
});

test('a template just picked is what the menu opens on', () => {
  const menu = {
    layout: 'photo',
    look: { start: 'home', hero: 'image', logo: 'large' },
  } as unknown as MerchantMenu;
  const next = withTemplate(menu, 'price');
  assert.equal(next.layout, 'price');
  assert.deepEqual(next.look, { start: 'browse', hero: 'image', logo: 'large' });
  assert.ok(
    menuPresets.every((preset) => !('start' in preset.look)),
    'a preset never changes what the menu opens on',
  );
});

test('presets and layout settings', () => {
  assert.ok(
    menuPresets.some((preset) => preset.id === 'cafe' && preset.theme?.surface === '#FAF7F0'),
  );
  assert.ok(
    menuPresets.some((preset) => preset.theme === null),
    'one preset follows the shop identity',
  );
  const style = lookStyle({ radius: 'sharp', ratio: 'landscape', density: 'compact' }) as Record<
    string,
    string
  >;
  assert.equal(style['--m-ratio'], '4 / 3');
  assert.equal(style['--m-r-lg'], '6px');
  // The preview's samples cover every kind of picture.
  const pictures = (kind: (typeof sampleKinds)[number]) =>
    sampleCategories(kind).flatMap((category) => category.items);
  assert.ok(pictures('none').every((item) => !item.image && !item.cutout));
  assert.ok(pictures('cutouts').some((item) => item.cutout));
  assert.ok(pictures('photos').some((item) => item.image?.includes('life-')));
  assert.ok(pictures('studio').some((item) => item.image?.includes('studio-')));
  const mixed = pictures('mixed');
  assert.ok(
    mixed.some((item) => item.cutout) && mixed.some((item) => item.image?.includes('life-')),
  );
});
