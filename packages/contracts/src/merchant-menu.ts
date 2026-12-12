import { z } from 'zod';
import { brandFont, type BrandFont } from './branding.js';

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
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

/** Small marks on an item: best seller, new, spicy, and Lent-friendly (no animal products). */
export const menuTags = ['best', 'new', 'spicy', 'vegan'] as const;
export type MenuTag = (typeof menuTags)[number];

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
    /** The cover of the "House Picks" style. */
    featured: z.boolean().optional(),
  })
  .strict();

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

export const merchantMenuSchema = z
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
            items: z.array(menuItemSchema).max(40),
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
  })
  .strict()
  .superRefine(({ categories, offers = [] }, ctx) => {
    const ids = [
      ...categories.flatMap((category) => [category.id, ...category.items.map((item) => item.id)]),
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
    ]),
  ];
}

export type MerchantMenu = z.infer<typeof merchantMenuSchema>;
export type MenuItem = z.infer<typeof menuItemSchema>;
export type MenuOption = z.infer<typeof menuOptionSchema>;
export type MenuOffer = z.infer<typeof menuOfferSchema>;
export type MenuTheme = z.infer<typeof menuThemeSchema>;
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
};
/** The shop's running loyalty program, so the menu can invite customers to its card. */
export type MenuLoyalty = { slug: string; reward: string };
export type PublicMerchantMenu = {
  merchant: { id: string } & MenuBrand;
  loyalty: MenuLoyalty | null;
  menu: MerchantMenu;
};
