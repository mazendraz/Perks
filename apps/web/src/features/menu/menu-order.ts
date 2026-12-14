import type {
  MenuOrderStatus,
  PublicMenuOrder,
} from '../../../../../packages/contracts/src/menu-order.js';
import { ApiError } from '../../api.js';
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
};
/** Sends the order through the live menu, or keeps the receipt to show the cashier. */
export type MenuOrdering = {
  code: string;
  send: (lines: ListLine[], details: { label?: string; note?: string }) => Promise<SentOrder>;
  status: (order: SentOrder) => Promise<PublicMenuOrder>;
};

const storeKey = (code: string) => 'perks.menu-order.' + code;
export const finalStatus = (status: MenuOrderStatus) =>
  status === 'completed' || status === 'rejected';

export function savedOrder(code: string): SentOrder | null {
  try {
    const saved = JSON.parse(localStorage.getItem(storeKey(code)) ?? 'null') as SentOrder | null;
    // An order from yesterday is history, not something to follow.
    if (!saved || Date.now() - Date.parse(saved.sentAt) > 12 * 3600_000) return null;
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
  let pending: { key: string; token: string; body: string } | undefined;
  const base = '/api/v1/public/menus/' + encodeURIComponent(code) + '/orders';
  return {
    code,
    async send(lines, details) {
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
      });
      // The same order sent again after a failure keeps its key; a changed order is a new one.
      if (pending?.body !== body)
        pending = { key: crypto.randomUUID(), token: randomToken(), body };
      const { key, token } = pending;
      const placed = await call<{ id: string; number: number; total: number }>(base, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...JSON.parse(body), key, token, visitor: visitor() }),
      });
      pending = undefined;
      const order: SentOrder = {
        code,
        id: placed.id,
        number: placed.number,
        token,
        total: placed.total,
        status: 'new',
        sentAt: new Date().toISOString(),
      };
      keepOrder(code, order);
      return order;
    },
    status: (order) =>
      call<PublicMenuOrder>(base + '/' + encodeURIComponent(order.id), {
        headers: { 'x-order-token': order.token },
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
