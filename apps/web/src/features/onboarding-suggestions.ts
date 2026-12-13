import type { ShopType } from '../../../../packages/contracts/src/merchant-onboarding.js';
import type { MerchantMenu } from '../../../../packages/contracts/src/merchant-menu.js';

/** What the sign-up suggests for each kind of shop: the card's reward and the menu's start. */
export interface ShopSuggestion {
  label: { ar: string; en: string };
  reward: { ar: string; en: string };
  threshold: number;
  /** The menu template that suits this kind of shop. */
  layout: MerchantMenu['layout'];
  section: { ar: string; en: string };
  /** A few items to start from; prices in piastres. */
  samples: { ar: string; en: string; price: number }[];
}

export const shopSuggestions: Record<ShopType, ShopSuggestion> = {
  cafe: {
    label: { ar: 'كافيه', en: 'Café' },
    reward: { ar: 'مشروب مجاني', en: 'A free drink' },
    threshold: 6,
    layout: 'photo',
    section: { ar: 'المشروبات', en: 'Drinks' },
    samples: [
      { ar: 'إسبريسو', en: 'Espresso', price: 4500 },
      { ar: 'لاتيه', en: 'Latte', price: 6500 },
      { ar: 'كابتشينو', en: 'Cappuccino', price: 6000 },
      { ar: 'آيس لاتيه', en: 'Iced latte', price: 7500 },
    ],
  },
  restaurant: {
    label: { ar: 'مطعم', en: 'Restaurant' },
    reward: { ar: 'وجبة مجانية', en: 'A free meal' },
    threshold: 8,
    layout: 'sidebar',
    section: { ar: 'الأطباق', en: 'Dishes' },
    samples: [
      { ar: 'فراخ مشوية', en: 'Grilled chicken', price: 18000 },
      { ar: 'كفتة', en: 'Kofta', price: 16000 },
      { ar: 'سلطة خضرا', en: 'Green salad', price: 4000 },
      { ar: 'أرز بالشعرية', en: 'Vermicelli rice', price: 3500 },
    ],
  },
  bakery: {
    label: { ar: 'مخبز', en: 'Bakery' },
    reward: { ar: 'قطعة مخبوزات مجانية', en: 'A free pastry' },
    threshold: 8,
    layout: 'photo',
    section: { ar: 'المخبوزات', en: 'Bakery' },
    samples: [
      { ar: 'كرواسون زبدة', en: 'Butter croissant', price: 4000 },
      { ar: 'كرواسون شوكولاتة', en: 'Chocolate croissant', price: 4500 },
      { ar: 'كوكيز', en: 'Cookie', price: 3500 },
    ],
  },
  juice: {
    label: { ar: 'عصاير', en: 'Juice bar' },
    reward: { ar: 'عصير مجاني', en: 'A free juice' },
    threshold: 6,
    layout: 'carousel',
    section: { ar: 'العصاير', en: 'Juices' },
    samples: [
      { ar: 'مانجا', en: 'Mango', price: 5000 },
      { ar: 'فراولة', en: 'Strawberry', price: 4500 },
      { ar: 'ليمون نعناع', en: 'Lemon mint', price: 3500 },
    ],
  },
  dessert: {
    label: { ar: 'حلويات', en: 'Desserts' },
    reward: { ar: 'حلو مجاني', en: 'A free dessert' },
    threshold: 6,
    layout: 'stories',
    section: { ar: 'الحلويات', en: 'Desserts' },
    samples: [
      { ar: 'أم علي', en: 'Om Ali', price: 5500 },
      { ar: 'كنافة', en: 'Kunafa', price: 6000 },
      { ar: 'بسبوسة', en: 'Basbousa', price: 4000 },
    ],
  },
  other: {
    label: { ar: 'محل تاني', en: 'Something else' },
    reward: { ar: 'هدية مجانية', en: 'A free gift' },
    threshold: 8,
    layout: 'photo',
    section: { ar: 'الأصناف', en: 'Items' },
    samples: [],
  },
};

/** The four templates offered at sign-up; the rest are in the menu editor. */
export const signupLayouts: { key: MerchantMenu['layout']; ar: string; en: string }[] = [
  { key: 'photo', ar: 'صور بعمودين', en: 'Photo grid' },
  { key: 'carousel', ar: 'كروت بتتسحب', en: 'Swipe cards' },
  { key: 'sidebar', ar: 'الأقسام على الجنب', en: 'Side sections' },
  { key: 'price', ar: 'منيو مطبوع', en: 'Printed menu' },
];
