import { z } from 'zod';
import { brandFont, type BrandFont } from './branding.js';
import {
  imageFits,
  menuAllergens,
  menuCharacters,
  menuSections,
  menuTags,
} from './menu-options.js';
export * from './menu-options.js';

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const price = z.number().int().min(0).max(100_000_000);

const localizedName = z
  .object({
    ar: z.string().trim().max(100),
    en: z.string().trim().max(100),
  })
  .strict()
  .refine((value) => Boolean(value.ar || value.en));

const localizedDescription = z
  .object({
    ar: z.string().trim().max(300),
    en: z.string().trim().max(300),
  })
  .strict();

const offerText = (max: number) =>
  z.object({ ar: z.string().trim().max(max), en: z.string().trim().max(max) }).strict();

/** A size ("Large", at its full price) or an extra ("Extra shot", added to the price). */
export const menuOptionSchema = z
  .object({
    name: z
      .object({ ar: z.string().trim().max(40), en: z.string().trim().max(40) })
      .strict()
      .refine((value) => Boolean(value.ar || value.en)),
    price,
  })
  .strict();

/** A product photo: an image the shop uploaded, cropped square by the editor. */
const photo = z.uuid().nullable().optional();

/** The point of the photo that stays in view when it is cropped, in percent from the top left. */
const focus = z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100) }).strict();

/**
 * A choice the customer makes beyond size and extras: milk, sugar, ice, a sauce, a side. The
 * shop names it and its options; nothing about coffee is assumed. Option prices are added.
 */
export const menuGroupSchema = z
  .object({
    id: z.uuid(),
    name: z
      .object({ ar: z.string().trim().max(40), en: z.string().trim().max(40) })
      .strict()
      .refine((value) => Boolean(value.ar || value.en)),
    /** Several options at once (toppings) instead of one (milk). */
    multiple: z.boolean(),
    /** The customer must choose before adding the item. */
    required: z.boolean(),
    /** With several options, at most this many. */
    max: z.number().int().min(1).max(10).optional(),
    options: z.array(menuOptionSchema).min(2).max(10),
  })
  .strict();

export const menuItemSchema = z
  .object({
    id: z.uuid(),
    name: localizedName,
    description: localizedDescription,
    price,
    available: z.boolean(),
    image: photo,
    /** The same product without its background, shown instead of the photo when there is one. */
    cutout: photo,
    /** With sizes, customers choose one and pay its price; `price` is the cheapest. */
    sizes: z.array(menuOptionSchema).min(2).max(5).optional(),
    extras: z.array(menuOptionSchema).min(1).max(10).optional(),
    tags: z.array(z.enum(menuTags)).max(4).optional(),
    /** Choices between size and extras, in the order the customer meets them. */
    groups: z.array(menuGroupSchema).max(6).optional(),
    fit: z.enum(imageFits).optional(),
    focus: focus.optional(),
    /** The cover of the "House Picks" style. */
    featured: z.boolean().optional(),
    /** How long a service takes (a haircut, a wash), in minutes. */
    minutes: z.number().int().min(1).max(1440).optional(),
    /** Per serving, as the shop states it. */
    calories: z.number().int().min(0).max(9999).optional(),
    allergens: z.array(z.enum(menuAllergens)).max(menuAllergens.length).optional(),
  })
  .strict();

/** An item still being written: its name may be empty, and `needsPrice` says `price` is not one yet. */
const unfinishedItemSchema = menuItemSchema.extend({
  name: z.object({ ar: z.string().trim().max(100), en: z.string().trim().max(100) }).strict(),
  needsPrice: z.literal(true).optional(),
});

/** One slide of the hero: a picture, and an optional title, line, price and dates. */
export const menuOfferSchema = z
  .object({
    id: z.uuid(),
    image: z.uuid(),
    title: offerText(80),
    subtitle: offerText(140),
    price: price.nullable().optional(),
    startsOn: day.nullable().optional(),
    endsOn: day.nullable().optional(),
    /** The item the offer opens, when it is about one. */
    item: z.uuid().nullable().optional(),
  })
  .strict()
  .refine((offer) => !offer.startsOn || !offer.endsOn || offer.startsOn <= offer.endsOn, {
    message: 'An offer cannot end before it starts',
    path: ['endsOn'],
  });

