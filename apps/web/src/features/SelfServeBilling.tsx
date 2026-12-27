import { useEffect, useState } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { api, errorText } from '../api.js';
import { CopyField, money, PaymentReceipt, type Order } from './MerchantOnboarding.js';

type Billing = {
  /** On a free trial that has no paid month yet (running, or ended unpaid). */
  trial: boolean;
  trialEndsAt: string | null;
  trialEnded: boolean;
  paymentStatus: 'pending_review' | 'verified' | 'rejected' | 'awaiting_transfer';
  purpose: 'activation' | 'renewal';
  amountMinor: number | null;
  reference: string | null;
  submittedAt: string | null;
  rejectionReason: string | null;
  currentPeriodEnd: string | null;
  renewal: 'available' | 'open' | 'too_early' | 'blocked';
  renewalOpensAt: string | null;
  renewalPriceMinor: number | null;
  renewalPeriod: 'monthly' | 'annual';
  /** Set when a scheduled plan change starts with the renewed period. */
  renewalPlan: { key: string; nameAr: string; nameEn: string } | null;
  /** Whether new stamps and menu orders are open, as far as the payment goes. */
  serviceOpen: boolean;
  openRenewal: { id: string; amount_minor: number; recipient_account: string } | null;
};

const day = (ar: boolean, value: string) =>
  new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium' }).format(
    new Date(value),
  );

/**
 * Payment status and InstaPay renewal for a shop that signed up by itself. A paid month is added
 * once the transfer is confirmed; this shows where its review stands and opens the next renewal a
 * week before the period ends. Shops set up by the Perks team show nothing here.
 */
