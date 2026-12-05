import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { Language } from '../../../../packages/contracts/src/index.js';
import './subscription-receipt.css';

type Stage = 'processing' | 'printing' | 'complete';
export interface ReceiptRow {
  label: string;
  value: string;
}

/** How long each stage holds before the next (ms). Printing matches the CSS feed. */
const PROCESSING_MS = 1100;
const PRINTING_MS = 1900;
const CONFETTI = 34;

/** A stable receipt number from any seed, so a reload shows the same one. */
function receiptNo(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return 'PK-' + (h >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(-7);
}

/** Bar widths for a fake barcode, derived from the receipt number. */
function bars(seed: string) {
  const out: number[] = [];
  for (let i = 0; i < 46; i++) out.push(1 + ((seed.charCodeAt(i % seed.length) * (i + 7)) % 3));
  return out;
}

/**
 * The moment a shop subscribes: a receipt printer works, prints the subscription receipt and
 * stamps it ACTIVE, with confetti. Pure show: everything it says is already true when it opens.
 */
export function SubscriptionReceipt({
  lang,
  plan,
  shop,
  rows,
  total,
  totalLabel,
  seed,
  onClose,
}: {
  lang: Language;
  plan: string;
  shop?: string;
  /** Lines printed between the plan and the total. */
  rows: ReceiptRow[];
  total: string;
  totalLabel?: string;
  /** Anything stable for this subscription (order id, merchant + plan...): the receipt number. */
  seed: string;
  onClose: () => void;
}) {
  const ar = lang === 'ar';
  // Plays in full even with the system's reduce-motion setting: this moment is the show.
  const [stage, setStage] = useState<Stage>('processing');
  const [leaving, setLeaving] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const number = receiptNo(seed);
  const [printedAt] = useState(() => new Date());

  useEffect(() => {
    const a = window.setTimeout(() => setStage('printing'), PROCESSING_MS);
    const b = window.setTimeout(() => setStage('complete'), PROCESSING_MS + PRINTING_MS);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, []);

  useEffect(() => {
    if (stage !== 'complete') return;
    try {
      navigator.vibrate?.([18, 60, 28]);
    } catch {
      /* Not supported: the stamp still lands. */
    }
    button.current?.focus({ preventScroll: true });
  }, [stage]);

  const dismiss = () => {
    if (leaving) return;
    setLeaving(true);
    window.setTimeout(() => close.current(), 260);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && dismiss();
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  const status = {
    processing: ar ? 'بنأكد اشتراكك…' : 'Confirming your subscription…',
    printing: ar ? 'بنطبع الإيصال…' : 'Printing your receipt…',
    complete: ar ? 'اشتراكك اتفعّل' : 'Subscription active',
  }[stage];
  const when = new Intl.DateTimeFormat(ar ? 'ar-EG-u-nu-latn' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(printedAt);

  return createPortal(
    <div
      className={'sub-receipt' + (leaving ? ' is-leaving' : '')}
      data-stage={stage}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sub-receipt-title"
    >
      <div className="sub-receipt-glow" aria-hidden="true" />
      {stage === 'complete' && (
        <div className="sub-receipt-confetti" aria-hidden="true">
          {Array.from({ length: CONFETTI }, (_, i) => {
            const angle = (i / CONFETTI) * Math.PI * 2 + (i % 3) * 0.3;
            const reach = 140 + ((i * 53) % 160);
            return (
              <i
                key={i}
                style={
                  {
                    '--dx': Math.cos(angle) * reach + 'px',
                    '--dy': Math.sin(angle) * reach - 120 + 'px',
                    '--rot': ((i * 97) % 720) - 360 + 'deg',
                    '--delay': (i % 6) * 18 + 'ms',
                  } as CSSProperties
                }
              />
            );
          })}
        </div>
      )}

      <section
        className="sub-receipt-stage"
        aria-label={ar ? 'إيصال الاشتراك' : 'Subscription receipt'}
      >
        <div className="sub-printer">
          <div className="sub-printer-head">
            <span className="sub-printer-brand">perks</span>
            <span className="sub-printer-led" aria-hidden="true" />
          </div>
          <div className="sub-printer-screen">
            <span className="sub-printer-icon" aria-hidden="true">
              {stage === 'complete' ? (
                <svg viewBox="0 0 24 24" width="18" height="18">
                  <circle cx="12" cy="12" r="11" fill="currentColor" />
                  <path
                    d="m7 12.5 3.2 3.2L17 9"
                    fill="none"
                    stroke="#181b38"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <span className="sub-printer-spinner" />
              )}
            </span>
            <span key={stage} className="sub-printer-status" role="status" aria-live="polite">
              {status}
            </span>
          </div>
          <div className="sub-printer-slot" aria-hidden="true" />
        </div>

        <div className="sub-receipt-output">
          <article className="sub-paper" aria-hidden={stage !== 'complete'}>
            <header className="sub-paper-head">
              <strong className="sub-paper-logo">PERKS</strong>
              <span>{ar ? 'إيصال اشتراك' : 'SUBSCRIPTION RECEIPT'}</span>
              <span className="sub-paper-no" dir="ltr">
                #{number}
              </span>
            </header>
            <hr />
            <h2 id="sub-receipt-title" className="sub-paper-plan">
              {ar ? 'باقة ' : ''}
              <bdi>{plan}</bdi>
            </h2>
            <dl className="sub-paper-rows">
              {shop && (
                <div>
                  <dt>{ar ? 'المحل' : 'Shop'}</dt>
                  <dd>
                    <bdi>{shop}</bdi>
                  </dd>
                </div>
              )}
              {rows.map((r) => (
                <div key={r.label}>
                  <dt>{r.label}</dt>
                  <dd>
                    <bdi>{r.value}</bdi>
                  </dd>
                </div>
              ))}
              <div>
                <dt>{ar ? 'التاريخ' : 'Date'}</dt>
                <dd>{when}</dd>
              </div>
            </dl>
            <hr />
            <div className="sub-paper-total">
              <span>{totalLabel ?? (ar ? 'الإجمالي' : 'TOTAL')}</span>
              <strong>
                <bdi>{total}</bdi>
              </strong>
            </div>
            <hr />
            <div className="sub-paper-barcode" dir="ltr">
              {bars(number).map((w, i) => (
                <i key={i} style={{ width: w + 'px', opacity: i % 5 === 4 ? 0 : 1 }} />
              ))}
            </div>
            <p className="sub-paper-thanks">
              {ar ? '★ شكرًا إنك معانا ★' : '★ THANK YOU FOR JOINING ★'}
            </p>
            <span className="sub-paper-stamp" aria-hidden="true">
              <span>{ar ? 'مفعّل' : 'ACTIVE'}</span>
            </span>
          </article>
        </div>

        <button
          ref={button}
          type="button"
          className="primary sub-receipt-done"
          onClick={dismiss}
          disabled={stage !== 'complete'}
        >
          {ar ? 'يلا بينا' : 'Let’s go'}
        </button>
      </section>
    </div>,
    document.body,
  );
}
