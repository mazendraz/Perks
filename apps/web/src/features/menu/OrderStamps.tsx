import { useMemo, useState } from 'react';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import {
  keepOrders,
  menuOrdering,
  savedOrders,
  stampWaiting,
  type SentOrder,
} from './menu-order.js';
import { useOrderFollow, useOrderStamp } from './order-follow.js';

/**
 * On the loyalty card: the stamp of an order this phone sent from the shop's menu. The card opened
 * for the order gets it by itself once the order is paid; an older card has a button.
 */
export function OrderStamps({
  code,
  membershipId,
  lang,
  onStamped,
}: {
  code: string;
  membershipId: string;
  lang: Language;
  onStamped: () => void;
}) {
  const ar = lang === 'ar';
  const orders = useMemo(() => menuOrdering(code), [code]);
  const [sent, setSent] = useState<SentOrder[]>(() => savedOrders(code));
  const update = (change: (list: SentOrder[]) => SentOrder[]) =>
    setSent((list) => {
      const next = change(list);
      keepOrders(code, next);
      return next;
    });
  useOrderFollow(orders, sent, update);
  const { stamping, notes, addStamp } = useOrderStamp({
    orders,
    sent,
    update,
    membershipId,
    lang,
    onStamped,
  });
  const shown = sent.filter(
    (order) =>
      notes[order.id] || (stampWaiting(order) && (order.paid || order.claim === membershipId)),
  );
  if (!shown.length) return null;
  return (
    <section className="order-stamps" aria-label={ar ? 'أختام طلباتك' : 'Stamps from your orders'}>
      {shown.map((order) => (
        <div key={order.id} className="order-stamp" role="status">
          <span>
            <strong>{(ar ? 'طلب ' : 'Order ') + '#' + order.number}</strong>
            <small>
              {notes[order.id] ||
                (stamping === order.id
                  ? ar
                    ? 'بنضيف الختم…'
                    : 'Adding the stamp…'
                  : order.paid
                    ? ar
                      ? 'اتدفع، وختمه مستنيك.'
                      : 'Paid, and its stamp is waiting for you.'
                    : ar
                      ? 'ختمه هيتضاف هنا لوحده بعد ما الكاشير يستلم الفلوس.'
                      : 'Its stamp is added here once the cashier takes the payment.')}
            </small>
          </span>
          {order.paid && stampWaiting(order) && order.claim !== membershipId && (
            <button
              type="button"
              className="primary small"
              disabled={!!stamping}
              aria-busy={stamping === order.id}
              onClick={() => void addStamp(order)}
            >
              {ar ? 'ضيف الختم' : 'Add stamp'}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
