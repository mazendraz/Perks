import { ActionLabel, Icon } from '../../../../packages/ui/src/Icon.js';
import { Select } from '../controls/Select.js';
import { CashierRequests } from './StampRequests.js';
import { TeamCustomerRecovery } from './CustomerRecovery.js';
import { AutoStampFeed } from './AutoStampFeed.js';
import { CashierRedeemQueue } from './RedeemRequests.js';
import { useEffect, useState, type FormEvent, type CSSProperties } from 'react';
import { InstallAppButton } from './InstallCard.js';
import type { Grant, Language } from '../../../../packages/contracts/src/index.js';
import { api, errorText } from '../api.js';
import { intlLocale } from '../locale.js';
import { ShiftSummary } from './TodayStrip.js';
import { holdUpdates } from '../update-gate.js';
import { CounterCodes } from './CounterCodes.js';
import { PushOffNotice } from './PushToggle.js';
import { MenuOrders } from './MenuOrders.js';
import { SubscriptionAlert } from './SubscriptionAlert.js';
import type { MyShift } from '../../../../packages/contracts/src/commands.js';
interface Recent {
  id: string;
  public_reference: string;
  type: string;
  quantity: number;
  at: string;
  alias: string;
  branch_id: string;
}
/** "Today", "Yesterday" or a short date, so an old sale never looks like a new one. */
function dayLabel(at: string, lang: Language) {
  const d = new Date(at),
    today = new Date(),
    start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(),
    diff = Math.round((start(today) - start(d)) / 86_400_000);
  if (diff === 0) return lang === 'ar' ? 'النهارده' : 'Today';
  if (diff === 1) return lang === 'ar' ? 'امبارح' : 'Yesterday';
  return d.toLocaleDateString(intlLocale(lang), { day: 'numeric', month: 'short' });
}
export function CashierPage({ grant, lang }: { grant: Grant; lang: Language }) {
  const ar = lang === 'ar';
  // A menu-only shop has no stamps to give: its cashier gets the menu to show customers.
  const menuOnly = grant.services === 'menu',
    hasMenu = grant.services !== 'loyalty';
  const [branch, setBranch] = useState(grant.branches[0]?.id || ''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [recent, setRecent] = useState<Recent[]>([]),
    // Recent activity is reference, not the job: folded on a phone, open on a wider screen.
    [recentOpen, setRecentOpen] = useState(
      () => !window.matchMedia?.('(max-width: 760px)').matches,
    ),
    [correction, setCorrection] = useState<{ tx: Recent; reason: string } | null>(null),
    [notice, setNotice] = useState(''),
    // Orders and stamps each get the whole screen, so neither buries the other. Null: no orders here.
    [ordersWaiting, setOrdersWaiting] = useState<number | null>(null),
    [stampsWaiting, setStampsWaiting] = useState(0),
    [tab, setTab] = useState<'orders' | 'stamps'>('orders');
  // A cashier with shifts sees the branch they are on shift at, and nothing outside a shift.
  const [shift, setShift] = useState<MyShift | null>(null);
  useEffect(() => {
    if (grant.role !== 'cashier') return;
    let alive = true;
    const read = () => {
      if (document.hidden) return;
      api<MyShift>('/merchants/' + grant.merchant_id + '/my-shift')
        .then((value) => {
          if (alive) setShift(value);
        })
        .catch(() => {
          /* The server checks the shift on every action anyway; asked again in a minute. */
        });
    };
    read();
    const timer = window.setInterval(read, 60_000);
    document.addEventListener('visibilitychange', read);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
    };
  }, [grant.id]);
  const offShift = !!shift?.restricted && !shift.current.length,
    branches = shift?.restricted
      ? grant.branches.filter((b) => shift.current.some((now) => now.branchId === b.id))
      : grant.branches;
  useEffect(() => {
    if (branches.length && !branches.some((b) => b.id === branch)) setBranch(branches[0]!.id);
  }, [branches.map((b) => b.id).join(), branch]);
  const tabs = ordersWaiting !== null;
  const refreshRecent = async () => {
    if (menuOnly) return;
    try {
      const r = await api<{ transactions: Recent[] }>(
        '/merchants/' + grant.merchant_id + '/transactions',
      );
      setRecent(r.transactions.filter((t) => t.branch_id === branch));
    } catch (e) {
      setError(errorText(e, lang));
    }
  };
  useEffect(() => {
    void refreshRecent();
  }, [branch]);
  // A correction being written must not be lost to a silent update.
  useEffect(() => (correction ? holdUpdates() : undefined), [!!correction]);
  const requestCorrection = async (e: FormEvent) => {
    e.preventDefault();
    if (!correction) return;
    setBusy(true);
    try {
      await api('/merchants/' + grant.merchant_id + '/corrections', {
        method: 'POST',
        key: crypto.randomUUID(),
        body: {
          transactionId: correction.tx.id,
          delta: -correction.tx.quantity,
          reason: correction.reason,
        },
      });
      setCorrection(null);
      setNotice(
        ar
          ? 'طلب التصحيح اتبعت. الرصيد مش هيتغير قبل مراجعة المدير.'
          : 'Correction requested. Balance changes only after manager review.',
      );
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setBusy(false);
    }
  };
  const codes = (
    <CounterCodes
      merchantId={grant.merchant_id}
      branch={branch}
      lang={lang}
      hasMenu={hasMenu}
      hasCard={!menuOnly}
    />
  );
  return (
    <div
      className={
        'mobile-cashier' +
        (hasMenu && (menuOnly || (tabs && tab === 'orders')) ? ' orders-open' : '')
      }
      style={{ '--brand': grant.primary_color } as CSSProperties}
    >
      <SubscriptionAlert grant={grant} lang={lang} />
      <div className="page-heading cashier-heading">
        <div>
          <span className="eyebrow">{grant.name}</span>
          <h1>{ar ? 'الكاشير' : 'Cashier'}</h1>
        </div>
        {!offShift && (
          <button
            type="button"
            className="secondary small"
            onClick={() => {
              const panel = document.getElementById('counter-codes');
              panel?.scrollIntoView({ block: 'center' });
              panel?.focus({ preventScroll: true });
            }}
          >
            <ActionLabel icon="qr">{ar ? 'أكواد الزبون' : 'Customer codes'}</ActionLabel>
          </button>
        )}
      </div>
      {!offShift && branches.length > 1 && (
        <label className="branch-picker">
          {ar ? 'الفرع' : 'Branch'}
          <Select value={branch} onChange={(e) => setBranch(e.target.value)}>
            {branches.map((b) => (
              <option value={b.id} key={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </label>
      )}
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
      {!offShift && <PushOffNotice lang={lang} />}
      {offShift ? (
        <section className="panel off-shift" role="status">
          <h2>{ar ? 'إنت بره شفتك دلوقتي' : 'You are off shift now'}</h2>
          <p>
            {shift.next
              ? (ar ? 'شفتك الجاي في ' : 'Your next shift is at ') +
                shift.next.branchName +
                (ar ? '، ' : ', ') +
                new Date(shift.next.startsAt).toLocaleString(intlLocale(lang), {
                  weekday: 'long',
                  hour: 'numeric',
                  minute: '2-digit',
                  timeZone: grant.timezone,
                })
              : ar
                ? 'مفيش شفتات جاية ليك الأسبوع ده.'
                : 'You have no shifts in the coming week.'}
          </p>
          <p className="muted">
            {ar
              ? 'الطلبات بتوصل للكاشير اللي في الشفت. لو المواعيد غلط، كلّم صاحب المحل.'
              : 'Requests go to the cashier on shift. If the times are wrong, ask the shop owner.'}
          </p>
        </section>
      ) : menuOnly ? (
        <div className="action-stack">
          <MenuOrders merchantId={grant.merchant_id} lang={lang} branch={branch} />
          {codes}
        </div>
      ) : (
        <div className="action-stack">
          {tabs && (
            <div
              className="menu-stages cashier-tabs"
              role="group"
              aria-label={ar ? 'شغل الكاشير' : 'Counter work'}
            >
              <button
                type="button"
                aria-pressed={tab === 'orders'}
                onClick={() => setTab('orders')}
              >
                {ar ? 'طلبات المنيو' : 'Menu orders'} {ordersWaiting > 0 && <b>{ordersWaiting}</b>}
              </button>
              <button
                type="button"
                aria-pressed={tab === 'stamps'}
                onClick={() => setTab('stamps')}
              >
                {ar ? 'الأختام والمكافآت' : 'Stamps and rewards'}{' '}
                {stampsWaiting > 0 && <b>{stampsWaiting}</b>}
              </button>
            </div>
          )}
          {/* Both stay on the page, so either one still rings while the other is open. */}
          {hasMenu && (
            <div hidden={tabs && tab !== 'orders'}>
              <MenuOrders
                merchantId={grant.merchant_id}
                lang={lang}
                branch={branch}
                onWaiting={setOrdersWaiting}
                onShow={() => setTab('orders')}
              />
            </div>
          )}
          <div className="action-stack" hidden={tabs && tab !== 'stamps'}>
            <CashierRedeemQueue
              grant={grant}
              branch={branch}
              lang={lang}
              onRedeemed={() => void refreshRecent()}
            />
            <CashierRequests
              grant={grant}
              branch={branch}
              lang={lang}
              onCommitted={() => void refreshRecent()}
              onWaiting={setStampsWaiting}
            />
            <TeamCustomerRecovery
              key={grant.id + ':' + branch}
              grant={grant}
              branchId={branch}
              lang={lang}
            />
            <AutoStampFeed
              grant={grant}
              branch={branch}
              lang={lang}
              onChanged={() => void refreshRecent()}
            />
            <section
              className="panel cashier-recent"
              data-guide="cashier-recent"
              aria-labelledby="cashier-recent-heading"
            >
              <h2 id="cashier-recent-heading" className="cashier-recent-heading">
                <button
                  type="button"
                  className="cashier-recent-toggle"
                  aria-expanded={recentOpen}
                  aria-controls="cashier-recent-body"
                  onClick={() => setRecentOpen((open) => !open)}
                >
                  <span className="cashier-recent-title">
                    {ar ? 'آخر العمليات' : 'Recent activity'}
                  </span>
                  <span className="badge" aria-hidden="true">
                    {Math.min(recent.length, 8)}
                  </span>
                  <span className="cashier-recent-action">
                    {recentOpen ? (ar ? 'إخفاء' : 'Hide') : ar ? 'عرض' : 'Show'}
                    <Icon name="chevronDown" size={18} />
                  </span>
                </button>
              </h2>
              <div id="cashier-recent-body" className="cashier-recent-body" hidden={!recentOpen}>
                <ShiftSummary merchantId={grant.merchant_id} lang={lang} />
                {recent.length ? (
                  recent.slice(0, 8).map((t) => (
                    <div className="activity-row" key={t.id}>
                      <div>
                        <strong>
                          <bdi>{t.alias || (ar ? 'عميل' : 'Customer')}</bdi>
                        </strong>
                        <small>
                          {dayLabel(t.at, lang)} ·{' '}
                          {new Date(t.at).toLocaleTimeString(intlLocale(lang), {
                            hour: 'numeric',
                            minute: '2-digit',
                          })}
                        </small>
                      </div>
                      <div className="activity-end">
                        <strong>
                          {t.type === 'redeem' ? '★' : (t.quantity > 0 ? '+' : '') + t.quantity}
                        </strong>
                        {t.type === 'award' && (
                          <button
                            className="text-button small correction-link"
                            aria-label={
                              (ar ? 'طلب تصحيح: ' : 'Request correction: ') +
                              (t.alias || (ar ? 'عميل' : 'Customer'))
                            }
                            onClick={() => setCorrection({ tx: t, reason: '' })}
                          >
                            <ActionLabel icon="refresh">{ar ? 'تصحيح' : 'Correct'}</ActionLabel>
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="muted">
                    {ar ? 'لسه مفيش عمليات في الفرع ده.' : 'No transactions at this branch yet.'}
                  </p>
                )}
              </div>
            </section>
          </div>
          {codes}
        </div>
      )}
      <InstallAppButton lang={lang} portal="cashier" />
      {correction && (
        <div className="modal-backdrop">
          <form
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="correction-heading"
            onSubmit={(e) => void requestCorrection(e)}
          >
            <h2 id="correction-heading">{ar ? 'طلب تصحيح' : 'Request correction'}</h2>
            <p>
              <bdi>{correction.tx.public_reference}</bdi> ·{correction.tx.alias}
            </p>
            <p className="muted">
              {ar
                ? 'الطلب هيُراجع لعكس العملية بالكامل. وجود عمليات لاحقة أو مكافأة مصروفة يحتاج مراجعة خاصة.'
                : 'This requests a full reversal. Later activity or a redeemed reward requires manual review.'}
            </p>
            <label>
              {ar ? 'السبب' : 'Reason'}
              <textarea
                autoFocus
                minLength={4}
                required
                value={correction.reason}
                onChange={(e) => setCorrection({ ...correction, reason: e.target.value })}
              />
            </label>
            <div className="form-actions">
              <button
                type="button"
                className="secondary"
                data-dialog-close
                onClick={() => setCorrection(null)}
              >
                {ar ? 'إلغاء' : 'Cancel'}
              </button>
              <button className="primary" disabled={busy} aria-busy={busy}>
                {ar ? 'ابعت للمدير' : 'Send for review'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
