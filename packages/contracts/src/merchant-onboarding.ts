import { z } from 'zod';
import { branchLocation, color, programInput } from './provisioning.js';
import { cardTemplate, logoStyles, stampIcons, stampShapes, stampStyles } from './branding.js';
import { merchantMenuSchema } from './merchant-menu.js';

/** What a self-service shop starts with: the loyalty card, the digital menu, or both. */
export const onboardingServices = ['loyalty', 'menu', 'both'] as const;
export type OnboardingServices = (typeof onboardingServices)[number];
/** The kind of shop, for the suggested reward and menu. */
export const shopTypes = ['cafe', 'restaurant', 'bakery', 'juice', 'dessert', 'other'] as const;
export type ShopType = (typeof shopTypes)[number];
/** A menu add-on a sign-up can take with a loyalty plan. */
export const onboardingMenuAddons = ['menu_display', 'menu_orders'] as const;
export type OnboardingMenuAddon = (typeof onboardingMenuAddons)[number];

export const merchantOnboardingSetup = z
  .object({
    branchName: z.string().trim().min(2).max(120),
    /** Only from pages opened before the map replaced the typed address. */
    branchAddress: z.string().trim().max(300).optional(),
    /** Where the branch is on the map; left out, the owner sets it later. */
    branchLocation: branchLocation.optional(),
    // The card's reward: required when the shop has the card (checked when it goes live).
    rewardTitle: programInput.shape.rewardTitle.optional(),
    threshold: programInput.shape.threshold.optional(),
    cardColor: color,
    accentColor: color.optional(),
    surfaceColor: color.optional(),
    template: cardTemplate.optional(),
    logoStyle: z.enum(logoStyles).optional(),
    logoSize: z.number().int().min(32).max(72).optional(),
    stampShape: z.enum(stampShapes).optional(),
    stampIcon: z.enum(stampIcons).optional(),
    stampStyle: z.enum(stampStyles).optional(),
  })
  .strict();

export type MerchantOnboardingSetup = z.infer<typeof merchantOnboardingSetup>;

/** The sign-up's first menu: a few items without photos; photos come later in the editor. */
export const onboardingMenu = merchantMenuSchema.refine(
  (menu) =>
    menu.categories.every((category) =>
      category.items.every((item) => !item.image && !item.cutout),
    ) && !(menu.offers ?? []).length,
  { message: 'A sign-up menu has no photos or offers' },
);
