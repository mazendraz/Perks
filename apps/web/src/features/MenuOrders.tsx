import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../../../packages/ui/src/Icon.js';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type {
  MenuOrderStatus,
  MenuRejectReason,
  StaffMenuOrder,
} from '../../../../packages/contracts/src/menu-order.js';
import {
  menuOrderPayable,
  menuOrderPaymentUndoable,
  menuOrderSteps,
  menuReadyMinutes,
  menuRejectReasons,
} from '../../../../packages/contracts/src/menu-order.js';
import type { MenuSummary } from '../../../../packages/contracts/src/merchant-menu.js';
import { api, ApiError, errorText } from '../api.js';
import { arCount, intlLocale } from '../locale.js';
import { formatPrice, menuText } from './merchant-menu-format.js';
import { MenuDeskPanel } from './MenuDeskPanel.js';
import { ring, soundReady, useQueueAlerts } from './queue-alert.js';

const statusLabel: Record<MenuOrderStatus, [string, string]> = {
  new: ['جديد', 'New'],
  accepted: ['بيتجهّز', 'Preparing'],
  ready: ['جاهز', 'Ready'],
  completed: ['اتسلّم', 'Handed over'],
  rejected: ['مرفوض', 'Rejected'],
  cancelled: ['الزبون لغاه', 'Cancelled by the customer'],
};
const actionLabel: Record<MenuOrderStatus, [string, string]> = {
  new: ['', ''],
  accepted: ['اقبل الطلب', 'Accept'],
  ready: ['بقى جاهز', 'Mark ready'],
  completed: ['سلّمته للزبون', 'Hand over'],
  rejected: ['ارفض', 'Reject'],
  cancelled: ['', ''],
};
const reasonLabel: Record<MenuRejectReason, [string, string]> = {
  sold_out: ['صنف خلص', 'Item sold out'],
  closed: ['قفلنا الطلبات', 'We closed orders'],
  busy: ['زحمة ومش هنلحق', 'Too busy'],
  other: ['سبب تاني', 'Another reason'],
};
/** What the counter works on, in the order it happens; all three are on screen together. */
const STAGES = ['new', 'accepted', 'ready'] as const;
const stageLabel: Record<(typeof STAGES)[number], [string, string]> = {
  new: ['جديد', 'New'],
  accepted: ['بيتجهّز', 'Preparing'],
  ready: ['جاهز', 'Ready'],
};
const POLL_MS = 4000;
// At the counter a new order rings again until somebody accepts or rejects it.
const RING_AGAIN_MS = 8000;
// The menu's own switch (published, takes orders) changes rarely: checked now and then.
const SUMMARY_MS = 60_000;

/** Cards slide from where they were to where they are, so a changed order is seen moving. */
function useMovingCards(root: React.RefObject<HTMLElement | null>, places: string) {
  const before = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const box = root.current?.getBoundingClientRect();
    const now = new Map<string, { x: number; y: number }>();
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    root.current?.querySelectorAll<HTMLElement>('[data-order-id]').forEach((card) => {
      const id = card.dataset.orderId!;
      const rect = card.getBoundingClientRect();
      // Measured inside the board, so scrolling the page is not a move.
      const at = { x: rect.left - box!.left, y: rect.top - box!.top };
      now.set(id, at);
      const was = before.current.get(id);
      if (calm || !was || !card.animate) return;
      if (Math.abs(was.x - at.x) < 2 && Math.abs(was.y - at.y) < 2) return;
      card.animate(
        [{ transform: `translate(${was.x - at.x}px, ${was.y - at.y}px)` }, { transform: 'none' }],
        { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    });
    before.current = now;
  }, [places]);
}

/** Whether the cashier can see this order's card right now: on screen, below the page's header. */
function cardInView(id: string) {
  const card = document.querySelector<HTMLElement>(`[data-order-id="${CSS.escape(id)}"]`);
  if (!card?.offsetParent) return false;
  const { top, bottom } = card.getBoundingClientRect();
  return bottom > 130 && top < window.innerHeight - 60;
}

