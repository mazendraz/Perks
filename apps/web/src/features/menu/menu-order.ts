import { locate } from '../../visit-branch.js';
import type {
  MenuOrderLine,
  MenuOrderLineInput,
  MenuOrderStatus,
  MenuRejectReason,
  PublicMenuOrder,
} from '../../../../../packages/contracts/src/menu-order.js';
import { api, ApiError } from '../../api.js';
import type { ListLine } from '../merchant-menu-format.js';
import { arCount } from '../../locale.js';
import { visitor } from './menu-track.js';

/** An order this phone sent, kept so a reload still follows it. */
export type SentOrder = {
  code: string;
  id: string;
  number: number;
  token: string;
  total: number;
  status: MenuOrderStatus;
  sentAt: string;
  branchName?: string | null;
  paid?: boolean;
  stamped?: boolean;
  rejectReason?: MenuRejectReason | null;
  readyAt?: string | null;
  /** What was ordered, as the menu read when it was sent. */
  lines?: MenuOrderLine[];
  /** The card opened for this order (sign-up right after it): its stamp goes there on its own. */
  claim?: string;
};
/** Why a paid order gave no stamp, as the server says it. */
export type OrderStampResult =
  | { outcome: 'awarded'; quantity: number; balanceAfter: number; rewardEarned: boolean }
  | { outcome: 'not_eligible'; reason: string; nextAt?: string };
/** Sends the order through the live menu and follows it. */
export type MenuOrdering = {
  code: string;
  send: (
    lines: ListLine[],
    details: { label?: string; note?: string; total: number; branch?: string },
  ) => Promise<SentOrder>;
  /** The branch closest to the phone, or null when that cannot be told: the customer picks. */
  nearest: (branches: string[]) => Promise<string | null>;
  status: (order: SentOrder) => Promise<PublicMenuOrder>;
  /** Takes back an order the shop has not touched yet. */
  cancel: (order: SentOrder) => Promise<void>;
  /** An order whose answer was lost, when it did reach the shop. */
  recover: () => Promise<{ order: SentOrder; lines: MenuOrderLineInput[] } | null>;
  stamp: (order: SentOrder, membershipId: string) => Promise<OrderStampResult>;
};

// The shop's team keeps a handled order on its screen for two days; the phone follows as long.
const FOLLOW_MS = 2 * 24 * 3600_000;
const MAX_KEPT = 10;
const storeKey = (code: string) => 'perks.menu-order.' + code;
const pendingKey = (code: string) => 'perks.menu-order-pending.' + code;
export const finalStatus = (status: MenuOrderStatus) =>
  status === 'completed' || status === 'rejected' || status === 'cancelled';

/** Orders this phone sent that are still open, or finished a short while ago; newest first. */
export function savedOrders(code: string): SentOrder[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storeKey(code)) ?? '[]') as
      SentOrder[] | SentOrder | null;
    // Phones that ordered before several orders were followed kept a single one.
    const list = Array.isArray(saved) ? saved : saved ? [saved] : [];
    // A finished order from days ago is history; an open one is followed until handled.
    return list.filter(
      (order) => !finalStatus(order.status) || Date.now() - Date.parse(order.sentAt) <= FOLLOW_MS,
    );
  } catch {
    return [];
  }
}
export function keepOrders(code: string, orders: SentOrder[]) {
  try {
    if (orders.length)
      localStorage.setItem(storeKey(code), JSON.stringify(orders.slice(0, MAX_KEPT)));
    else localStorage.removeItem(storeKey(code));
  } catch {
    /* Private mode: followed until the page reloads. */
  }
}

/** A sent order whose stamp nobody took yet, when this phone is the one that sent it. */
export const stampWaiting = (order: SentOrder) =>
  !order.stamped && order.status !== 'rejected' && order.status !== 'cancelled';
/** The order a sign-up page was opened for (?menu=…&order=…), kept only by the phone that sent it. */
export function orderFromLink(search: string): SentOrder | undefined {
  const query = new URLSearchParams(search);
  const code = query.get('menu');
  if (!code) return undefined;
  return savedOrders(code).find((order) => order.id === query.get('order') && stampWaiting(order));
}
/** The new card takes this order's stamp by itself, as soon as the order is paid. */
export function claimOrder(order: SentOrder, membershipId: string) {
  keepOrders(
    order.code,
    savedOrders(order.code).map((entry) =>
      entry.id === order.id ? { ...entry, claim: membershipId } : entry,
    ),
  );
}

