import { useEffect, useState } from 'react';
import { Icon } from '../../../../packages/ui/src/Icon.js';
import type { Grant, Language } from '../../../../packages/contracts/src/index.js';
import type { SubscriptionAlertState } from '../../../../packages/contracts/src/owner-plan.js';
import { api } from '../api.js';
import { arCount, intlLocale } from '../locale.js';

const PHONE = '01006111380';
const READ_EVERY_MS = 5 * 60_000;

const cairoDay = (at: Date) =>
  Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(at));
/** "today", "tomorrow" or "in 3 days", counted in calendar days like the date beside it. */
function whenText(at: string, ar: boolean) {
  const days = Math.round((cairoDay(new Date(at)) - cairoDay(new Date())) / 86_400_000);
  if (days <= 0) return ar ? 'النهارده' : 'today';
  if (days === 1) return ar ? 'بكرة' : 'tomorrow';
  return ar ? 'بعد ' + arCount(days, 'day') : `in ${days} days`;
}
const dateText = (at: string, lang: Language) =>
  new Intl.DateTimeFormat(intlLocale(lang), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Africa/Cairo',
  }).format(new Date(at));

/** The title and the line under it; null when this person has nothing to do or to know. */
export function subscriptionAlertText(
  alert: SubscriptionAlertState,
  lang: Language,
  owner: boolean,
  services: Grant['services'],
): { title: string; text: string; tone: 'soon' | 'stopped' } | null {
  const ar = lang === 'ar';
  const { stage, endsAt, payBy } = alert;
  const what =
    services === 'loyalty'
      ? ar
        ? 'الأختام الجديدة'
        : 'new stamps'
      : services === 'menu'
        ? ar
          ? 'طلبات المنيو'
          : 'menu orders'
        : ar
          ? 'الأختام وطلبات المنيو'
          : 'new stamps and menu orders';
  const tellOwner = ar ? ' بلّغ صاحب المحل يدفع.' : ' Tell the owner to pay.';
  if (stage === 'trial_ending' || stage === 'period_ending') {
    const when = endsAt ? whenText(endsAt, ar) : '';
    const date = endsAt ? dateText(endsAt, lang) : '';
    const title =
      stage === 'trial_ending'
        ? ar
          ? `التجربة المجانية بتخلص ${when}`
          : `Your free trial ends ${when}`
        : ar
          ? `اشتراك المحل بيخلص ${when}`
          : `The shop’s subscription ends ${when}`;
    return {
      tone: 'soon',
      title,
      text:
        (ar
          ? `آخر يوم: ${date}. لازم يتدفع قبلها عشان ${what} ما تقفش.`
          : `Last day: ${date}. It has to be paid before then so ${what} do not stop.`) +
        (owner ? '' : tellOwner),
    };
  }
  if (stage === 'period_ended')
    return {
      tone: 'stopped',
      title: ar ? 'اشتراك المحل خلص' : 'The shop’s subscription has ended',
      text:
        (payBy
          ? ar
            ? `المحل شغال لحد ${dateText(payBy, lang)} بس. بعدها ${what} هتقف لو ما اتدفعش.`
            : `The shop keeps running only until ${dateText(payBy, lang)}. After that ${what} stop if it is not paid.`
          : ar
            ? `معاد الدفع عدّى.${owner ? ` ادفع أو كلّمنا على ${PHONE}.` : ''}`
            : `The payment date has passed.${owner ? ` Pay or call us on ${PHONE}.` : ''}`) +
        (owner ? '' : tellOwner),
    };
  if (stage === 'trial_ended' || stage === 'stopped')
    return {
      tone: 'stopped',
      title: ar ? `${what} واقفة دلوقتي` : `${what[0]!.toUpperCase()}${what.slice(1)} are paused`,
      text:
        (stage === 'trial_ended'
          ? ar
            ? 'التجربة المجانية خلصت.'
            : 'The free trial has ended.'
          : ar
            ? 'اشتراك المحل خلص وما اتجددش.'
            : 'The shop’s subscription ended and was not renewed.') +
        (alert.inReview
          ? ar
            ? ' التحويل وصلنا وبنراجعه، وأول ما نأكده كل حاجة ترجع.'
            : ' We have the transfer and are checking it; everything is back once we confirm it.'
          : owner
            ? ar
              ? ' ادفع، وأول ما نأكد التحويل كل حاجة ترجع. كل بياناتك محفوظة.'
              : ' Pay, and everything is back once we confirm the transfer. All your data is kept.'
            : ar
              ? ' بلّغ صاحب المحل يدفع عشان ترجع.'
              : ' Tell the owner to pay to turn them back on.'),
    };
  if (stage === 'cancelled')
    return {
      tone: 'stopped',
      title: ar ? 'اشتراك المحل اتلغى' : 'The shop’s subscription was cancelled',
      text: owner
        ? ar
          ? `الحساب بقى للعرض بس. تقدر تنزّل عملاءك CSV لمدة 30 يوم. عايز ترجع؟ كلّمنا على ${PHONE}.`
          : `The account is view-only. You can export customers for 30 days. Want to come back? Call ${PHONE}.`
        : ar
          ? `${what} واقفة. كلّم صاحب المحل.`
          : `${what[0]!.toUpperCase()}${what.slice(1)} are paused. Ask the owner.`,
    };
  // Grace of a shop we follow up ourselves: nothing stops at the till.
  if (stage === 'grace' && owner)
    return {
      tone: 'stopped',
      title: ar ? 'اشتراك المحل متأخر في الدفع' : 'The shop’s payment is late',
      text: ar
        ? `مش هتقدر تضيف فروع أو موظفين جداد لحد ما الدفع يتسجل. الكروت والأختام شغالة عادي. كلّمنا على ${PHONE}.`
        : `New branches and staff wait until the payment is recorded. Cards and stamps keep working. Call ${PHONE}.`,
    };
  return null;
}

