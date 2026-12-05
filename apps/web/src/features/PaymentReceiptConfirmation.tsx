import { createPortal } from 'react-dom';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { Icon } from '../../../../packages/ui/src/Icon.js';
import { money } from './billing-labels.js';
import type { Order } from './MerchantOnboarding.js';

export function PaymentReceiptConfirmation({
  order,
  lang,
  onClose,
  returnFocusId,
}: {
  order: Order | null;
  lang: Language;
  onClose: () => void;
  returnFocusId: string;
}) {
  if (!order?.submitted_reference) return null;
  const ar = lang === 'ar';

  function dismiss() {
    onClose();
    // The submit button can be replaced by the next step while the receipt is open.
    requestAnimationFrame(() => document.getElementById(returnFocusId)?.focus());
  }

  return createPortal(
    <div className="modal-backdrop payment-confirmation-backdrop" onClick={dismiss}>
      <section
        className="dialog payment-confirmation"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-confirmation-title"
        aria-describedby="payment-confirmation-status"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="payment-confirmation-printer">
          <span className="payment-confirmation-icon" aria-hidden="true">
            <Icon name="check" size={20} />
          </span>
          <h2 id="payment-confirmation-title">{ar ? 'وصلنا إيصال التحويل' : 'Receipt received'}</h2>
        </div>
        <div className="payment-confirmation-output">
          <article className="payment-confirmation-paper">
            <div className="payment-confirmation-brand">
              <Icon name="receipt" size={18} />
              <bdi>Perks</bdi>
            </div>
            <dl>
              <div>
                <dt>{ar ? 'مبلغ الاشتراك' : 'Subscription amount'}</dt>
                <dd className="payment-confirmation-amount">
                  <bdi>{money(order.amount_minor, 'EGP', lang)}</bdi>
                </dd>
              </div>
              <div>
                <dt>{ar ? 'رقم العملية' : 'Transaction number'}</dt>
                <dd>
                  <bdi dir="ltr">{order.submitted_reference}</bdi>
                </dd>
              </div>
            </dl>
            <p id="payment-confirmation-status">
              {order.confirmed_at
                ? ar
                  ? 'التحويل اتأكد.'
                  : 'Payment confirmed.'
                : ar
                  ? 'التحويل تحت المراجعة. هيوصلك إيميل بالنتيجة.'
                  : 'Your transfer is under review. We’ll email you the result.'}
            </p>
          </article>
        </div>
        <button className="primary" type="button" data-dialog-close onClick={dismiss}>
          {ar ? 'تمام' : 'Done'}
        </button>
      </section>
    </div>,
    document.body,
  );
}