/** The table and note typed for the order, kept with it until it is sent. */
const detailsStore = (code: string) => 'perks.menu-details.' + code;
export function readDetails(code: string | undefined): { label: string; note: string } {
  try {
    const saved = JSON.parse((code && sessionStorage.getItem(detailsStore(code))) || '{}');
    return { label: String(saved.label ?? ''), note: String(saved.note ?? '') };
  } catch {
    return { label: '', note: '' };
  }
}
export function keepDetails(code: string | undefined, details: { label: string; note: string }) {
  try {
    if (code) sessionStorage.setItem(detailsStore(code), JSON.stringify(details));
  } catch {
    /* Private mode: kept while the page is open. */
  }
}
export function clearDetails(code: string | undefined) {
  try {
    if (code) sessionStorage.removeItem(detailsStore(code));
  } catch {
    /* Nothing was kept. */
  }
}

/** The send in flight, kept on the phone: a reload after a lost answer resends the same order. */
type Pending = { key: string; token: string; body: string; at: number };
function readPending(code: string): Pending | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(pendingKey(code)) ?? 'null') as Pending | null;
    return saved && Date.now() - saved.at < FOLLOW_MS ? saved : undefined;
  } catch {
    return undefined;
  }
}
function writePending(code: string, pending: Pending | undefined) {
  try {
    if (pending) localStorage.setItem(pendingKey(code), JSON.stringify(pending));
    else localStorage.removeItem(pendingKey(code));
  } catch {
    /* Private mode: kept in memory only. */
  }
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

async function call<T>(url: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    // No cookies: the menu is anonymous, whoever holds the phone.
    response = await fetch(url, { ...init, credentials: 'omit', cache: 'no-store' });
  } catch {
    throw new ApiError('MENU_ORDER_OFFLINE', 0);
  }
  const body = (await response.json().catch(() => ({}))) as {
    error?: { code?: string; requestId?: string };
  };
  if (!response.ok)
    throw new ApiError(
      body.error?.code || 'REQUEST_FAILED',
      response.status,
      body.error?.requestId,
    );
  return body as T;
}

/** The live menu's ordering: one key per tapped "Send" so a retried send never orders twice. */
export function menuOrdering(code: string): MenuOrdering {
  let pending = readPending(code);
  const base = '/api/v1/public/menus/' + encodeURIComponent(code) + '/orders';
  return {
    code,
    async send(lines, details) {
      // What the customer agreed to: the items, the total they saw and the branch.
      const body = JSON.stringify({
        lines: lines.map((line) => ({
          item: line.item,
          size: line.size,
          extras: line.extras,
          ...(line.choices ? { choices: line.choices } : {}),
          count: line.count,
          ...(line.note?.trim() ? { note: line.note.trim().slice(0, 120) } : {}),
        })),
        ...(details.label?.trim() ? { label: details.label.trim().slice(0, 40) } : {}),
        ...(details.note?.trim() ? { note: details.note.trim().slice(0, 200) } : {}),
        total: details.total,
        ...(details.branch ? { branch: details.branch } : {}),
      });
      // The same order sent again after a failure (or a reload) keeps its key; a changed order
      // is a new one. Kept before sending, so an answer lost on the way never makes a second.
      if (pending?.body !== body)
        pending = { key: crypto.randomUUID(), token: randomToken(), body, at: Date.now() };
      writePending(code, pending);
      const { key, token } = pending;
      const placed = await call<{ id: string; number: number; total: number; branchName?: string }>(
        base,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...JSON.parse(body), key, token, visitor: visitor() }),
        },
      );
      pending = undefined;
      writePending(code, undefined);
      const order: SentOrder = {
        code,
        id: placed.id,
        number: placed.number,
        token,
        total: placed.total,
        status: 'new',
        sentAt: new Date().toISOString(),
        branchName: placed.branchName ?? null,
        paid: false,
        stamped: false,
      };
      return order;
    },
    async nearest(branches) {
      const location = await locate();
      if (typeof location === 'string') return null;
      const found = await call<{ branchId: string | null; sure: boolean }>(
        '/api/v1/public/menus/' + encodeURIComponent(code) + '/nearest-branch',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ location, branches }),
        },
      ).catch(() => null);
      return found?.sure ? found.branchId : null;
    },
    cancel: async (order) => {
      await call(base + '/' + encodeURIComponent(order.id) + '/cancel', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: order.token }),
      });
    },
    async recover() {
      if (!pending) return null;
      const { key, token, at } = pending;
      const { lines } = JSON.parse(pending.body) as { lines: MenuOrderLineInput[] };
      try {
        const found = await call<PublicMenuOrder>(base + '/' + encodeURIComponent(key), {
          headers: { 'x-order-token': token },
        });
        pending = undefined;
        writePending(code, undefined);
        const order: SentOrder = {
          code,
          id: found.id,
          number: found.number,
          token,
          total: found.total,
          status: found.status,
          sentAt: new Date(at).toISOString(),
          branchName: found.branchName,
          paid: found.paid,
          stamped: found.stamped,
          rejectReason: found.rejectReason,
          readyAt: found.readyAt,
        };
        return { order, lines };
      } catch (error) {
        // It never arrived: the order list is still there to send again.
        if (error instanceof ApiError && error.status === 404) {
          pending = undefined;
          writePending(code, undefined);
        }
        return null;
      }
    },
    status: (order) =>
      call<PublicMenuOrder>(base + '/' + encodeURIComponent(order.id), {
        headers: { 'x-order-token': order.token },
      }),
    // The customer's own card (their cookie), so this one goes through the app's API helper.
    stamp: (order, membershipId) =>
      api<OrderStampResult>('/me/menu-orders/' + encodeURIComponent(order.id) + '/stamp', {
        method: 'POST',
        workspace: 'customer',
        // A fresh key each time: the server gives an order one stamp whatever is sent, and a kept
        // key would repeat an old answer after the payment was undone and recorded again.
        key: crypto.randomUUID(),
        body: { code, token: order.token, membershipId },
      }),
  };
}