/** This menu only: other colors or font than the shop identity. Absent means "follow the shop". */
export const menuThemeSchema = z
  .object({ primary: color, accent: color, surface: color, font: brandFont })
  .strict();

/**
 * How the menu is laid out beyond its template. Every field is optional: a menu saved before any
 * of them existed looks as it did, and the defaults below are the ones the menu uses.
 */
export const menuLookSchema = z
  .object({
    /** A starting point the owner picked; only shown back in the editor. */
    preset: z.string().max(20).optional(),
    /** Open on the menu's first page, or straight on the template's browsing. Default browse. */
    start: z.enum(['home', 'browse']).optional(),
    sections: z
      .array(z.object({ kind: z.enum(menuSections), on: z.boolean() }).strict())
      .max(menuSections.length)
      .optional(),
    /** Best sellers chosen by the owner; else the items marked "best seller". */
    best: z.array(z.uuid()).max(12).optional(),
    hero: z.enum(['compact', 'tall', 'image']).optional(),
    heroImage: z.uuid().nullable().optional(),
    logo: z.enum(['small', 'medium', 'large']).optional(),
    /** Sections shown by their icon, their first photo, or their name alone. */
    categories: z.enum(['icons', 'photos', 'text']).optional(),
    fit: z.enum(imageFits).optional(),
    ratio: z.enum(['square', 'portrait', 'landscape']).optional(),
    radius: z.enum(['sharp', 'soft', 'round']).optional(),
    density: z.enum(['comfortable', 'compact']).optional(),
    /** How an item opens to be chosen. Build Your Drink always goes step by step. */
    customize: z.enum(['sheet', 'page', 'steps']).optional(),
    offers: z.enum(['slides', 'cards', 'stories']).optional(),
    character: z.enum(menuCharacters).optional(),
    /** Every section folded under its name but the first, for long menus. */
    folded: z.boolean().optional(),
    /** "Can't decide?": suggests an item, one at a time. */
    suggest: z.boolean().optional(),
    /** Let customers write a note on an item ("no sugar, please"). */
    notes: z.boolean().optional(),
  })
  .strict();

const menuOf = <Item extends typeof menuItemSchema | typeof unfinishedItemSchema>(item: Item) =>
  z
    .object({
      /** photo, price, picks and the seven after them are the styles on offer; the first three are older menus. */
      layout: z.enum([
        'list',
        'grid',
        'editorial',
        'photo',
        'price',
        'picks',
        'carousel',
        'accordion',
        'build',
        'stories',
        'sidebar',
        'explore',
        'swipe',
      ]),
      /** Older menus only: each style now has its own header. */
      hero: z.enum(['compact', 'centered']),
      /** Before shop fonts existed. Kept so older drafts still load; the shop font is used instead. */
      font: z.enum(['modern', 'classic']).optional(),
      title: localizedName,
      description: localizedDescription,
      categories: z
        .array(
          z
            .object({
              id: z.uuid(),
              name: localizedName,
              items: z.array(item).max(40),
              /** Shown only between these times of the day (breakfast); past midnight is fine. */
              hours: z.object({ from: time, to: time }).strict().nullable().optional(),
            })
            .strict(),
        )
        .max(20),
      offers: z.array(menuOfferSchema).max(5).optional(),
      /** The lettering drawn for the style, or the shop font. The style's own unless set. */
      lettering: z.enum(['style', 'shop']).optional(),
      /** Turn the hero slides every 5 seconds. On unless the owner turns it off. */
      autoplay: z.boolean().optional(),
      theme: menuThemeSchema.nullable().optional(),
      /** What the prices mean, as the owner states it: nothing is added at the till, or tax and
       *  service are. Unsaid, the menu claims neither. */
      priceNote: z.enum(['final', 'plus']).optional(),
      look: menuLookSchema.optional(),
    })
    .strict()
    .superRefine(({ categories, offers = [] }, ctx) => {
      const ids = [
        ...categories.flatMap((category) => [
          category.id,
          ...category.items.flatMap((item) => [item.id, ...(item.groups ?? []).map((g) => g.id)]),
        ]),
        ...offers.map((offer) => offer.id),
      ];
      const items = categories.reduce((total, category) => total + category.items.length, 0);
      if (ids.length !== new Set(ids).size || items > 240) {
        ctx.addIssue({
          code: 'custom',
          path: ['categories'],
          message: 'Invalid catalog size or duplicate IDs',
        });
      }
    });

