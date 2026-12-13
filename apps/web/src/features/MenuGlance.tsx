import { useEffect, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import type { MenuStats, MenuSummary } from '../../../../packages/contracts/src/merchant-menu.js';
import { ActionLabel, Icon } from '../../../../packages/ui/src/Icon.js';
import { api } from '../api.js';
import { arCount, intlLocale } from '../locale.js';
import { GuideSays } from '../guide/GuideSays.js';
import { MORE } from '../guide/guides.js';

/** Reads the menu at a glance; `null` while loading or for a shop without the menu. */
export function useMenuSummary(merchantId: string, enabled = true) {
  const [data, setData] = useState<MenuSummary | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const read = () =>
      api<MenuSummary>('/merchants/' + merchantId + '/menu/summary')
        .then((value) => {
          if (active) setData(value);
        })
        .catch(() => {
          /* The menu panel is extra; the page works without it. */
        });
    void read();
    const visible = () => {
      if (!document.hidden) void read();
    };
    document.addEventListener('visibilitychange', visible);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', visible);
    };
  }, [merchantId, enabled]);
  return data;
}

/**
 * The digital menu on the overview and the cashier screen: is it live, how big is it, and its
 * link and QR to show a customer. Only the owner gets the button into the editor.
 */
export function MenuGlance({
  merchantId,
  lang,
  view,
  onEdit,
  summary,
}: {
  merchantId: string;
  lang: Language;
  view: 'owner' | 'team' | 'cashier';
  onEdit?: () => void;
  /** Already read by the page; otherwise the panel reads it itself. */
  summary?: MenuSummary | null;
}) {
  const ar = lang === 'ar',
    own = useMenuSummary(merchantId, summary === undefined),
    menu = summary === undefined ? own : summary,
    [copied, setCopied] = useState(false);
  if (!menu) return null;
  const qr = menu.code ? '/api/v1/public/menus/' + menu.code + '/qr' : null;
  const status = !menu.published
    ? { tone: 'draft', text: ar ? 'لسه متنشرش' : 'Not live yet' }
    : menu.hasUnpublishedChanges
      ? { tone: 'changes', text: ar ? 'فيه تعديلات لسه متنشرتش' : 'Unpublished changes' }
      : { tone: 'live', text: ar ? 'شغّال للزباين' : 'Live for customers' };
  return (
    <section
      className={'panel menu-glance menu-glance-' + view}
      // The cashier guide points at the menu QR here.
      data-guide={view === 'cashier' ? 'cashier-menu' : undefined}
      aria-label={ar ? 'المنيو الرقمي' : 'Digital menu'}
    >
      <div className="section-heading">
        <h2>
          <Icon name="receipt" size={20} />
          {ar ? 'المنيو الرقمي' : 'Digital menu'}
        </h2>
        <span className={'menu-glance-status ' + status.tone}>{status.text}</span>
      </div>
      <div className="menu-glance-body">
        {qr && (
          <img
            className="menu-glance-qr"
            src={qr}
            alt={ar ? 'QR المنيو' : 'Menu QR code'}
            width={view === 'cashier' ? 168 : 112}
            height={view === 'cashier' ? 168 : 112}
          />
        )}
        <div className="menu-glance-text">
          {view !== 'cashier' && (
            <p className="menu-glance-kind">
              {menu.ordering
                ? ar
                  ? 'منيو بالطلبات: الزبون بيختار طلبه ويوريه للكاشير.'
                  : 'Menu with ordering: customers build an order to show the cashier.'
                : ar
                  ? 'منيو عرض: الزبون بيتفرج على الأصناف والأسعار ويطلب من الكاشير.'
                  : 'Display menu: customers browse items and prices and order at the counter.'}
            </p>
          )}
          {menu.items > 0 ? (
            <p className="menu-glance-size">
              {ar
                ? arCount(menu.items, 'item') + ' في ' + arCount(menu.categories, 'section')
                : menu.items +
                  (menu.items === 1 ? ' item' : ' items') +
                  ' in ' +
                  menu.categories +
                  (menu.categories === 1 ? ' section' : ' sections')}
            </p>
          ) : null}
          <p className="muted">
            {menu.published
              ? view === 'cashier'
                ? ar
                  ? 'لو زبون عايز يشوف المنيو، خليه يصوّر الـQR ده.'
                  : 'A customer who wants the menu can scan this QR.'
                : ar
                  ? 'الزباين بيفتحوه من الـQR أو الرابط.'
                  : 'Customers open it from the QR or the link.'
              : view === 'owner'
                ? menu.items
                  ? ar
                    ? 'الأصناف جاهزة. انشر المنيو عشان الزباين يشوفوه.'
                    : 'Your items are ready. Publish the menu so customers can see it.'
                  : ar
                    ? 'ضيف أصنافك وصورها، وبعدين انشر المنيو.'
                    : 'Add your items and their photos, then publish the menu.'
                : ar
                  ? 'المنيو لسه مانزلش للزباين.'
                  : 'The menu is not live for customers yet.'}
          </p>
          <div className="form-actions menu-glance-actions">
            {view === 'owner' && onEdit && (
              <button className="primary small" onClick={onEdit}>
                <ActionLabel icon="receipt">
                  {!menu.published
                    ? ar
                      ? 'كمّل المنيو'
                      : 'Finish the menu'
                    : ar
                      ? 'عدّل المنيو'
                      : 'Edit the menu'}
                </ActionLabel>
              </button>
            )}
            {menu.publicUrl && (
              <a
                className="secondary small"
                href={menu.publicUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ActionLabel icon="eye">{ar ? 'افتح المنيو' : 'Open the menu'}</ActionLabel>
              </a>
            )}
            {menu.publicUrl && view !== 'cashier' && (
              <button
                className="secondary small"
                onClick={() =>
                  void navigator.clipboard?.writeText(menu.publicUrl!).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  })
                }
              >
                <ActionLabel icon={copied ? 'check' : 'copy'}>
                  {copied ? (ar ? 'اتنسخ' : 'Copied') : ar ? 'انسخ الرابط' : 'Copy link'}
                </ActionLabel>
              </button>
            )}
          </div>
        </div>
      </div>
      {view !== 'cashier' && menu.published && (
        <MenuNumbers merchantId={merchantId} lang={lang} ordering={menu.ordering} />
      )}
    </section>
  );
}

