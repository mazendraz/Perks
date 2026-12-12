import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cropRect } from '../../apps/web/src/controls/image-prepare.js';
import {
  contrast,
  legibleOn,
  menuLook,
  menuStyle,
  menuStyles,
  menuThemeStyle,
  paletteFromPixels,
  readableOn,
} from '../../apps/web/src/features/menu/menu-theme.js';
import {
  activeOffers,
  addLine,
  countChanges,
  linePrice,
  localDay,
  menuProblems,
  nameLines,
  sameMenu,
  stampsText,
} from '../../apps/web/src/features/merchant-menu-format.js';
import { menuItemSchema, merchantMenuSchema } from '../../packages/contracts/src/merchant-menu.js';

const blank = { ar: '', en: '' };
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const base = () => ({
  title: { ar: '1980', en: '' },
  description: blank,
  layout: 'list' as const,
  hero: 'compact' as const,
  categories: [
    {
      id: id(1),
      name: { ar: 'مشروبات', en: '' },
      items: [
        {
          id: id(2),
          name: { ar: 'لاتيه', en: '' },
          description: blank,
          price: 4500,
          available: true,
        },
        {
          id: id(3),
          name: { ar: 'موكا', en: '' },
          description: blank,
          price: 5000,
          available: true,
        },
      ],
    },
    { id: id(4), name: { ar: 'حلويات', en: '' }, items: [] },
  ],
});
const brand = {
  name: '1980 Coffee',
  logoAssetId: null,
  primary: '#4a2c1a',
  accent: '#d4a64a',
  surface: '#fbf5ee',
  font: 'cairo' as const,
};

test('text on shop colors stays readable, whatever the colors', () => {
  assert.equal(readableOn('#ffffff'), '#181b38');
  assert.equal(readableOn('#181b38'), '#ffffff');
  // Light gold on cream fails; the menu deepens it until it reads.
  assert.ok(contrast('#f4d27a', '#fbf5ee') < 3);
  const gold = legibleOn('#f4d27a', '#fbf5ee', 3);
  assert.ok(contrast(gold, '#fbf5ee') >= 3, gold);
  assert.equal(legibleOn('#4a2c1a', '#fbf5ee'), '#4a2c1a', 'good colors are left alone');
  const style = menuThemeStyle({
    primary: '#fff8e1',
    accent: '#ffe082',
    surface: '#fffdf5',
    font: 'amiri',
  }) as Record<string, string>;
  assert.equal(style['--m-on-primary'], '#181b38', 'light cover gets dark text');
  assert.ok(contrast(style['--m-accent-ink']!, style['--m-card']!) >= 4.5);
  assert.ok(contrast(style['--m-muted']!, style['--m-card']!) >= 4.5);
  assert.match(style['--m-font-heading']!, /Menu Amiri/);
  const lalezar = menuThemeStyle({ ...brand, font: 'lalezar' }) as Record<string, string>;
  assert.match(lalezar['--m-font-heading']!, /Lalezar/);
  assert.match(lalezar['--m-font-body']!, /Menu Cairo/, 'Lalezar is for headings only');
});

test('every style stays readable in any shop color', () => {
  for (const primary of ['#ffffff', '#ffe600', '#ff2d55', '#808080', '#00c2a8', '#000000'])
    for (const surface of ['#ffffff', '#fbf5ee', '#15161f', '#ffd1dc', primary]) {
      const style = menuThemeStyle({
        primary,
        accent: '#ffb300',
        surface,
        font: 'cairo',
      }) as Record<string, string>;
      const reads = (text: string, on: string, ratio = 4.5) =>
        assert.ok(
          contrast(style[text]!, style[on]!) >= ratio,
          [primary, surface, text, style[text], on, style[on]].join(' '),
        );
      reads('--m-on-band', '--m-band');
      reads('--m-on-paper', '--m-paper');
      reads('--m-price-ink', '--m-card');
      reads('--m-text', '--m-card');
      reads('--m-accent-ink', '--m-card');
      assert.ok(contrast('#ffffff', style['--m-cover']!) >= 7);
      assert.ok(contrast(style['--m-band']!, surface) >= 1.5, 'the band never melts into the page');
    }
});

