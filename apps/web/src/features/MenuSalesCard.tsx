import { useEffect, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type { MenuSales } from '../../../../packages/contracts/src/menu-order.js';
import { api } from '../api.js';
import { formatPrice } from './merchant-menu-format.js';

/** Money recorded on menu orders today: the owner's end-of-day check, by cashier and branch. */
export function MenuSalesCard({ merchantId, lang }: { merchantId: string; lang: Language }) {
  const ar = lang === 'ar';
  const [sales, setSales] = useState<MenuSales | null>(null);
  useEffect(() => {
    let active = true;
    const load = () =>
      void api<MenuSales>('/merchants/' + merchantId + '/menu-orders/sales')
        .then((next) => active && setSales(next))
        .catch(() => {
          /* The day's total is extra: the orders themselves still show. */
        });
    load();
    const timer = window.setInterval(() => {
      if (!document.hidden) load();
    }, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [merchantId]);
  if (!sales || (!sales.count && !sales.unpaid)) return null;
  const rows = [
    ...(sales.branches.length > 1 ? sales.branches : []),
    ...(sales.staff.length > 1 ? sales.staff : []),
  ];
  return (
    <section className="panel menu-sales" aria-labelledby="menu-sales-heading">
      <h2 id="menu-sales-heading">
        {ar ? 'فلوس طلبات المنيو النهارده' : 'Menu order money today'}
      </h2>
      <p className="menu-sales-total">
        <bdi>{formatPrice(sales.total, lang)}</bdi>
        <small>
          {ar
            ? sales.count === 1
              ? 'طلب واحد مدفوع'
              : `الطلبات المدفوعة: ${sales.count}`
            : `${sales.count} paid orders`}
          {sales.unpaid > 0 &&
            (ar ? ` · لسه ما اتدفعش: ${sales.unpaid}` : ` · ${sales.unpaid} not paid yet`)}
        </small>
      </p>
      {rows.length > 0 && (
        <ul className="menu-sales-rows">
          {rows.map((row, at) => (
            <li key={at}>
              <span>
                {row.name} <small>({row.count})</small>
              </span>
              <bdi>{formatPrice(row.total, lang)}</bdi>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