export const statusText: Record<MenuOrderStatus, { ar: string; en: string }> = {
  new: {
    ar: 'طلبك وصل للمحل، مستني يتقبل',
    en: 'Your order reached the shop, waiting to be accepted',
  },
  accepted: {
    ar: 'المحل قبل طلبك وبيجهّزه',
    en: 'The shop accepted your order and is preparing it',
  },
  ready: { ar: 'طلبك جاهز، استلمه', en: 'Your order is ready, pick it up' },
  completed: { ar: 'طلبك اتسلّم. بالهنا والشفا', en: 'Your order was handed over. Enjoy' },
  rejected: {
    ar: 'المحل اعتذر عن الطلب. كلّم الكاشير',
    en: 'The shop could not take this order. Talk to the cashier',
  },
  cancelled: { ar: 'لغيت الطلب ده', en: 'You cancelled this order' },
};
const rejectText: Record<MenuRejectReason, { ar: string; en: string } | null> = {
  sold_out: {
    ar: 'فيه صنف في طلبك خلص. اختار حاجة تانية',
    en: 'Something in your order ran out. Choose something else',
  },
  closed: { ar: 'المحل قفل الطلبات دلوقتي', en: 'The shop has closed orders for now' },
  busy: {
    ar: 'المحل زحمة دلوقتي ومش هيلحق طلبك',
    en: 'The shop is too busy to take your order right now',
  },
  other: null,
};
/** The order's state in the customer's words, with the reason or the time when the shop gave one. */
export function orderText(order: SentOrder, ar: boolean, now = Date.now()): string {
  const lang = ar ? 'ar' : 'en';
  if (order.status === 'rejected' && order.rejectReason) {
    const reason = rejectText[order.rejectReason];
    if (reason) return reason[lang];
  }
  if (order.status === 'accepted' && order.readyAt) {
    const minutes = Math.ceil((Date.parse(order.readyAt) - now) / 60_000);
    if (minutes > 0)
      return ar
        ? `بيتجهّز، جاهز خلال ${arCount(minutes, 'minute')} تقريبًا`
        : `Preparing, ready in about ${minutes} min`;
  }
  return statusText[order.status][lang];
}

/** Why a paid order gave no stamp. The shop's own stamp rules are never spelled out to customers. */
export function stampRefusal(reason: string, ar: boolean): string {
  const text: Record<string, [string, string]> = {
    already_stamped: ['الطلب ده خد ختمه خلاص.', 'This order already got its stamp.'],
    not_paid: [
      'الختم بيتضاف بعد ما الكاشير يسجّل الدفع.',
      'The stamp is added once the cashier records the payment.',
    ],
    other_branch: [
      'كارتك مش شغال في الفرع ده.',
      'Your card does not collect stamps at this branch.',
    ],
  };
  const [arText, enText] = text[reason] ?? [
    'الختم ماتضافش دلوقتي. كلّم الكاشير.',
    'The stamp was not added now. Please ask the cashier.',
  ];
  return ar ? arText : enText;
}