/** What the customer asked for in words, boxed so it is not missed while preparing. */
const CustomerNote = ({ text, lang }: { text: string; lang: Language }) => (
  <p className="menu-order-note">
    <small>{lang === 'ar' ? 'ملاحظة الزبون' : 'Customer note'}</small>
    <strong dir="auto">{text}</strong>
  </p>
);

type OrdersPage = {
  orders: StaffMenuOrder[];
  openCount: number;
  finished: StaffMenuOrder[];
  moreFinished: boolean;
  at: string;
};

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
  onWaiting,
  onShow,
}: {
  merchantId: string;
  lang: Language;
  branch?: string;
  /** New orders waiting, for the counter's tab; null while this shop has no orders to show. */
  onWaiting?: (count: number | null) => void;
  /** Bring this list on screen, when it shares the page with another tab. */
  onShow?: () => void;
}) {
  const ar = lang === 'ar';
  const [page, setPage] = useState<OrdersPage | null>(null),
    [older, setOlder] = useState<StaffMenuOrder[]>([]),
    [moreOlder, setMoreOlder] = useState(false),
    [error, setError] = useState(''),
    [failing, setFailing] = useState(false),
    [busy, setBusy] = useState<string>(),
    [showDone, setShowDone] = useState(false),
    // The order whose "ready in" or "why" choices are open.
    [asking, setAsking] = useState<{ id: string; what: 'accept' | 'reject' } | null>(null);
  const [alerts, setAlerts] = useQueueAlerts();
  const branchRef = useRef(branch);
  branchRef.current = branch;
  // Whether the live menu takes orders: null until known. Open orders are shown either way.
  const [ordering, setOrdering] = useState<boolean | null>(null);
  const [retryRun, retryNow] = useState(0);
  // New orders that arrived while the cashier was further down the page or on the other tab.
  const [unseen, setUnseen] = useState<string[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const generation = useRef(0);
  const load = async () => {
    const mine = ++generation.current;
    try {
      const r = await api<OrdersPage>('/merchants/' + merchantId + '/menu-orders');
      if (mine !== generation.current) return;
      const fresh = r.orders.filter(
        (o) =>
          o.status === 'new' &&
          !seen.current?.has(o.id) &&
          (!branchRef.current || !o.branchId || o.branchId === branchRef.current),
      );
      // The first load only learns what is there; later loads ring for orders that arrived since.
      if (seen.current && fresh.length) {
        ring();
        if (branchRef.current) setUnseen((ids) => [...ids, ...fresh.map((o) => o.id)]);
      }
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
    // The counter keeps listening behind another tab too: an order must ring wherever they are.
    const timer = window.setInterval(() => {
      if (!document.hidden || branchRef.current) void load();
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
  const act = async (
    order: StaffMenuOrder,
    what: MenuOrderStatus | 'paid' | 'undo',
    extra: { reason?: MenuRejectReason; minutes?: number } = {},
  ) => {
    setBusy(order.id + what);
    setError('');
    try {
      const updated = await api<StaffMenuOrder>(
        '/merchants/' +
          merchantId +
          '/menu-orders/' +
          order.id +
          (what === 'paid' ? '/payment' : what === 'undo' ? '/payment/undo' : '/status'),
        {
          method: 'POST',
          body: what === 'paid' || what === 'undo' ? {} : { status: what, ...extra },
        },
      );
      setAsking(null);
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
  // The newest order comes first among the new ones, so it is always on screen; what is being
  // prepared or waiting for pick-up keeps the order it came in.
  const staged = STAGES.map((stage) => {
    const orders = active.filter((o) => o.status === stage);
    return { stage, orders: stage === 'new' ? orders.reverse() : orders };
  });
  const board = useRef<HTMLDivElement>(null);
  useMovingCards(board, staged.map((s) => s.orders.map((o) => o.id).join()).join('|'));
  const done = mineOnly([...(page?.finished ?? []), ...older]);
  const waiting = active.filter((o) => o.status === 'new').length;
  const hidden =
    (!page && (!failing || ordering === false)) ||
    (!!page && ordering !== true && !page.openCount && !done.length);
  useEffect(() => onWaiting?.(hidden ? null : waiting), [hidden, waiting]);
  // An order leaves the notice once its card was on screen, or once somebody handled it.
  const newIds = active
    .filter((o) => o.status === 'new')
    .map((o) => o.id)
    .join();
  useLayoutEffect(() => {
    if (!unseen.length) return;
    const check = () =>
      setUnseen((ids) => {
        const left = ids.filter((id) => newIds.split(',').includes(id) && !cardInView(id));
        return left.length === ids.length ? ids : left;
      });
    check();
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [unseen, newIds]);
  const showUnseen = () => {
    const id = unseen[unseen.length - 1]!;
    onShow?.();
    // After the orders tab is on the page.
    setTimeout(() => {
      const card = document.querySelector<HTMLElement>(`[data-order-id="${CSS.escape(id)}"]`);
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      card?.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
      card?.focus({ preventScroll: true });
      setUnseen([]);
    }, 50);
  };
  useEffect(() => {
    if (!branch || !waiting || !alerts) return;
    const timer = window.setInterval(() => ring(), RING_AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [branch, waiting > 0, alerts]);
  // Nothing to show for a shop whose menu does not take orders and has nothing open.
  if (hidden) return null;
  const hasOlder = older.length ? moreOlder : !!page?.moreFinished;
  const time = (at: string) =>
    new Date(at).toLocaleTimeString(intlLocale(lang), { hour: 'numeric', minute: '2-digit' });
  const card = (order: StaffMenuOrder) => {
    const steps = menuOrderSteps(order);
    const payable = menuOrderPayable(order);
    return (
      <li
        className={'menu-order ' + order.status}
        key={order.id}
        data-order-id={order.id}
        tabIndex={-1}
      >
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
          {menuOrderPaymentUndoable(order) && (
            <button
              type="button"
              className="text-button small"
              disabled={!!busy}
              onClick={() => void act(order, 'undo')}
            >
              {ar ? 'غلطة؟ الغي الدفع' : 'By mistake? Undo'}
            </button>
          )}
        </p>
        {order.status === 'accepted' && order.readyAt && (
          <p className="menu-order-ready-at">
            {(ar ? 'وعدت الزبون بيه الساعة ' : 'Promised for ') + time(order.readyAt)}
          </p>
        )}
        {order.status === 'rejected' && order.rejectReason && (
          <p className="menu-order-ready-at">{reasonLabel[order.rejectReason][ar ? 0 : 1]}</p>
        )}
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
              </span>
              <bdi>{formatPrice(line.unit * line.count, lang)}</bdi>
              {line.note && <CustomerNote text={line.note} lang={lang} />}
            </li>
          ))}
        </ul>
        {order.note && <CustomerNote text={order.note} lang={lang} />}
        {asking?.id === order.id && (
          <div className="menu-order-ask" role="group" aria-labelledby={'ask-' + order.id}>
            <p id={'ask-' + order.id}>
              {asking.what === 'accept'
                ? ar
                  ? 'جاهز خلال قد إيه؟'
                  : 'Ready in how long?'
                : ar
                  ? 'هترفض ليه؟ الزبون هيشوف السبب.'
                  : 'Why reject it? The customer sees the reason.'}
            </p>
            <div className="menu-desk-choices">
              {asking.what === 'accept' ? (
                <>
                  {menuReadyMinutes.map((minutes) => (
                    <button
                      key={minutes}
                      type="button"
                      className="secondary"
                      disabled={!!busy}
                      onClick={() => void act(order, 'accepted', { minutes })}
                    >
                      {ar ? `${minutes} د` : `${minutes} min`}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="primary"
                    disabled={!!busy}
                    onClick={() => void act(order, 'accepted')}
                  >
                    {ar ? 'اقبل من غير وقت' : 'Accept, no time'}
                  </button>
                </>
              ) : (
                menuRejectReasons.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    className="danger-outline"
                    disabled={!!busy}
                    onClick={() => void act(order, 'rejected', { reason })}
                  >
                    {reasonLabel[reason][ar ? 0 : 1]}
                  </button>
                ))
              )}
              <button
                type="button"
                className="text-button"
                disabled={!!busy}
                onClick={() => setAsking(null)}
              >
                {ar ? 'رجوع' : 'Back'}
              </button>
            </div>
          </div>
        )}
        {asking?.id !== order.id && (steps.length > 0 || payable) && (
          <div className="menu-order-actions">
            {payable && (
              <button
                type="button"
                className={order.status === 'ready' ? 'primary' : 'secondary'}
                disabled={!!busy}
                aria-busy={busy === order.id + 'paid'}
                onClick={() => void act(order, 'paid')}
              >
                {ar
                  ? `استلمت ${formatPrice(order.total, lang).replace('ج.م', 'جنيه')}؟`
                  : `Mark ${formatPrice(order.total, lang)} as paid`}
              </button>
            )}
            {steps.map((next) => (
              <button
                key={next}
                type="button"
                className={
                  next === 'rejected'
                    ? 'danger-outline'
                    : order.status === 'ready' || next !== 'completed'
                      ? 'primary'
                      : 'secondary'
                }
                disabled={!!busy}
                aria-busy={busy === order.id + next}
                onClick={() =>
                  next === 'accepted'
                    ? setAsking({ id: order.id, what: 'accept' })
                    : next === 'rejected'
                      ? setAsking({ id: order.id, what: 'reject' })
                      : void act(order, next)
                }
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
    <section
      className="panel menu-orders"
      data-guide="cashier-menu-orders"
      aria-labelledby="menu-orders-heading"
    >
      {createPortal(
        <div className="order-arrived" role="status">
          {unseen.length > 0 && (
            <button type="button" onClick={showUnseen}>
              <Icon name="shop" size={20} />
              <span>
                <strong>
                  {unseen.length > 1
                    ? ar
                      ? `${arCount(unseen.length, 'request')} جداد`
                      : `${unseen.length} new orders`
                    : (ar ? 'طلب جديد #' : 'New order #') +
                      (active.find((o) => o.id === unseen[0])?.number ?? '')}
                </strong>
                <small>{ar ? 'دوس عشان تشوفه' : 'Tap to see it'}</small>
              </span>
              <span aria-hidden="true">↑</span>
            </button>
          )}
        </div>,
        document.body,
      )}
      <div className="menu-orders-head">
        <h2 id="menu-orders-heading">
          <Icon name="shop" size={22} /> {ar ? 'طلبات المنيو' : 'Menu orders'}{' '}
          {active.length > 0 && <span className="badge">{active.length}</span>}
        </h2>
        {branch && ordering && (
          <MenuDeskPanel merchantId={merchantId} lang={lang} branch={branch} compact />
        )}
      </div>
      <div className="menu-orders-sync">
        <label className="checkbox-label">
          <input type="checkbox" checked={alerts} onChange={(e) => setAlerts(e.target.checked)} />
          {ar ? 'صوت على الشاشة دي لما طلب يوصل' : 'Sound on this screen for new orders'}
        </label>
        {branch && alerts && waiting > 0 && !soundReady() && (
          <span className="menu-orders-tap" role="status">
            {ar ? 'دوس في أي حتة مرة عشان الصوت يشتغل' : 'Tap anywhere once to allow the sound'}
          </span>
        )}
        {!failing && page && (
          <small className="menu-orders-updated">
            {(ar ? 'آخر تحديث ' : 'Updated ') + time(page.at)}
          </small>
        )}
      </div>
      <p className={'menu-orders-sync' + (failing ? ' failing' : '')} role="status">
        {failing
          ? (ar ? 'مش قادرين نوصل للطلبات، بنحاول تاني لوحدنا' : 'Cannot reach orders, retrying') +
            (page ? (ar ? ' · آخر تحديث ' : ' · last updated ') + time(page.at) : '')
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
        <div className="menu-board" ref={board}>
          {staged.map(({ stage, orders }) => (
            <section
              key={stage}
              className={'menu-board-stage ' + stage + (orders.length ? '' : ' none')}
              aria-labelledby={'menu-stage-' + stage}
            >
              <h3 id={'menu-stage-' + stage}>
                {stageLabel[stage][ar ? 0 : 1]} <b>{orders.length}</b>
              </h3>
              {orders.length > 0 && <ul className="menu-order-list">{orders.map(card)}</ul>}
            </section>
          ))}
        </div>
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
