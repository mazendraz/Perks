/**
 * Counts on the live menu for the shop's numbers: opened, an item opened, an order confirmed.
 * The phone keeps a random id so a reopen is not a new visitor; nothing about the person is sent,
 * and no cookies go with it. A failed count is never the customer's problem.
 */
export type MenuEvent =
  | { kind: 'open' }
  | { kind: 'item'; itemId: string }
  | { kind: 'order'; lines: { id: string; count: number }[] };

const KEY = 'perks-menu-visitor';
let fallback: string | undefined;
export function visitor() {
  try {
    let id = localStorage.getItem(KEY);
    if (!id || !/^[0-9a-f-]{36}$/.test(id)) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return (fallback ??= crypto.randomUUID());
  }
}

export function trackMenu(code: string, event: MenuEvent) {
  try {
    void fetch('/api/v1/public/menus/' + encodeURIComponent(code) + '/events', {
      method: 'POST',
      credentials: 'omit',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...event, visitor: visitor() }),
    }).catch(() => {});
  } catch {
    /* Old browsers without fetch options: no count. */
  }
}
