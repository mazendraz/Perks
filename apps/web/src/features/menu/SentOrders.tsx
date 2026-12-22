import { useEffect, useRef, useState } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import { errorText } from '../../api.js';
import { formatPrice } from '../merchant-menu-format.js';
import type { MenuCard } from './MenuParts.js';
import { MenuIcon } from './menu-art.js';
import {
  finalStatus,
  orderText,
  stampRefusal,
  type MenuOrdering,
  type SentOrder,
} from './menu-order.js';

/** Every order this phone sent and still follows, newest first. */
export function SentOrders({
  orders,
  sent,
  update,
  lang,
  card,
  joinLink,
  onStamped,
}: {
  orders: MenuOrdering;
  sent: SentOrder[];
  update: (change: (list: SentOrder[]) => SentOrder[]) => void;
  lang: Language;
  card?: MenuCard;
  /** Where someone without this shop's card gets one, to put the order's stamp on. */
  joinLink?: string;
  onStamped?: () => void;
}) {
  const ar = lang === 'ar';
  const [checkedAt, setCheckedAt] = useState<number>();
  const [checkFailed, setCheckFailed] = useState(false);
  const [checkRun, checkAgain] = useState(0);
  const [busy, setBusy] = useState<string>();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [cancelling, setCancelling] = useState<string>();
  const latest = useRef(sent);
  latest.current = sent;
  const openIds = sent
    .filter((order) => !finalStatus(order.status))
    .map((order) => order.id)
    .join();
  const patch = (id: string, change: Partial<SentOrder>) =>
    update((list) => list.map((order) => (order.id === id ? { ...order, ...change } : order)));
  const note = (id: string, text: string) => setNotes((all) => ({ ...all, [id]: text }));

  // Follow the open orders every few seconds while the page is in view.
  useEffect(() => {
    if (!openIds) return;
    let active = true;
    const check = async () => {
      if (document.hidden) return;
      const open = latest.current.filter((order) => !finalStatus(order.status));
      const answers = await Promise.allSettled(open.map((order) => orders.status(order)));
      if (!active) return;
      setCheckFailed(answers.some((answer) => answer.status === 'rejected'));
      if (answers.some((answer) => answer.status === 'fulfilled')) setCheckedAt(Date.now());
      answers.forEach((answer, at) => {
        if (answer.status !== 'fulfilled') return;
        const now = answer.value,
          was = open[at]!;
        if (now.status === 'ready' && was.status !== 'ready') navigator.vibrate?.([120, 80, 120]);
        if (
          now.status !== was.status ||
          now.paid !== was.paid ||
          now.stamped !== was.stamped ||
          now.readyAt !== (was.readyAt ?? null)
        )
          patch(now.id, {
            status: now.status,
            paid: now.paid,
            stamped: now.stamped,
            rejectReason: now.rejectReason,
            readyAt: now.readyAt,
            branchName: now.branchName ?? was.branchName,
          });
      });
    };
    void check();
    const timer = window.setInterval(() => void check(), 5000);
    const back = () => void check();
    window.addEventListener('online', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [orders, openIds, checkRun]);

  const addStamp = async (order: SentOrder) => {
    if (!card || busy) return;
    setBusy(order.id);
    note(order.id, '');
    try {
      const result = await orders.stamp(order, card.id);
      if (result.outcome === 'awarded') {
        patch(order.id, { stamped: true });
        onStamped?.();
        note(
          order.id,
          result.rewardEarned
            ? ar
              ? 'الختم اتضاف، وكسبت مكافأة! افتح كارتك.'
              : 'Stamp added, and you earned a reward! Open your card.'
            : ar
              ? 'الختم اتضاف على كارتك.'
              : 'The stamp was added to your card.',
        );
      } else {
        if (result.reason === 'already_stamped') patch(order.id, { stamped: true });
        note(order.id, stampRefusal(result.reason, ar));
      }
    } catch (error) {
      note(order.id, errorText(error, lang));
    } finally {
      setBusy(undefined);
    }
  };
  const cancel = async (order: SentOrder) => {
    setBusy(order.id);
    try {
      await orders.cancel(order);
      patch(order.id, { status: 'cancelled' });
    } catch (error) {
      note(order.id, errorText(error, lang));
      checkAgain((n) => n + 1);
    } finally {
      setBusy(undefined);
      setCancelling(undefined);
    }
  };
  if (!sent.length) return null;
  return (
    <section className="mv-sent-orders" aria-label={ar ? 'طلباتي' : 'My orders'}>
      {!!openIds && checkFailed && (
        <p className="mv-sent-stale" role="alert">
          {ar ? 'مش قادرين نحدّث حالة الطلب' : 'Could not update the order'}
          {checkedAt
            ? (ar ? '، آخر تحديث ' : ', last updated ') +
              new Date(checkedAt).toLocaleTimeString(ar ? 'ar-EG' : 'en-GB', {
                hour: 'numeric',
                minute: '2-digit',
              })
            : ''}{' '}
          <button type="button" className="mv-sent-retry" onClick={() => checkAgain((n) => n + 1)}>
            {ar ? 'حاول تاني' : 'Try again'}
          </button>
        </p>
      )}
      {sent.map((order) => (
        <div
          key={order.id}
          className={'mv-sent-order ' + order.status}
          role="status"
          aria-live="polite"
        >
          <span className="mv-sent-number">
            <small>{ar ? 'طلب رقم' : 'Order'}</small>
            <b>#{order.number}</b>
          </span>
          <span className="mv-sent-copy">
            <strong>{orderText(order, ar)}</strong>
            <bdi>
              {formatPrice(order.total, lang)}
              {order.paid ? (ar ? ' · اتدفع' : ' · Paid') : ''}
              {order.branchName ? ' · ' + order.branchName : ''}
            </bdi>
            {order.status === 'new' &&
              !order.paid &&
              (cancelling === order.id ? (
                <span className="mv-sent-confirm">
                  <button
                    type="button"
                    className="mv-sent-retry"
                    disabled={busy === order.id}
                    onClick={() => void cancel(order)}
                  >
                    {ar ? 'أيوه، الغي الطلب' : 'Yes, cancel it'}
                  </button>
                  <button
                    type="button"
                    className="mv-sent-retry"
                    onClick={() => setCancelling(undefined)}
                  >
                    {ar ? 'لأ، سيبه' : 'Keep it'}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="mv-sent-retry"
                  onClick={() => setCancelling(order.id)}
                >
                  {ar ? 'الغي الطلب' : 'Cancel order'}
                </button>
              ))}
            {order.paid && !order.stamped && card && (
              <button
                type="button"
                className="mv-sent-stamp"
                disabled={!!busy}
                aria-busy={busy === order.id}
                onClick={() => void addStamp(order)}
              >
                {ar ? 'ضيف ختم الطلب ده على كارتي' : 'Add this order’s stamp to my card'}
              </button>
            )}
            {order.paid && !order.stamped && !card && joinLink && (
              <a className="mv-sent-stamp" href={joinLink}>
                {ar
                  ? 'خد كارت الولاء وضيف ختم الطلب ده'
                  : 'Get the loyalty card and add this order’s stamp'}
              </a>
            )}
            {notes[order.id] && <small className="mv-sent-note">{notes[order.id]}</small>}
          </span>
          {finalStatus(order.status) && (
            <button
              type="button"
              className="mv-sent-close"
              aria-label={ar ? 'اقفل' : 'Close'}
              onClick={() => update((list) => list.filter((entry) => entry.id !== order.id))}
            >
              <MenuIcon name="close" size={18} />
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
