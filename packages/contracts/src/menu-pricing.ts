/**
 * The digital menu's public prices on the /business landing page (Egypt, EGP per month, excluding
 * VAT), from the December 2026 pricing sheet. Marketing copy, like plan-catalog.ts: the menu is not
 * billed through the plan tables yet, so a menu quote goes to a chat.
 */
import type { PublicPlanKey } from './plan-catalog.js';

/** "show" lists the items; "order" lets the customer order from the phone. */
export type MenuKind = 'show' | 'order';
export const menuKinds: readonly MenuKind[] = ['show', 'order'];

/** Ordering is live (orders reach the shop, see 087_menu_orders.sql): sold on the site like the menu. */
export const menuOrdersLive = true;

/** The menu on its own, for one branch. */
export const menuOnlyPrice: Record<MenuKind, number> = { show: 299, order: 599 };
/** Each branch after the first, menu on its own. */
export const menuExtraBranchPrice = 150;
/** Setting the menu up, once; free with annual billing. Charged on top of the card's setup fee. */
export const menuSetupFee: Record<MenuKind, number> = { show: 1000, order: 2000 };

/** What the menu adds to a loyalty plan each month; 0 = included in the plan. */
export const menuAddOn: Record<PublicPlanKey, Record<MenuKind, number>> = {
  starter: { show: 249, order: 449 },
  growth: { show: 0, order: 299 },
  pro: { show: 0, order: 0 },
  scale: { show: 0, order: 0 },
};

/** Menu on its own for `branches` branches, per month. */
export const menuOnlyMonthly = (kind: MenuKind, branches: number) =>
  menuOnlyPrice[kind] + Math.max(0, branches - 1) * menuExtraBranchPrice;