/** How a number moved against the same length of time before: "+3" / "−2", nothing when flat. */
function change(now: number, before: number) {
  if (now === before) return null;
  return { up: now > before, text: (now > before ? '+' : '−') + Math.abs(now - before) };
}

/** The menu's numbers for the owner and managers: visitors, orders, and the items that sell. */
function MenuNumbers({
  merchantId,
  lang,
  ordering,
}: {
  merchantId: string;
  lang: Language;
  /** A display-only menu has no orders to count. */
  ordering: boolean;
}) {
  const ar = lang === 'ar',
    [days, setDays] = useState(7),
    [stats, setStats] = useState<MenuStats | null>(null);
  useEffect(() => {
    let active = true;
    const read = () =>
      api<MenuStats>('/merchants/' + merchantId + '/menu/stats?days=' + days)
        .then((value) => {
          if (active) setStats(value);
        })
        .catch(() => {});
    void read();
    const every = setInterval(() => {
      if (!document.hidden) void read();
    }, 60000);
    return () => {
      active = false;
      clearInterval(every);
    };
  }, [merchantId, days]);
  if (!stats) return null;
  const number = (n: number) => n.toLocaleString(intlLocale(lang));
  const p = stats.period;
  const tiles: { label: string; value: number; before?: number }[] = [
    {
      label: ar ? 'زوار المنيو' : 'Menu visitors',
      value: p.visitors,
      before: stats.previous.visitors,
    },
    ordering
      ? {
          label: ar ? 'طلبات اتأكدت' : 'Confirmed orders',
          value: p.orders,
          before: stats.previous.orders,
        }
      : { label: ar ? 'مرات فتح المنيو' : 'Menu opens', value: p.opens },
    { label: ar ? 'مرات فتح الأصناف' : 'Item views', value: p.itemViews },
    ...(ordering
      ? [{ label: ar ? 'قطع في الطلبات' : 'Items ordered', value: p.orderedItems }]
      : []),
  ];
  const today = ar
    ? 'النهارده: ' +
      arCount(stats.today.visitors, 'visitor') +
      (ordering ? ' · ' + arCount(stats.today.orders, 'order') : '')
    : 'Today: ' +
      stats.today.visitors +
      (stats.today.visitors === 1 ? ' visitor' : ' visitors') +
      (ordering
        ? ' · ' + stats.today.orders + (stats.today.orders === 1 ? ' order' : ' orders')
        : '');
  return (
    <div className="menu-numbers">
      <div className="menu-numbers-head">
        <h3>{ar ? 'أرقام المنيو' : 'Menu numbers'}</h3>
        <div className="segmented" role="group" aria-label={ar ? 'الفترة' : 'Period'}>
          {[7, 30, 90].map((n) => (
            <button
              key={n}
              type="button"
              className={n === days ? 'active' : ''}
              aria-pressed={n === days}
              onClick={() => setDays(n)}
            >
              {n === 90 ? (ar ? '3 شهور' : '3 months') : ar ? arCount(n, 'day') : n + ' days'}
            </button>
          ))}
        </div>
      </div>
      <p className="muted menu-numbers-today">{today}</p>
      <div className={'menu-numbers-grid' + (tiles.length === 3 ? ' three' : '')}>
        {tiles.map((t) => {
          const moved = t.before === undefined ? null : change(t.value, t.before);
          return (
            <div key={t.label}>
              <strong>{number(t.value)}</strong>
              <small>{t.label}</small>
              {moved && (
                <span
                  className={'menu-numbers-change ' + (moved.up ? 'up' : 'down')}
                  title={ar ? 'مقارنة بالفترة اللي قبلها' : 'Against the period before'}
                >
                  <bdi dir="ltr">{moved.text}</bdi>
                </span>
              )}
            </div>
          );
        })}
      </div>
      {stats.top.length > 0 ? (
        <div className="menu-numbers-top">
          <h4>
            {ordering
              ? ar
                ? 'أكتر أصناف الزباين بيطلبوها ويفتحوها'
                : 'What customers order and open most'
              : ar
                ? 'أكتر أصناف الزباين بيفتحوها'
                : 'What customers open most'}
          </h4>
          <ol>
            {stats.top.map((item) => (
              <li key={item.id}>
                <bdi>
                  {(ar ? item.name.ar || item.name.en : item.name.en || item.name.ar) || '—'}
                </bdi>
                <small className="muted">
                  {ordering
                    ? ar
                      ? 'اتطلب ' + number(item.ordered) + ' · اتفتح ' + number(item.views)
                      : 'ordered ' + number(item.ordered) + ' · opened ' + number(item.views)
                    : ar
                      ? 'اتفتح ' + number(item.views)
                      : 'opened ' + number(item.views)}
                </small>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        p.visitors === 0 && (
          <p className="muted">
            {ar
              ? 'أول ما الزباين يفتحوا المنيو من الـQR، أرقامهم هتظهر هنا.'
              : 'Numbers appear here once customers open the menu from the QR.'}
          </p>
        )
      )}
      <p className="muted menu-numbers-note">
        {ordering
          ? ar
            ? 'الزائر = موبايل فتح المنيو. الطلب = زبون أكّد طلبه على موبايله عشان يوريه للكاشير، والطلب مش بيوصل للمحل لوحده.'
            : 'A visitor is one phone that opened the menu. An order is a list a customer confirmed on their phone to show the cashier; it is not sent to the shop.'
          : ar
            ? 'الزائر = موبايل فتح المنيو، ولو رجع فتحه خلال نص ساعة بيتحسب مرة واحدة.'
            : 'A visitor is one phone that opened the menu; reopening within half an hour counts once.'}
      </p>
    </div>
  );
}

/**
 * Shown to the owner of a shop that has only one of the two: what the other one adds, and the way
 * to its price and request on "My plan" (a menu add-on, or a plan with the card).
 */
export function AddServiceCard({
  lang,
  missing,
  onAsk,
}: {
  lang: Language;
  missing: 'menu' | 'loyalty';
  onAsk: () => void;
}) {
  const ar = lang === 'ar';
  return (
    <section
      className="panel add-service"
      aria-label={ar ? 'خدمة تانية من Perks' : 'More from Perks'}
    >
      <GuideSays line={MORE[missing === 'menu' ? 'menu' : 'card']} lang={lang} />
      <span className="add-service-icon">
        <Icon name={missing === 'menu' ? 'receipt' : 'cards'} size={22} />
      </span>
      <div>
        <h2>
          {missing === 'menu'
            ? ar
              ? 'ضيف المنيو الرقمي'
              : 'Add the digital menu'
            : ar
              ? 'ضيف كارت الولاء'
              : 'Add the loyalty card'}
        </h2>
        <p className="muted">
          {missing === 'menu'
            ? ar
              ? 'منيو بصور أصنافك وألوان محلك، الزبون يفتحه من QR ويختار طلبه، وفيه رابط لكارت الولاء بتاعك.'
              : 'A menu with your product photos and colors. Customers open it from a QR, pick their order, and find your loyalty card there.'
            : ar
              ? 'كارت أختام على موبايل الزبون وفي الـWallet، يرجّعه لمحلك تاني ويعرّفك مين زباينك.'
              : 'A stamp card on the customer’s phone and Wallet that brings them back and shows you who your customers are.'}
        </p>
      </div>
      <button className="secondary small" onClick={onAsk}>
        <ActionLabel icon="receipt">
          {ar ? 'شوف السعر واطلبها' : 'See the price and ask'}
        </ActionLabel>
      </button>
    </section>
  );
}