/** A menu customers can be shown: every item has a name and a price. */
export const merchantMenuSchema = menuOf(menuItemSchema);
/** The owner's draft, kept on the server even while items still miss a name or a price. */
export const merchantMenuDraftSchema = menuOf(unfinishedItemSchema);

/** Every picture a menu shows, so the server can check each one belongs to the shop. */
export function menuImageIds(menu: MerchantMenu) {
  return [
    ...new Set([
      ...menu.categories.flatMap((category) =>
        category.items.flatMap((item) =>
          [item.image, item.cutout].flatMap((image) => (image ? [image] : [])),
        ),
      ),
      ...(menu.offers ?? []).map((offer) => offer.image),
      ...(menu.look?.heroImage ? [menu.look.heroImage] : []),
    ]),
  ];
}

export type MerchantMenu = z.infer<typeof merchantMenuDraftSchema>;
export type MenuItem = z.infer<typeof unfinishedItemSchema>;
export type MenuOption = z.infer<typeof menuOptionSchema>;
export type MenuOffer = z.infer<typeof menuOfferSchema>;
export type MenuTheme = z.infer<typeof menuThemeSchema>;
export type MenuGroup = z.infer<typeof menuGroupSchema>;
export type MenuLook = z.infer<typeof menuLookSchema>;
/** The shop identity a menu follows unless it has its own theme. */
export type MenuBrand = {
  name: string;
  logoAssetId: string | null;
  primary: string;
  accent: string;
  surface: string;
  font: BrandFont;
};
export type MerchantMenuState = {
  menu: MerchantMenu | null;
  /** What customers see now, to count the edits not yet published. */
  live: MerchantMenu | null;
  revision: number;
  publicUrl: string | null;
  published: boolean;
  hasUnpublishedChanges: boolean;
  brand: MenuBrand;
  loyalty: MenuLoyalty | null;
  /** The same answer the customers' page gets, so the preview is what customers see. */
  ordering: boolean;
  /** What the shop's plan has; `orders` without `ordering`: closed until the subscription is paid. */
  level: MenuLevel;
  /** The open branches, as the customers' page lists them. */
  branches: { id: string; name: string; address: string; located: boolean }[];
};
export type MenuLevel = 'none' | 'display' | 'orders';
/** The shop's running loyalty program, so the menu can invite customers to its card. */
export type MenuLoyalty = { slug: string; reward: string };
/** The menu's numbers for a period; a visitor is one phone, an order is one confirmed list. */
export type MenuStats = {
  days: number;
  period: {
    visitors: number;
    opens: number;
    itemViews: number;
    orders: number;
    orderedItems: number;
  };
  previous: { visitors: number; orders: number };
  today: { visitors: number; orders: number };
  top: { id: string; name: { ar: string; en: string }; views: number; ordered: number }[];
};
/** The menu at a glance for anyone on the shop's team. The link appears only once it is live. */
export type MenuSummary = {
  publicUrl: string | null;
  code: string | null;
  created: boolean;
  published: boolean;
  hasUnpublishedChanges: boolean;
  /** Customers can send an order right now. */
  ordering: boolean;
  /** What the shop's plan has. */
  level: MenuLevel;
  /** Sections that have at least one item. */
  categories: number;
  items: number;
};
export type PublicMerchantMenu = {
  merchant: { id: string } & MenuBrand;
  loyalty: MenuLoyalty | null;
  /** Whether this menu takes orders; without it nothing about ordering is on the page. */
  ordering: boolean;
  /** The shop's open branches an order can go to; `located`: it is on the map. */
  branches?: {
    id: string;
    name: string;
    address: string;
    located: boolean;
    /** Paused by the team, or outside its order hours. */
    orders?: 'open' | 'paused' | 'closed';
  }[];
  menu: MerchantMenu;
};
