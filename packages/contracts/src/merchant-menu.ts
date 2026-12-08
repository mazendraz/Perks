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
    /** Shown large in the "Featured photos" template. */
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
    layout: z.enum(['list', 'grid', 'editorial']),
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
        category.items.flatMap((item) => (item.image ? [item.image] : [])),
      ),
      ...(menu.offers ?? []).map((offer) => offer.image),
    ]),
  ];
}

export type MerchantMenu = z.infer<typeof merchantMenuSchema>;
export type MenuItem = z.infer<typeof menuItemSchema>;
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
};
export type PublicMerchantMenu = {
  merchant: { id: string } & MenuBrand;
  menu: MerchantMenu;
};
