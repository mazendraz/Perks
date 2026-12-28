import { z } from 'zod';
import { addonKeys } from './entitlements.js';

export const menuChoices = ['none', 'display', 'orders'] as const;
export type MenuChoice = (typeof menuChoices)[number];

/**
 * The menus a plan leaves to the owner: only plans that sell one as an add-on ask. What the plan
 * already includes is the least the shop gets.
 */
export function planMenuChoices(plan: {
  entitlements: Record<string, unknown>;
  addons: { key: string }[];
}): MenuChoice[] {
  const sells = (key: string) => plan.addons.some((addon) => addon.key === key);
  const included = plan.entitlements.digital_menu;
  if (included === 'orders' || !sells('menu_orders')) return [];
  if (included === 'display') return ['display', 'orders'];
  return ['none', ...(sells('menu_display') ? (['display'] as const) : []), 'orders'];
}

const note = z.string().trim().max(500).optional();
export const planRequestInput = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('change_plan'),
      plan: z.string().regex(/^[a-z][a-z0-9_]{1,31}$/),
      billingPeriod: z.enum(['monthly', 'annual']),
      /** The menu that comes with the plan, on plans that sell it as an add-on. */
      menu: z.enum(menuChoices).optional(),
      note,
    })
    .strict(),
  z
    .object({
      kind: z.literal('addon'),
      addonKey: z.enum(addonKeys),
      quantity: z.number().int().min(1).max(100),
      note,
    })
    .strict(),
]);
export type PlanRequestInput = z.infer<typeof planRequestInput>;

export const keepInput = z
  .object({
    kind: z.enum(['branch', 'program', 'staff']),
    ids: z.array(z.uuid()).max(500),
  })
  .strict();

export const walletAudiences = [
  'all',
  'reward_ready',
  'near_reward',
  'inactive',
  // Analytics segments (044).
  'new',
  'one_time',
  'regular',
  'at_risk',
  'lost',
  'reactivated',
  'vip',
] as const;
export type WalletAudience = (typeof walletAudiences)[number];

/** Short enough for the lock-screen notification; {name} and {business} are filled per card. */
export const walletMessageBody = z
  .string()
  .trim()
  .min(1)
  .max(150)
  .refine((v) => !/[{}]/.test(v.replace(/\{(?:name|business)\}/g, '')), {
    message: 'Use {name} and {business} only.',
  })
  .refine((v) => !/[<>]/.test(v), { message: 'Plain text only.' });

export const walletMessageInput = z
  .object({
    audience: z.enum(walletAudiences),
    inactiveDays: z.number().int().min(7).max(365).optional(),
    bodyAr: walletMessageBody,
    bodyEn: walletMessageBody.optional(),
  })
  .strict()
  .refine((m) => (m.audience === 'inactive') === (m.inactiveDays !== undefined), {
    path: ['inactiveDays'],
    message: 'Inactive customers need a number of days.',
  });
export type WalletMessageInput = z.infer<typeof walletMessageInput>;

export const walletPreviewQuery = z
  .object({
    audience: z.enum(walletAudiences),
    inactiveDays: z.coerce.number().int().min(7).max(365).optional(),
  })
  .strict();

export interface WalletMessagePreview {
  groupSize: number;
  customers: number;
  apple: number;
  google: number;
  notLinked: number;
  notificationsOff: number;
  recentlyContacted: number;
}

/** Fills {name} and {business} in a manual Wallet message. */
export function fillWalletMessage(body: string, name: string, business: string) {
  return body.replaceAll('{name}', name || '').replaceAll('{business}', business);
}

/** What everyone who works in the shop is told about its subscription: no plan, no price. */
export interface SubscriptionAlertState {
  stage:
    | 'trial_ending'
    | 'period_ending'
    | 'period_ended'
    | 'trial_ended'
    | 'stopped'
    | 'grace'
    | 'cancelled';
  endsAt: string | null;
  /** The last day the shop keeps running unpaid. */
  payBy: string | null;
  /** A transfer was sent and is being checked. */
  inReview: boolean;
}
