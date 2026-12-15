import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../../../packages/ui/src/Icon.js';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type {
  MenuOrderStatus,
  StaffMenuOrder,
} from '../../../../packages/contracts/src/menu-order.js';
import { menuOrderPayable, menuOrderSteps } from '../../../../packages/contracts/src/menu-order.js';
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
const POLL_MS = 4000;
// The menu's own switch (published, takes orders) changes rarely: checked now and then.
const SUMMARY_MS = 60_000;

type OrdersPage = {
  orders: StaffMenuOrder[];
  openCount: number;
  finished: StaffMenuOrder[];
  moreFinished: boolean;
  at: string;
};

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
 * rings; each is accepted, prepared, paid and handed over (or rejected before payment). The
 * screen always says when it last heard from the server, and keeps retrying on its own.
 * `branch` limits the list to the cashier's chosen branch; the owner sees every branch.
 */
export function MenuOrders({
  merchantId,
  lang,
  branch,
}: {
  merchantId: string;
  lang: Language;
  branch?: string;
}) {
  const ar = lang === 'ar';
  const [page, setPage] = useState<OrdersPage | null>(null),
    [older, setOlder] = useState<StaffMenuOrder[]>([]),
    [moreOlder, setMoreOlder] = useState(false),
    [error, setError] = useState(''),
    [failing, setFailing] = useState(false),
    [busy, setBusy] = useState<string>(),
    [showDone, setShowDone] = useState(false);
  // Whether the live menu takes orders: null until known. Open orders are shown either way.
  const [ordering, setOrdering] = useState<boolean | null>(null);
  const [retryRun, retryNow] = useState(0);
  const seen = useRef<Set<string> | null>(null);
  const generation = useRef(0);
  const load = async () => {
    const mine = ++generation.current;
    try {
      const r = await api<OrdersPage>('/merchants/' + merchantId + '/menu-orders');
      if (mine !== generation.current) return;
      const fresh = r.orders.filter((o) => o.status === 'new' && !seen.current?.has(o.id));
      // The first load only learns what is there; later loads ring for orders that arrived since.
      if (seen.current && fresh.length) ring();
      seen.current = new Set(r.orders.map((o) => o.id));
      setPage(r);
      setFailing(false);
    } catch (e) {
      if (mine === generation.current) {
        setFailing(true);
        setError(errorText(e, lang));
      }
    }
  };
  const loadSummary = async () => {
    try {
      const summary = await api<MenuSummary>('/merchants/' + merchantId + '/menu/summary');
      setOrdering(summary.published && summary.ordering);
    } catch {
      /* Unknown for now: the orders list itself still loads and says if it cannot. */
    }
  };
  useEffect(() => {
    let active = true;
    void loadSummary();
    const summaryTimer = window.setInterval(() => {
      if (active && !document.hidden) void loadSummary();
    }, SUMMARY_MS);
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, POLL_MS);
    const back = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', back);
    return () => {
      active = false;
      generation.current++;
      window.clearInterval(timer);
      window.clearInterval(summaryTimer);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', back);
    };
  }, [merchantId, retryRun]);
  const replace = (updated: StaffMenuOrder) => {
    generation.current++;
    setPage((current) =>
      current
        ? { ...current, orders: current.orders.map((o) => (o.id === updated.id ? updated : o)) }
        : current,
    );
    void load();
  };
  const act = async (order: StaffMenuOrder, what: MenuOrderStatus | 'paid') => {
    setBusy(order.id + what);
    setError('');
    try {
      const updated = await api<StaffMenuOrder>(
        '/merchants/' +
          merchantId +
          '/menu-orders/' +
          order.id +
          (what === 'paid' ? '/payment' : '/status'),
        what === 'paid' ? { method: 'POST', body: {} } : { method: 'POST', body: { status: what } },
      );
      replace(updated);
    } catch (e) {
      setError(errorText(e, lang));
      if (e instanceof ApiError && e.status === 409) void load();
    } finally {
      setBusy(undefined);
    }
  };
  const loadOlder = async () => {
    const all = [...(page?.finished ?? []), ...older];
    const last = all[all.length - 1];
    if (!last) return;
    try {
      const r = await api<OrdersPage>(
        '/merchants/' + merchantId + '/menu-orders?before=' + encodeURIComponent(last.updatedAt),
      );
      setOlder((list) => [...list, ...r.finished]);
      setMoreOlder(r.moreFinished);
    } catch (e) {
      setError(errorText(e, lang));
    }
  };
  const mineOnly = (list: StaffMenuOrder[]) =>
    branch ? list.filter((o) => !o.branchId || o.branchId === branch) : list;
  const active = mineOnly(page?.orders ?? []);
  const done = mineOnly([...(page?.finished ?? []), ...older]);
  // Nothing to show for a shop whose menu does not take orders and has nothing open.
  if (!page && (!failing || ordering === false)) return null;
  if (page && ordering !== true && !page.openCount && !done.length) return null;
  const hasOlder = older.length ? moreOlder : !!page?.moreFinished;
  const time = (at: string) =>
    new Date(at).toLocaleTimeString(intlLocale(lang), { hour: 'numeric', minute: '2-digit' });
  const card = (order: StaffMenuOrder) => {
    const steps = menuOrderSteps(order);
    const payable = menuOrderPayable(order);
    return (
      <li className={'menu-order ' + order.status} key={order.id} data-order-id={order.id}>
        <div className="menu-order-heading">
          <span className="menu-order-number">#{order.number}</span>
          <div>
            <strong>{order.label || (ar ? 'من غير اسم' : 'No name')}</strong>
            <small>
              {time(order.createdAt)} · {statusLabel[order.status][ar ? 0 : 1]}
              {order.branchName ? ' · ' + order.branchName : ''}
            </small>
          </div>
          <bdi className="menu-order-total">{formatPrice(order.total, lang)}</bdi>
        </div>
        <p className={'menu-order-payment' + (order.paid ? ' paid' : '')}>
          {order.paid
            ? (ar ? 'اتدفع' : 'Paid') +
              (order.paidAt ? ' · ' + time(order.paidAt) : '') +
              (order.stamped ? (ar ? ' · اتضاف ختم' : ' · Stamp added') : '')
            : ar
              ? 'لسه ما اتدفعش'
              : 'Not paid yet'}
        </p>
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
        {(steps.length > 0 || payable) && (
          <div className="menu-order-actions">
            {payable && (
              <button
                type="button"
                className="small"
                disabled={!!busy}
                aria-busy={busy === order.id + 'paid'}
                onClick={() => void act(order, 'paid')}
              >
                {(ar ? 'اتدفع ' : 'Paid ') + formatPrice(order.total, lang)}
              </button>
            )}
            {steps.map((next) => (
              <button
                key={next}
                type="button"
                className={next === 'rejected' ? 'secondary small' : 'small'}
                disabled={!!busy}
                aria-busy={busy === order.id + next}
                onClick={() => void act(order, next)}
              >
                {actionLabel[next][ar ? 0 : 1]}
              </button>
            ))}
          </div>
        )}
      </li>
    );
  };
  return (
    <section className="panel menu-orders" aria-labelledby="menu-orders-heading">
      <h2 id="menu-orders-heading">
        <Icon name="shop" size={22} /> {ar ? 'طلبات المنيو' : 'Menu orders'}{' '}
        {active.length > 0 && <span className="badge">{active.length}</span>}
      </h2>
      <p className={'menu-orders-sync' + (failing ? ' failing' : '')} role="status">
        {failing
          ? (ar ? 'مش قادرين نوصل للطلبات، بنحاول تاني لوحدنا' : 'Cannot reach orders, retrying') +
            (page ? (ar ? ' · آخر تحديث ' : ' · last updated ') + time(page.at) : '')
          : page
            ? (ar ? 'آخر تحديث ' : 'Updated ') + time(page.at)
            : ''}
        {failing && (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setError('');
              retryNow((n) => n + 1);
            }}
          >
            {ar ? 'حاول دلوقتي' : 'Retry now'}
          </button>
        )}
      </p>
      {ordering === false && page && page.openCount > 0 && (
        <p className="muted">
          {ar
            ? 'المنيو مش بياخد طلبات جديدة دلوقتي، بس الطلبات المفتوحة دي لسه محتاجة تخلص.'
            : 'The menu is not taking new orders now, but these open orders still need handling.'}
        </p>
      )}
      {error && !failing && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {page && page.openCount > page.orders.length && (
        <p className="notice" role="status">
          {ar
            ? `فيه ${page.openCount} طلب مفتوح، ظاهر منهم أقدم ${page.orders.length}. خلّص القديم الأول.`
            : `${page.openCount} orders are open; the oldest ${page.orders.length} are shown. Handle those first.`}
        </p>
      )}
      {active.length ? (
        <ul className="menu-order-list">{active.map(card)}</ul>
      ) : page ? (
        <p className="muted">
          {ar
            ? 'مفيش طلبات مفتوحة. أول ما زبون يبعت طلب من المنيو هيظهر هنا ويرن.'
            : 'No open orders. A new order from the menu shows here and rings.'}
        </p>
      ) : null}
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
          {showDone && (
            <>
              <ul className="menu-order-list done">{done.map(card)}</ul>
              {hasOlder && (
                <button type="button" className="link-button" onClick={() => void loadOlder()}>
                  {ar ? 'طلبات أقدم' : 'Older orders'}
                </button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
