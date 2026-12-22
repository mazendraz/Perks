import { z } from 'zod';
import type { MenuItem, MerchantMenu } from './merchant-menu.js';

/**
 * An order a customer sends from the shop's live menu. The phone sends only what was chosen
 * (item, size, extras, choices, count, note); names and prices are read from the published menu
 * on the server, so a stale or edited page can never set its own price.
 */
export const menuOrderLineInput = z
  .object({
    item: z.uuid(),
    size: z.number().int().min(0).max(4),
    extras: z.array(z.number().int().min(0).max(9)).max(10),
    choices: z
      .array(z.array(z.number().int().min(0).max(9)).max(10))
      .max(6)
      .optional(),
    count: z.number().int().min(1).max(99),
    note: z.string().trim().max(120).optional(),
  })
  .strict();
export type MenuOrderLineInput = z.infer<typeof menuOrderLineInput>;

export const menuOrderInput = z
  .object({
    /** A random id kept on the phone, never a person: one order per tap, and a per-phone limit. */
    visitor: z.uuid(),
    /** The same id for a retried send, so a slow network never makes two orders. */
    key: z.uuid(),
    lines: z.array(menuOrderLineInput).min(1).max(30),
    /** Table number or name, as the customer typed it. */
    label: z.string().trim().max(40).optional(),
    note: z.string().trim().max(200).optional(),
    /** The branch from the menu QR; may be left out when the shop has one active branch. */
    branch: z.uuid().optional(),
    /** The total the customer saw, in piasters. A different live total stops the order. */
    total: z.number().int().min(0).max(100_000_000).optional(),
    /** The phone's position, asked for at send time only when the branch has a map position. */
    location: z
      .object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        accuracy: z.number().positive().max(100000),
      })
      .strict()
      .optional(),
  })
  .strict();
export type MenuOrderInput = z.infer<typeof menuOrderInput>;

type Text = { ar: string; en: string };
/** One line as the shop sees it, with the names and prices of the moment it was ordered. */
export type MenuOrderLine = {
  item: string;
  name: Text;
  choices: Text[];
  note?: string;
  count: number;
  /** One unit, in piasters. */
  unit: number;
};
export const menuOrderStatuses = [
  'new',
  'accepted',
  'ready',
  'completed',
  'rejected',
  /** Taken back by the customer before anyone at the shop touched it. */
  'cancelled',
] as const;
export type MenuOrderStatus = (typeof menuOrderStatuses)[number];

/** Why the shop turned an order down, told to the customer. */
export const menuRejectReasons = ['sold_out', 'closed', 'busy', 'other'] as const;
export type MenuRejectReason = (typeof menuRejectReasons)[number];
/** Minutes the cashier can promise when accepting. */
export const menuReadyMinutes = [5, 10, 15, 20, 30, 45] as const;
/** Whether a branch takes menu orders right now. */
export type BranchOrdersState = 'open' | 'paused' | 'closed';

/** What the customer's phone sees about its own order. */
export type PublicMenuOrder = {
  id: string;
  number: number;
  status: MenuOrderStatus;
  total: number;
  createdAt: string;
  updatedAt: string;
  /** The branch the order went to; null for orders sent before orders had a branch. */
  branchName: string | null;
  /** The shop recorded the payment. */
  paid: boolean;
  /** A loyalty stamp was added for this order. */
  stamped: boolean;
  rejectReason: MenuRejectReason | null;
  /** When the shop said it would be ready. */
  readyAt: string | null;
};
/** The branches' switches and the live menu's items, for the team's screens. */
export type MenuDesk = {
  branches: {
    id: string;
    name: string;
    state: BranchOrdersState;
    /** Null when not paused, or paused until someone resumes it. */
    pausedUntil: string | null;
    openAt: string | null;
    closeAt: string | null;
  }[];
  items: {
    id: string;
    name: { ar: string; en: string };
    category: { ar: string; en: string };
    /** Off in the menu itself (the owner's switch). */
    available: boolean;
    /** Marked sold out by the team. */
    soldOut: boolean;
  }[];
};
/** Money recorded on menu orders today, for the owner and managers. */
export type MenuSales = {
  total: number;
  count: number;
  unpaid: number;
  staff: { name: string; total: number; count: number }[];
  branches: { name: string; total: number; count: number }[];
};
/** The order on the cashier's and owner's screen. */
export type StaffMenuOrder = PublicMenuOrder & {
  lines: MenuOrderLine[];
  label: string | null;
  note: string | null;
  branchId: string | null;
  paidAt: string | null;
};
/** The steps a cashier may take from each status. */
export const menuOrderNext: Record<MenuOrderStatus, MenuOrderStatus[]> = {
  new: ['accepted', 'rejected'],
  accepted: ['ready', 'completed', 'rejected'],
  ready: ['completed'],
  completed: [],
  rejected: [],
  cancelled: [],
};
/**
 * The steps open to the cashier for this order: handing over needs the payment first, and a paid
 * order is no longer rejected (a refund is handled at the till, outside the app).
 */
