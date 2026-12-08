import type {
  MenuItem,
  MerchantMenu,
} from '../../../../../packages/contracts/src/merchant-menu.js';

/** Pictures of the sample items, served with the app. */
export const sampleImages: Record<string, string> = Object.fromEntries(
  ['espresso', 'capp', 'latte', 'mocha'].map((name) => [
    'sample-' + name,
    '/menu-sample/' + name + '.webp',
  ]),
);
const item = (picture: string, ar: string, en: string, price: number): MenuItem => ({
  id: 'sample-item-' + picture,
  name: { ar, en },
  description: { ar: '', en: '' },
  price,
  available: true,
  cutout: 'sample-' + picture,
});
const categories: MerchantMenu['categories'] = [
  {
    id: 'sample-drinks',
    name: { ar: 'مشروبات', en: 'Drinks' },
    items: [
      item('latte', 'لاتيه كراميل', 'Caramel Latte', 7250),
      item('espresso', 'إسبريسو', 'Espresso', 4500),
      item('capp', 'كابتشينو', 'Cappuccino', 4950),
      item('mocha', 'آيس موكا', 'Iced Mocha', 7000),
    ],
  },
];
/** An empty menu can't show what a style looks like, so the preview borrows a few items. */
export const withSampleItems = (menu: MerchantMenu): MerchantMenu => ({ ...menu, categories });
