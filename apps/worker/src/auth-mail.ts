import type pg from 'pg';
import type { ServiceConfig } from '../../api/src/config.js';
import { unseal } from '../../api/src/outbox.js';
import { createMailer, MailFailure } from '../../api/src/mail/mailer.js';
import { mailTemplate, type MailKind } from '../../api/src/mail/templates.js';

/** Where each notification's button leads; reset-style mail carries its own token link. */
const linkPaths: Partial<Record<MailKind, string>> = {
  password_changed: '/login',
  onboarding_payment_confirmed: '/merchant',
  onboarding_payment_rejected: '/onboarding',
  onboarding_receipt_submitted: '/platform/onboarding-payments',
  merchant_welcome: '/onboarding',
  subscription_notice: '/merchant?tab=subscription',
};

export async function runAuthMail(pool: pg.Pool, c: ServiceConfig) {
  const job = (await pool.query('SELECT * FROM claim_auth_mail()')).rows[0];
  if (!job) return false;
  let status = 'sent',
    error: string | null = null;
  try {
    const kind = job.kind as MailKind;
    const payload = (job.payload ?? {}) as Record<string, unknown>;
    const resetLink = () =>
      c.PUBLIC_APP_ORIGIN +
      '/reset-password/' +
      unseal(String(payload.encryptedToken), c.AUTH_PEPPER) +
      (kind === 'merchant_welcome' ? '?welcome=1' : '');
    // A confirmation queued before the live flag existed (071) went to a published shop.
    const live = payload.live !== false;
    // A welcome queued before 072 still carries a password link; newer ones follow a verified code.
    const link =
      kind === 'email_verification'
        ? undefined
        : kind === 'password_reset' ||
            (kind === 'merchant_welcome' && typeof payload.encryptedToken === 'string')
          ? resetLink()
          : kind === 'onboarding_payment_confirmed' && !live
            ? c.PUBLIC_APP_ORIGIN + '/onboarding'
            : kind === 'onboarding_payment_rejected' &&
                payload.renewal === true &&
                !payload.suspended
              ? c.PUBLIC_APP_ORIGIN + '/merchant?tab=subscription'
              : c.PUBLIC_APP_ORIGIN + (linkPaths[kind] ?? '/login');
    const code =
      kind === 'email_verification'
        ? unseal(String(payload.encryptedCode), c.AUTH_PEPPER)
        : undefined;
    const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
    const content = mailTemplate(kind, job.locale, {
      link,
      business: text(payload.shopName),
      reason: text(payload.reason),
      suspended: payload.suspended === true,
      live,
      renewal: payload.renewal === true,
      code,
      stage: text(payload.stage),
      date: text(payload.date),
      payBy: text(payload.payBy),
      origin: c.PUBLIC_APP_ORIGIN,
    });
    await createMailer(c, pool).send({
      ...content,
      to: job.email,
      idempotencyKey: job.mail_id,
      metadata: {
        kind: job.kind,
        ...(link ? { link } : {}),
        ...(code ? { code } : {}),
        expiresAt: job.expires_at.toISOString(),
      },
    });
  } catch (cause) {
    if (cause instanceof MailFailure) {
      status = cause.outcome;
      error = cause.code;
    } else {
      status = 'failed';
      error = 'MAIL_EXECUTION_FAILED';
    }
  }
  await pool.query('SELECT finish_auth_mail($1,$2,$3,$4)', [
    job.mail_id,
    job.lease_id,
    status,
    error,
  ]);
  return true;
}
