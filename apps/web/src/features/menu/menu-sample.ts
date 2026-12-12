import type {
  MenuItem,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';

/*
 * Sample products for the owner's preview: an empty menu borrows them, and any menu can be tried
 * with each kind of picture (cutouts, studio shots, café photographs, none, or all mixed).
 * Never published.
 */

const pictures = [
  'latte',
  'mocha',
  'capp',
  'espresso',
  'studio-white-latte',
  'studio-white-mocha',
  'studio-sand-capp',
  'studio-sage-espresso',
  'life-latte',
  'life-mocha',
  'life-capp',
  'life-espresso',
];
/** Pictures of the sample items, served with the app. */
export const sampleImages: Record<string, string> = Object.fromEntries(
  pictures.map((name) => ['sample-' + name, '/menu-sample/' + name + '.webp']),
);

export const sampleKinds = ['mixed', 'cutouts', 'studio', 'photos', 'none'] as const;
export type SampleKind = (typeof sampleKinds)[number];

const id = (n: number) => '5a3e0000-0000-4000-8000-' + String(n).padStart(12, '0');
const blank = { ar: '', en: '' };
type Base = { key: 'latte' | 'mocha' | 'capp' | 'espresso'; studio: string; life: string };
const drinks: Record<Base['key'], Base> = {
  latte: { key: 'latte', studio: 'studio-white-latte', life: 'life-latte' },
  mocha: { key: 'mocha', studio: 'studio-white-mocha', life: 'life-mocha' },
  capp: { key: 'capp', studio: 'studio-sand-capp', life: 'life-capp' },
  espresso: { key: 'espresso', studio: 'studio-sage-espresso', life: 'life-espresso' },
};
const picture = (base: Base | undefined, kind: SampleKind, at: number): Partial<MenuItem> => {
  if (!base || kind === 'none') return {};
  const mixed = ['cutouts', 'studio', 'photos'][at % 3] as SampleKind;
  const chosen = kind === 'mixed' ? mixed : kind;
  return chosen === 'cutouts'
    ? { image: 'sample-' + base.key, cutout: 'sample-' + base.key }
    : { image: 'sample-' + (chosen === 'studio' ? base.studio : base.life) };
};

/** Sample categories with each kind of picture; the same items every time. */
export function sampleCategories(kind: SampleKind): MerchantMenu['categories'] {
  let at = 0;
  const item = (
    n: number,
    ar: string,
    en: string,
    price: number,
    base?: Base,
    more: Partial<MenuItem> = {},
  ): MenuItem => ({
    id: id(n),
    name: { ar, en },
    description: blank,
    price,
    available: true,
    ...picture(base, kind, at++),
    ...more,
  });
  const milk = {
    id: id(900),
    name: { ar: 'نوع اللبن', en: 'Milk' },
    multiple: false,
    required: true,
    options: [
      { name: { ar: 'لبن عادي', en: 'Whole milk' }, price: 0 },
      { name: { ar: 'لبن شوفان', en: 'Oat milk' }, price: 1500 },
      { name: { ar: 'لبن لوز', en: 'Almond milk' }, price: 1500 },
    ],
  };
  return [
    {
      id: id(1),
      name: { ar: 'قهوة ساقعة', en: 'Iced coffee' },
      items: [
        item(11, 'آيس لاتيه كراميل', 'Iced Caramel Latte', 7250, drinks.latte, {
          description: {
            ar: 'إسبريسو مع لبن ساقع وصوص كراميل وكريمة.',
            en: 'Espresso, cold milk, caramel sauce and cream.',
          },
          tags: ['best'],
          sizes: [
            { name: { ar: 'وسط', en: 'Regular' }, price: 7250 },
            { name: { ar: 'كبير', en: 'Large' }, price: 8500 },
          ],
          groups: [milk],
          extras: [
            { name: { ar: 'شوت زيادة', en: 'Extra shot' }, price: 1500 },
            { name: { ar: 'كراميل زيادة', en: 'Extra caramel' }, price: 1000 },
          ],
        }),
        item(12, 'آيس موكا', 'Iced Mocha', 7000, drinks.mocha, { tags: ['new'] }),
        item(13, 'آيس أمريكانو', 'Iced Americano', 5000, drinks.espresso),
      ],
    },
    {
      id: id(2),
      name: { ar: 'قهوة سخنة', en: 'Hot coffee' },
      items: [
        item(21, 'كابتشينو', 'Cappuccino', 4950, drinks.capp, { tags: ['best'], groups: [milk] }),
        item(22, 'إسبريسو دبل', 'Double espresso', 4500, drinks.espresso),
        item(23, 'لاتيه بندق', 'Hazelnut latte', 6000, drinks.latte, { available: false }),
      ],
    },
    {
      id: id(3),
      name: { ar: 'مخبوزات', en: 'Bakery' },
      items: [
        item(31, 'كرواسون زبدة', 'Butter croissant', 4000),
        item(32, 'كوكيز شوكولاتة', 'Chocolate cookie', 3500),
      ],
    },
  ];
}

/** An empty menu can't show what a style looks like, so the preview borrows a few items. */
export const withSampleItems = (menu: MerchantMenu, kind: SampleKind = 'mixed'): MerchantMenu => ({
  ...menu,
  categories: sampleCategories(kind),
});
