import type {
  MenuOrderStatus,
  PublicMenuOrder,
} from '../../../../../packages/contracts/src/menu-order.js';
import { api, ApiError } from '../../api.js';
import type { ListLine } from '../merchant-menu-format.js';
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
};
/** Why a paid order gave no stamp, as the server says it. */
export type OrderStampResult =
  | { outcome: 'awarded'; quantity: number; balanceAfter: number; rewardEarned: boolean }
  | { outcome: 'not_eligible'; reason: string; nextAt?: string };
/** Sends the order through the live menu, or keeps the receipt to show the cashier. */
export type MenuOrdering = {
  code: string;
  send: (
    lines: ListLine[],
    details: { label?: string; note?: string; total: number; branch?: string; located?: boolean },
  ) => Promise<SentOrder>;
  status: (order: SentOrder) => Promise<PublicMenuOrder>;
  stamp: (order: SentOrder, membershipId: string) => Promise<OrderStampResult>;
};

// The shop's team keeps a handled order on its screen for two days; the phone follows as long.
const FOLLOW_MS = 2 * 24 * 3600_000;
const storeKey = (code: string) => 'perks.menu-order.' + code;
const pendingKey = (code: string) => 'perks.menu-order-pending.' + code;
export const finalStatus = (status: MenuOrderStatus) =>
  status === 'completed' || status === 'rejected';

export function savedOrder(code: string): SentOrder | null {
  try {
    const saved = JSON.parse(localStorage.getItem(storeKey(code)) ?? 'null') as SentOrder | null;
    // A finished order from days ago is history; an open one is followed until handled.
    if (!saved || (finalStatus(saved.status) && Date.now() - Date.parse(saved.sentAt) > FOLLOW_MS))
      return null;
    return saved;
  } catch {
    return null;
  }
}
export function keepOrder(code: string, order: SentOrder | null) {
  try {
    if (order) localStorage.setItem(storeKey(code), JSON.stringify(order));
    else localStorage.removeItem(storeKey(code));
  } catch {
    /* Private mode: followed until the page reloads. */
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

/** The phone's position for a branch that checks it; a refusal reads as "location needed". */
function position(): Promise<{ latitude: number; longitude: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new ApiError('MENU_ORDER_LOCATION_REQUIRED', 0));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (found) =>
        resolve({
          latitude: found.coords.latitude,
          longitude: found.coords.longitude,
          accuracy: Math.max(1, found.coords.accuracy),
        }),
      () => reject(new ApiError('MENU_ORDER_LOCATION_REQUIRED', 0)),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
    );
  });
}

async function call<T>(url: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    // No cookies: the menu is anonymous, whoever holds the phone.
    response = await fetch(url, { ...init, credentials: 'omit', cache: 'no-store' });
  } catch {
    throw new ApiError('NETWORK_ERROR', 0);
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
      const post = (location?: { latitude: number; longitude: number; accuracy: number }) =>
        call<{ id: string; number: number; total: number; branchName?: string }>(base, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            ...JSON.parse(body),
            ...(location ? { location } : {}),
            key,
            token,
            visitor: visitor(),
          }),
        });
      let placed;
      try {
        placed = await post(details.located ? await position() : undefined);
      } catch (error) {
        // The branch was put on the map after this page loaded: ask for the position once.
        if (
          details.located ||
          !(error instanceof ApiError) ||
          error.code !== 'MENU_ORDER_LOCATION_REQUIRED'
        )
          throw error;
        placed = await post(await position());
      }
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
      keepOrder(code, order);
      return order;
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
        key: 'menu-order-stamp:' + order.id,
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
};

/** Why a paid order gave no stamp, in the customer's words. */
export function stampRefusal(reason: string, ar: boolean): string {
  const text: Record<string, [string, string]> = {
    limit_reached: [
      'وصلت للحد اليومي للأختام في المحل ده. الختم الجاي من زيارة تانية.',
      'You reached today’s stamp limit at this shop. Your next stamp comes with another visit.',
    ],
    cooldown: [
      'لسه واخد ختم من شوية. الختم الجاي بعد شوية.',
      'You just got a stamp. The next one comes a little later.',
    ],
    already_stamped: ['الطلب ده خد ختمه خلاص.', 'This order already got its stamp.'],
    not_paid: [
      'الختم بيتضاف بعد ما الكاشير يسجّل الدفع.',
      'The stamp is added once the cashier records the payment.',
    ],
    other_branch: [
      'كارتك مش شغال في الفرع ده.',
      'Your card does not collect stamps at this branch.',
    ],
    expired: [
      'فات أكتر من يوم على الدفع، فالطلب ده مبقاش ياخد ختم.',
      'More than a day passed since payment, so this order no longer earns a stamp.',
    ],
  };
  const [arText, enText] = text[reason] ?? [
    'الطلب ده مش هياخد ختم. اسأل الكاشير.',
    'This order cannot earn a stamp. Ask the cashier.',
  ];
  return ar ? arText : enText;
}
