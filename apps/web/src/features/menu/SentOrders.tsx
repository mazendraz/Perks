import { useState } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import { errorText } from '../../api.js';
import { formatPrice, menuText } from '../merchant-menu-format.js';
import type { MenuCard } from './MenuParts.js';
import { MenuIcon } from './menu-art.js';
import {
  finalStatus,
  orderText,
  stampWaiting,
  type MenuOrdering,
  type SentOrder,
} from './menu-order.js';
import { useOrderFollow, useOrderStamp } from './order-follow.js';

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
  joinLink?: (order: SentOrder) => string;
  onStamped?: () => void;
}) {
  const ar = lang === 'ar';
  const [busy, setBusy] = useState<string>();
  const [cancelling, setCancelling] = useState<string>();
  const [open, setOpen] = useState<string>();
  const { following, checkedAt, checkFailed, checkAgain } = useOrderFollow(orders, sent, update);
  const { stamping, notes, note, addStamp } = useOrderStamp({
    orders,
    sent,
    update,
    membershipId: card?.id,
    lang,
    onStamped,
  });
  const patch = (id: string, change: Partial<SentOrder>) =>
    update((list) => list.map((order) => (order.id === id ? { ...order, ...change } : order)));
  const cancel = async (order: SentOrder) => {
    setBusy(order.id);
    try {
      await orders.cancel(order);
      patch(order.id, { status: 'cancelled' });
    } catch (error) {
      note(order.id, errorText(error, lang));
      checkAgain();
    } finally {
      setBusy(undefined);
      setCancelling(undefined);
    }
  };
  if (!sent.length) return null;
  return (
    <section className="mv-sent-orders" aria-label={ar ? 'طلباتي' : 'My orders'}>
      {following && checkFailed && (
        <p className="mv-sent-stale" role="alert">
          {ar ? 'مش قادرين نحدّث حالة الطلب' : 'Could not update the order'}
          {checkedAt
            ? (ar ? '، آخر تحديث ' : ', last updated ') +
              new Date(checkedAt).toLocaleTimeString(ar ? 'ar-EG' : 'en-GB', {
                hour: 'numeric',
                minute: '2-digit',
              })
            : ''}{' '}
          <button type="button" className="mv-sent-retry" onClick={checkAgain}>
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
            {!!order.lines?.length && (
              <button
                type="button"
                className="mv-sent-items"
                aria-expanded={open === order.id}
                onClick={() => setOpen(open === order.id ? undefined : order.id)}
              >
                {ar ? 'شوف الأصناف' : 'See the items'}
                <MenuIcon name="chevron" size={16} />
              </button>
            )}
            {open === order.id && (
              <ul className="mv-sent-lines">
                {order.lines?.map((line, at) => (
                  <li key={at}>
                    <span>
                      <bdi>{line.count}×</bdi> <bdi>{menuText(line.name, lang)}</bdi>
                      {(line.choices.length > 0 || line.note) && (
                        <small dir="auto">
                          {[...line.choices.map((c) => menuText(c, lang)), line.note]
                            .filter(Boolean)
                            .join(ar ? '، ' : ', ')}
                        </small>
                      )}
                    </span>
                    <bdi>{formatPrice(line.unit * line.count, lang)}</bdi>
                  </li>
                ))}
              </ul>
            )}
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
            {order.paid && stampWaiting(order) && card && (
              <button
                type="button"
                className="mv-sent-stamp"
                disabled={!!stamping}
                aria-busy={stamping === order.id}
                onClick={() => void addStamp(order)}
              >
                {ar ? 'ضيف ختم الطلب ده على كارتي' : 'Add this order’s stamp to my card'}
              </button>
            )}
            {order.paid && stampWaiting(order) && !card && joinLink && (
              <a className="mv-sent-stamp" href={joinLink(order)}>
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
