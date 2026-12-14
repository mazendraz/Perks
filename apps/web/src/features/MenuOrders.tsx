import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../../../packages/ui/src/Icon.js';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type {
  MenuOrderStatus,
  StaffMenuOrder,
} from '../../../../packages/contracts/src/menu-order.js';
import { menuOrderNext } from '../../../../packages/contracts/src/menu-order.js';
import type { MenuSummary } from '../../../../packages/contracts/src/merchant-menu.js';
import { api, ApiError, errorText } from '../api.js';
import { intlLocale } from '../locale.js';
import { formatPrice, menuText } from './merchant-menu-format.js';

const statusLabel: Record<MenuOrderStatus, [string, string]> = {
  new: ['جديد', 'New'],
  accepted: ['بيتجهّز', 'Preparing'],
  ready: ['جاهز', 'Ready'],
  completed: ['اتسلّم', 'Handed over'],
  rejected: ['مرفوض', 'Rejected'],
};
const actionLabel: Record<MenuOrderStatus, [string, string]> = {
  new: ['', ''],
  accepted: ['اقبل الطلب', 'Accept'],
  ready: ['جاهز', 'Ready'],
  completed: ['اتسلّم', 'Handed over'],
  rejected: ['ارفض', 'Reject'],
};
const open = (status: MenuOrderStatus) =>
  status === 'new' || status === 'accepted' || status === 'ready';

/** A short tone for a new order; silent where the browser does not allow sound yet. */
function ring() {
  try {
    const Audio =
      window.AudioContext ??
      (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) return;
    const context = new Audio();
    const tone = context.createOscillator(),
      gain = context.createGain();
    tone.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, context.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.6);
    tone.connect(gain).connect(context.destination);
    tone.start();
    tone.stop(context.currentTime + 0.65);
    tone.onended = () => void context.close();
  } catch {
    /* No sound: the list still shows the order. */
  }
  navigator.vibrate?.([200, 100, 200]);
}

/**
 * Orders customers sent from the shop's menu, for the cashier and the shop's team: a new order
 * rings, and each moves along with one tap (accept, ready, handed over, or reject).
 */
export function MenuOrders({ merchantId, lang }: { merchantId: string; lang: Language }) {
  const ar = lang === 'ar';
  const [orders, setOrders] = useState<StaffMenuOrder[] | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState<string>(),
    [showDone, setShowDone] = useState(false);
  // Only a shop whose live menu takes orders gets the panel.
  const [enabled, setEnabled] = useState(false);
  const seen = useRef<Set<string> | null>(null);
  const generation = useRef(0);
  const load = async () => {
    const mine = ++generation.current;
    try {
      const r = await api<{ orders: StaffMenuOrder[] }>(
        '/merchants/' + merchantId + '/menu-orders',
      );
      if (mine !== generation.current) return;
      const fresh = r.orders.filter((o) => o.status === 'new' && !seen.current?.has(o.id));
      // The first load only learns what is there; later loads ring for orders that arrived since.
      if (seen.current && fresh.length) ring();
      seen.current = new Set(r.orders.map((o) => o.id));
      setOrders(r.orders);
      setError('');
    } catch (e) {
      if (mine === generation.current) setError(errorText(e, lang));
    }
  };
  useEffect(() => {
    let active = true;
    void api<MenuSummary>('/merchants/' + merchantId + '/menu/summary')
      .then((summary) => {
        if (active) setEnabled(summary.published && summary.ordering);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [merchantId]);
  useEffect(() => {
    if (!enabled) return;
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 4000);
    const back = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      generation.current++;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [merchantId, enabled]);
  const move = async (order: StaffMenuOrder, status: MenuOrderStatus) => {
    setBusy(order.id + status);
    setError('');
    try {
      const updated = await api<StaffMenuOrder>(
        '/merchants/' + merchantId + '/menu-orders/' + order.id + '/status',
        { method: 'POST', body: { status } },
      );
      generation.current++;
      setOrders((list) => list?.map((o) => (o.id === updated.id ? updated : o)) ?? null);
    } catch (e) {
      setError(errorText(e, lang));
      if (e instanceof ApiError && e.status === 409) void load();
    } finally {
      setBusy(undefined);
    }
  };
  if (!enabled || !orders) return null;
  const active = orders.filter((o) => open(o.status));
  const done = orders.filter((o) => !open(o.status));
  const time = (at: string) =>
    new Date(at).toLocaleTimeString(intlLocale(lang), { hour: 'numeric', minute: '2-digit' });
  const card = (order: StaffMenuOrder) => (
    <li className={'menu-order ' + order.status} key={order.id} data-order-id={order.id}>
      <div className="menu-order-heading">
        <span className="menu-order-number">#{order.number}</span>
        <div>
          <strong>{order.label || (ar ? 'من غير اسم' : 'No name')}</strong>
          <small>
            {time(order.createdAt)} · {statusLabel[order.status][ar ? 0 : 1]}
          </small>
        </div>
        <bdi className="menu-order-total">{formatPrice(order.total, lang)}</bdi>
      </div>
      <ul className="menu-order-lines">
        {order.lines.map((line, index) => (
          <li key={index}>
            <span>
              <b>
                <bdi>{line.count}×</bdi> {menuText(line.name, lang)}
              </b>
              {line.choices.length > 0 && (
                <small>{line.choices.map((c) => menuText(c, lang)).join(ar ? '، ' : ', ')}</small>
              )}
              {line.note && <small className="menu-order-note">{line.note}</small>}
            </span>
            <bdi>{formatPrice(line.unit * line.count, lang)}</bdi>
          </li>
        ))}
      </ul>
      {order.note && <p className="menu-order-note">{order.note}</p>}
      {menuOrderNext[order.status].length > 0 && (
        <div className="menu-order-actions">
          {menuOrderNext[order.status].map((next) => (
            <button
              key={next}
              type="button"
              className={next === 'rejected' ? 'secondary small' : 'small'}
              disabled={!!busy}
              aria-busy={busy === order.id + next}
              onClick={() => void move(order, next)}
            >
              {actionLabel[next][ar ? 0 : 1]}
            </button>
          ))}
        </div>
      )}
    </li>
  );
  return (
    <section className="panel menu-orders" aria-labelledby="menu-orders-heading">
      <h2 id="menu-orders-heading">
        <Icon name="shop" size={22} /> {ar ? 'طلبات المنيو' : 'Menu orders'}{' '}
        {active.length > 0 && <span className="badge">{active.length}</span>}
      </h2>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {active.length ? (
        <ul className="menu-order-list">{active.map(card)}</ul>
      ) : (
        <p className="muted">
          {ar
            ? 'مفيش طلبات مفتوحة. أول ما زبون يبعت طلب من المنيو هيظهر هنا ويرن.'
            : 'No open orders. A new order from the menu shows here and rings.'}
        </p>
      )}
      {done.length > 0 && (
        <>
          <button
            type="button"
            className="link-button"
            aria-expanded={showDone}
            onClick={() => setShowDone(!showDone)}
          >
            {showDone
              ? ar
                ? 'اخفي الطلبات اللي خلصت'
                : 'Hide finished orders'
              : (ar ? 'الطلبات اللي خلصت' : 'Finished orders') + ' (' + done.length + ')'}
          </button>
          {showDone && <ul className="menu-order-list done">{done.map(card)}</ul>}
        </>
      )}
    </section>
  );
}