test('a menu the database hands back is not an edit', () => {
  const draft = merchantMenuSchema.parse({ ...base(), offers: [], autoplay: true, theme: null });
  const turned = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(turned)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .reverse()
              .map(([key, entry]) => [key, turned(entry)]),
          )
        : value;
  const live = turned(merchantMenuSchema.parse(base())) as typeof draft;
  assert.notEqual(JSON.stringify(live), JSON.stringify(draft));
  assert.ok(sameMenu(draft, live));
  assert.equal(countChanges(draft, live), 0);
  assert.equal(sameMenu({ ...draft, lettering: 'shop' }, live), false);
  assert.equal(countChanges({ ...draft, lettering: 'shop' }, live), 1);
});

test('my list: sizes set the price, extras add to it, the same choice counts up', () => {
  const item = menuItemSchema.parse({
    ...base().categories[0]!.items[0]!,
    sizes: [
      { name: { ar: 'وسط', en: '' }, price: 4500 },
      { name: { ar: 'كبير', en: '' }, price: 6000 },
    ],
    extras: [{ name: { ar: 'شوت زيادة', en: '' }, price: 1500 }],
  });
  assert.equal(linePrice(item, { size: 1, extras: [0] }), 7500);
  const line = { item: item.id, size: 1, extras: [0], count: 1 };
  assert.deepEqual(addLine(addLine([], line), line), [{ ...line, count: 2 }]);
  assert.equal(addLine([line], { ...line, extras: [] }).length, 2);
  assert.deepEqual(nameLines('1980 Coffee'), ['1980', 'Coffee']);
  assert.deepEqual(nameLines('كافيه'), ['كافيه']);
  assert.equal(stampsText(2, 'ar'), 'ختمين');
  assert.equal(stampsText(3, 'ar'), '3 أختام');
  assert.equal(stampsText(11, 'ar'), '11 ختم');
});

test('a menu follows the shop identity unless it has its own colors', () => {
  const menu = merchantMenuSchema.parse(base());
  assert.deepEqual(menuLook(menu, brand), {
    primary: '#4a2c1a',
    accent: '#d4a64a',
    surface: '#fbf5ee',
    font: 'cairo',
  });
  const own = {
    primary: '#000000',
    accent: '#ff0000',
    surface: '#ffffff',
    font: 'tajawal' as const,
  };
  assert.deepEqual(menuLook({ ...menu, theme: own }, brand), own);
  assert.deepEqual(menuLook({ ...menu, theme: null }, brand).primary, '#4a2c1a');
});

test('colors suggested from a logo: brown and gold on white', () => {
  const pixels: number[] = [];
  const paint = (count: number, rgba: number[]) => {
    for (let i = 0; i < count; i++) pixels.push(...rgba);
  };
  paint(1200, [255, 255, 255, 255]); // white background
  paint(700, [74, 44, 26, 255]); // brown
  paint(200, [212, 166, 74, 255]); // gold
  paint(400, [0, 0, 0, 0]); // transparent
  const [primary, accent, surface] = paletteFromPixels(new Uint8ClampedArray(pixels));
  assert.equal(primary, '#4a2c1a');
  assert.equal(accent, '#d4a64a');
  assert.ok(contrast(surface, '#ffffff') < 1.2, 'page color is a light tint');
  // A one-color logo still gets three colors.
  const mono = paletteFromPixels(new Uint8ClampedArray([24, 27, 56, 255, 24, 27, 56, 255]));
  assert.equal(mono.length, 3);
  assert.notEqual(mono[1], mono[0]);
});

test('photo crop: square from a wide photo, moved and zoomed inside the frame', () => {
  assert.deepEqual(cropRect(4000, 3000, 1), { sx: 500, sy: 0, sw: 3000, sh: 3000 });
  assert.deepEqual(cropRect(4000, 3000, 1, 0, 0.5), { sx: 0, sy: 0, sw: 3000, sh: 3000 });
  assert.deepEqual(cropRect(3000, 4000, 1, 0.5, 1), { sx: 0, sy: 1000, sw: 3000, sh: 3000 });
  assert.deepEqual(cropRect(1000, 1000, 1, 0.5, 0.5, 2), { sx: 250, sy: 250, sw: 500, sh: 500 });
  const wide = cropRect(1000, 1000, 16 / 9);
  assert.equal(wide.sw, 1000);
  assert.equal(Math.round(wide.sh), 563);
  assert.deepEqual(cropRect(100, 100, 1, 9, -3), { sx: 0, sy: 0, sw: 100, sh: 100 }, 'clamped');
});