export function menuOrderSteps(order: {
  status: MenuOrderStatus;
  paid: boolean;
}): MenuOrderStatus[] {
  return menuOrderNext[order.status].filter((next) =>
    next === 'completed' ? order.paid : next === 'rejected' ? !order.paid : true,
  );
}
/** A payment tapped by mistake is taken back while the order is open and gave no stamp. */
export const menuOrderPaymentUndoable = (order: {
  status: MenuOrderStatus;
  paid: boolean;
  stamped: boolean;
}) =>
  order.paid &&
  !order.stamped &&
  (order.status === 'new' || order.status === 'accepted' || order.status === 'ready');
/** Payment can be recorded while the order is open. */
export const menuOrderPayable = (order: { status: MenuOrderStatus; paid: boolean }) =>
  !order.paid &&
  (order.status === 'new' || order.status === 'accepted' || order.status === 'ready');

/**
 * The order priced from the live menu, or null when any line no longer fits it (an item taken
 * off, sold out, or a choice that does not exist). The customer is then asked to check the order
 * rather than having part of it dropped silently.
 */
export function priceMenuOrder(
  menu: MerchantMenu,
  lines: MenuOrderLineInput[],
): { lines: MenuOrderLine[]; total: number; count: number } | null {
  const items = new Map<string, MenuItem>(
    menu.categories.flatMap((category) => category.items.map((item) => [item.id, item] as const)),
  );
  const priced: MenuOrderLine[] = [];
  for (const line of lines) {
    const item = items.get(line.item);
    if (!item?.available) return null;
    const size = item.sizes ? item.sizes[line.size] : undefined;
    if (item.sizes ? !size : line.size !== 0) return null;
    if (new Set(line.extras).size !== line.extras.length) return null;
    const extras = line.extras.map((index) => item.extras?.[index]);
    if (extras.some((extra) => !extra)) return null;
    const groups = item.groups ?? [];
    if ((line.choices?.length ?? 0) > groups.length) return null;
    const picked = groups.map((group, at) => {
      const chosen = line.choices?.[at] ?? [];
      const options = chosen.map((index) => group.options[index]);
      const fits =
        options.every(Boolean) &&
        new Set(chosen).size === chosen.length &&
        (!group.required || chosen.length > 0) &&
        (group.multiple
          ? chosen.length <= (group.max ?? group.options.length)
          : chosen.length <= 1);
      return fits ? options : null;
    });
    if (picked.some((options) => !options)) return null;
    const options = picked.flatMap((entry) => entry!);
    const unit =
      (size?.price ?? item.price) +
      options.reduce((sum, option) => sum + option!.price, 0) +
      extras.reduce((sum, extra) => sum + extra!.price, 0);
    priced.push({
      item: item.id,
      name: { ar: item.name.ar, en: item.name.en },
      choices: [size, ...options, ...extras].flatMap((entry) =>
        entry ? [{ ar: entry.name.ar, en: entry.name.en }] : [],
      ),
      ...(line.note ? { note: line.note } : {}),
      count: line.count,
      unit,
    });
  }
  const count = priced.reduce((sum, line) => sum + line.count, 0);
  if (count > 200) return null;
  return { lines: priced, total: priced.reduce((sum, l) => sum + l.unit * l.count, 0), count };
}