/** The first thing on the dashboard and on the till when the subscription is ending or over. */
export function SubscriptionAlert({
  grant,
  lang,
  onPay,
  refresh,
}: {
  grant: Grant;
  lang: Language;
  /** The owner's way to the payment; everyone else is asked to tell the owner. */
  onPay?: () => void;
  /** Read again when this changes, for example after the owner paid on another tab. */
  refresh?: string;
}) {
  const [alert, setAlert] = useState<SubscriptionAlertState | null>(null);
  useEffect(() => {
    let alive = true;
    const read = () => {
      if (document.hidden) return;
      api<{ alert: SubscriptionAlertState | null }>(
        '/merchants/' + grant.merchant_id + '/subscription-alert',
      )
        .then((r) => {
          if (alive) setAlert(r.alert);
        })
        .catch(() => {
          /* Keeps what it last knew; asked again in a few minutes. */
        });
    };
    read();
    // A till stays open for days.
    const timer = window.setInterval(read, READ_EVERY_MS);
    document.addEventListener('visibilitychange', read);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
    };
  }, [grant.merchant_id, refresh]);
  const owner = grant.role === 'owner';
  const shown = alert && subscriptionAlertText(alert, lang, owner, grant.services);
  if (!shown) return null;
  return (
    <section className={'subscription-alert ' + shown.tone} role="alert">
      <span className="subscription-alert-mark" aria-hidden="true">
        !
      </span>
      <div>
        <h2>{shown.title}</h2>
        <p>{shown.text}</p>
      </div>
      {onPay && !alert.inReview && alert.stage !== 'cancelled' && (
        <button type="button" className="primary" onClick={onPay}>
          <Icon name="receipt" size={18} /> {lang === 'ar' ? 'ادفع الاشتراك' : 'Pay now'}
        </button>
      )}
    </section>
  );
}