test('the publish button counts edits customers have not seen', () => {
  const live = merchantMenuSchema.parse(base());
  assert.equal(countChanges(live, null), 0, 'nothing published yet: nothing to count');
  assert.equal(countChanges(structuredClone(live), live), 0);
  const draft = structuredClone(live);
  draft.categories[0]!.items[0]!.price = 4800; // changed price
  draft.categories[0]!.items.push({ ...draft.categories[0]!.items[1]!, id: id(9) }); // new item
  draft.categories[1]!.name.ar = 'حلو'; // renamed category
  draft.title.ar = '1980 كافيه'; // setting
  assert.equal(countChanges(draft, live), 4);
  const moved = structuredClone(live);
  moved.categories.reverse();
  assert.equal(countChanges(moved, live), 1, 'reordering is one change');
  const trailing = structuredClone(live);
  trailing.title.ar = '1980 ';
  assert.equal(countChanges(trailing, live), 0, 'a trailing space is no change');
});

test('offers show only between their dates, and a bad offer price blocks saving', () => {
  const menu = merchantMenuSchema.parse({
    ...base(),
    offers: [
      { id: id(20), image: id(30), title: blank, subtitle: blank },
      { id: id(21), image: id(31), title: blank, subtitle: blank, startsOn: '2026-12-10' },
      { id: id(22), image: id(32), title: blank, subtitle: blank, endsOn: '2026-12-07' },
      {
        id: id(23),
        image: id(33),
        title: blank,
        subtitle: blank,
        startsOn: '2026-12-01',
        endsOn: '2026-12-08',
      },
    ],
  });
  assert.deepEqual(
    activeOffers(menu, '2026-12-08').map((offer) => offer.id),
    [id(20), id(23)],
  );
  assert.match(localDay(new Date(2026, 0, 5)), /^2026-01-05$/);
  assert.deepEqual(menuProblems(menu, { [id(20)]: '' }, 'en'), [], 'no price is fine');
  const backwards = structuredClone(menu);
  Object.assign(backwards.offers![0]!, { startsOn: '2026-12-09', endsOn: '2026-12-01' });
  assert.equal(menuProblems(backwards, {}, 'ar')[0]!.field, `offer-${id(20)}-dates`);
  assert.equal(menuProblems(menu, { [id(20)]: 'abc' }, 'en')[0]!.field, `offer-${id(20)}-price`);
  assert.equal(
    merchantMenuSchema.safeParse({
      ...base(),
      offers: Array.from({ length: 6 }, (_, n) => ({
        id: id(40 + n),
        image: id(50 + n),
        title: blank,
        subtitle: blank,
      })),
    }).success,
    false,
    'at most 5 offers',
  );
});

test('the soft panels of the newer styles keep their text readable', () => {
  for (const primary of ['#ffffff', '#ffe600', '#ff2d55', '#1336e8', '#000000'])
    for (const surface of ['#ffffff', '#fbf5ee', '#15161f', '#ffd1dc', primary]) {
      const style = menuThemeStyle({
        primary,
        accent: '#ffb300',
        surface,
        font: 'cairo',
      }) as Record<string, string>;
      for (const at of [1, 2, 3, 4]) {
        const panel = style['--m-pastel-' + at]!;
        const label = [primary, surface, at].join(' ');
        assert.ok(contrast(style['--m-text']!, panel) >= 7, label);
        assert.ok(contrast(style['--m-pastel-ink']!, panel) >= 3, label + ' names');
      }
    }
});

test('every style can be saved and shows as itself', () => {
  for (const layout of menuStyles) {
    const menu = merchantMenuSchema.parse({ ...base(), layout });
    assert.equal(menuStyle(menu.layout), layout);
  }
  assert.equal(merchantMenuSchema.safeParse({ ...base(), layout: 'wheel' }).success, false);
});