export function SelfServeBilling({
  merchantId,
  lang,
  planMinor,
}: {
  merchantId: string;
  lang: Language;
  /** The plan's own price, to show what the menu adds to the total. */
  planMinor?: number;
}) {
  const ar = lang === 'ar';
  const [billing, setBilling] = useState<Billing | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void api<{ billing: Billing | null }>(
      '/merchant-onboarding/billing?merchantId=' + encodeURIComponent(merchantId),
    )
      .then((result) => {
        if (active) setBilling(result.billing);
      })
      .catch(() => {
        /* Not a self-service shop, or no access: the regular plan page is enough. */
      });
    return () => {
      active = false;
    };
  }, [merchantId, attempt]);
  if (!billing) return null;

  async function startRenewal() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ billing: Billing }>('/merchant-onboarding/billing/renewal', {
        method: 'POST',
        body: { merchantId },
      });
      setBilling(result.billing);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  const status = {
    pending_review: {
      tone: 'notice',
      text: billing.serviceOpen
        ? ar
          ? 'تحويلك وصلنا وبنراجعه، ومحلك شغال عادي. الشهر بيتضاف أول ما نأكده.'
          : 'We have your transfer and are checking it; your shop keeps working. The month is added once we confirm it.'
        : ar
          ? 'تحويلك وصلنا وبنراجعه. محلك هيرجع يشتغل أول ما نأكده.'
          : 'We have your transfer and are checking it. Your shop is back on once we confirm it.',
    },
    verified: {
      tone: 'notice success',
      text: ar ? 'آخر تحويل اتأكد.' : 'Your latest transfer is confirmed.',
    },
    rejected: {
      tone: 'notice error',
      text:
        billing.purpose === 'renewal'
          ? ar
            ? 'مقدرناش نأكد آخر تحويل، فالشهر ده ما اتضافش. ابعت تحويل جديد من هنا.'
            : 'We could not confirm your latest transfer, so that month was not added. Send a new transfer from here.'
          : ar
            ? 'مقدرناش نأكد آخر تحويل، فالمحل واقف مؤقتًا لحد ما تصحّحه.'
            : 'We could not confirm your latest transfer, so the shop is paused until you correct it.',
    },
    awaiting_transfer: { tone: 'notice', text: '' },
  }[billing.paymentStatus];
  const annual = billing.renewalPeriod === 'annual';
  const renewal = billing.openRenewal;
  const total = renewal?.amount_minor ?? billing.renewalPriceMinor;
  const renewalOrder: Order | null = renewal
    ? {
        id: renewal.id,
        amount_minor: renewal.amount_minor,
        recipient_account: renewal.recipient_account,
      }
    : null;

  return (
    <section className="panel self-serve-billing" aria-labelledby="self-serve-billing-title">
      <h3 id="self-serve-billing-title">{ar ? 'الدفع بـ InstaPay' : 'InstaPay payments'}</h3>
      {status.text && (
        <p className={status.tone} role="status">
          <strong>
            {billing.purpose === 'renewal' && !billing.trial
              ? ar
                ? 'التجديد: '
                : 'Renewal: '
              : ar
                ? 'الاشتراك: '
                : 'Subscription: '}
          </strong>
          {status.text}
          {billing.rejectionReason && (
            <>
              <br />
              <strong>{ar ? 'السبب: ' : 'Reason: '}</strong>
              {billing.rejectionReason}
            </>
          )}
        </p>
      )}
      {billing.paymentStatus === 'rejected' && billing.purpose === 'activation' && (
        <a className="primary" href="/onboarding">
          {ar ? 'صحّح بيانات التحويل' : 'Correct transfer details'}
        </a>
      )}
      {billing.trial &&
        billing.trialEndsAt &&
        !renewalOrder &&
        !(billing.trialEnded && billing.serviceOpen) && (
          <p className={billing.trialEnded ? 'notice error' : 'notice'} role="status">
            {billing.trialEnded
              ? ar
                ? 'التجربة المجانية خلصت، فالأختام والطلبات الجديدة واقفة لحد ما نأكد الدفع. كروت زباينك وأختامهم محفوظة.'
                : 'Your free trial has ended, so new stamps and orders are paused until your payment is confirmed. Customer cards and stamps are kept.'
              : (ar ? 'أنت في التجربة المجانية لحد ' : 'You are on a free trial until ') +
                day(ar, billing.trialEndsAt) +
                (ar
                  ? '. ادفع في أي وقت قبلها عشان محلك يفضل شغال؛ الشهر المدفوع بيبدأ لما التجربة تخلص.'
                  : '. Pay any time before then to keep your shop running; the paid month starts when the trial ends.')}
          </p>
        )}
      {billing.currentPeriodEnd && (
        <p className="muted">
          {(ar ? 'الاشتراك شغال لحد ' : 'Subscription runs until ') +
            day(ar, billing.currentPeriodEnd) +
            '.'}
        </p>
      )}
      {billing.renewalPlan && (
        <p className="muted">
          {ar
            ? `التجديد على باقتك الجاية: ${billing.renewalPlan.nameAr}.`
            : `The renewal is for your next plan: ${billing.renewalPlan.nameEn}.`}
        </p>
      )}
      {total != null &&
        planMinor != null &&
        total > planMinor &&
        !billing.renewalPlan &&
        !annual && (
          <p className="muted">
            {(ar ? 'الباقة ' : 'Plan ') +
              money(ar, planMinor) +
              (ar ? ' + المنيو ' : ' + menu ') +
              money(ar, total - planMinor) +
              ' = ' +
              money(ar, total) +
              (ar ? ' في الشهر' : ' a month')}
          </p>
        )}
      {error != null && (
        <p className="notice error" role="alert">
          {errorText(error, lang)}
        </p>
      )}
      {billing.renewal === 'available' && (
        <div className="form-actions">
          <button
            className="primary"
            type="button"
            disabled={busy}
            onClick={() => void startRenewal()}
          >
            {billing.trial
              ? ar
                ? 'ادفع الاشتراك'
                : 'Pay for the plan'
              : ar
                ? annual
                  ? 'جدّد سنة'
                  : 'جدّد شهر'
                : annual
                  ? 'Renew for a year'
                  : 'Renew for a month'}
            {billing.renewalPriceMinor ? ' · ' + money(ar, billing.renewalPriceMinor) : ''}
          </button>
        </div>
      )}
      {billing.renewal === 'too_early' && billing.renewalOpensAt && (
        <p className="muted">
          {(ar ? 'التجديد بيفتح يوم ' : 'Renewal opens on ') +
            day(ar, billing.renewalOpensAt) +
            '.'}
        </p>
      )}
      {renewalOrder && (
        <>
          <ol className="transfer-steps">
            <li>
              <span>
                {ar ? 'حوّل ' : 'Send '}
                <strong>{money(ar, renewalOrder.amount_minor)}</strong>
                {ar ? ' بالظبط على رقم InstaPay ده:' : ' exactly to this InstaPay number:'}
              </span>
              <CopyField value={renewalOrder.recipient_account} lang={lang} />
            </li>
            <li>
              {ar
                ? 'اكتب رقم العملية وارفع صورة الإيصال. هنراجع التحويل ونضيف الشهر أول ما نأكده' +
                  (billing.trial && !billing.trialEnded ? '، وبيبدأ بعد التجربة المجانية.' : '.')
                : 'Enter the transaction number and upload the receipt. We check it and add the month once confirmed' +
                  (billing.trial && !billing.trialEnded
                    ? '; it starts after your free trial.'
                    : '.')}
            </li>
          </ol>
          <PaymentReceipt
            order={renewalOrder}
            lang={lang}
            onSaved={() => setAttempt((value) => value + 1)}
          />
        </>
      )}
    </section>
  );
}
