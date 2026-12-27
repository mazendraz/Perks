import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { mailTemplate } from '../../apps/api/src/mail/templates.js';
import { FileSinkMailer } from '../../apps/api/src/mail/mailer.js';
import { readConfig } from '../../apps/api/src/config.js';

test('Arabic/English invitation, recovery and change confirmation match reviewed HTML/text snapshots without subject tokens', async () => {
  const expected = JSON.parse(await readFile('tests/fixtures/mail-templates.json', 'utf8'));
  const actual: Record<string, unknown> = {};
  for (const locale of ['ar', 'en'] as const)
    for (const kind of ['invitation', 'password_reset', 'password_changed'] as const) {
      const value = mailTemplate(kind, locale, {
        link:
          'https://nuqta.example.test/' +
          (kind === 'password_changed'
            ? 'login'
            : (kind === 'invitation' ? 'invite' : 'reset-password') + '/fixture-token'),
        business: 'Ghazal Cafe',
      });
      actual[locale + ':' + kind] = value;
      assert.ok(!value.subject.includes('fixture-token'));
      assert.ok(value.text.includes('https://nuqta.example.test/'));
      assert.ok(value.html.includes('dir="' + (locale === 'ar' ? 'rtl' : 'ltr') + '"'));
    }
  assert.deepEqual(actual, expected);
  const escaped = mailTemplate('invitation', 'en', {
    business: '<img src=x onerror=alert(1)>',
    link: 'https://nuqta.example.test/invite/fixture-token',
  });
  assert.ok(!escaped.html.includes('<img'));
  assert.ok(escaped.html.includes('&lt;img'));
  assert.throws(() => mailTemplate('password_reset', 'en', { link: 'javascript:alert(1)' }));
});
test('the local mail sink writes a complete file once under concurrency and forbids deployed environments and conflicting intents', async () => {
  await mkdir('.local', { recursive: true });
  const root = await mkdtemp(resolve('.local', 'file-mail-test-'));
  try {
    const c = readConfig({ APP_ENV: 'test', MAIL_TRANSPORT: 'file', MAIL_FILE_ROOT: root });
    const mailer = new FileSinkMailer(c),
      id = randomUUID();
    const message = {
      ...mailTemplate('password_reset', 'en', {
        link: 'http://localhost/reset-password/fixture-token',
      }),
      to: 'synthetic@nuqta.test',
      idempotencyKey: id,
    };
    await Promise.all([mailer.send(message), mailer.send(message)]);
    assert.deepEqual(await readdir(root), [id + '.json']);
    const stored = JSON.parse(await readFile(resolve(root, id + '.json'), 'utf8'));
    assert.equal(stored.text, message.text);
    await assert.rejects(
      mailer.send({ ...message, to: 'different@nuqta.test' }),
      /MAIL_INTENT_CONFLICT/,
    );
    await assert.rejects(
      mailer.send({ ...message, idempotencyKey: '../invalid' }),
      /MAIL_INTENT_CONFLICT/,
    );
    assert.throws(() => new FileSinkMailer({ ...c, APP_ENV: 'production' }), /forbidden/);
  } finally {
    assert.ok(resolve(root).startsWith(resolve('.local') + sep));
    await rm(root, { recursive: true, force: true });
  }
});
test('self-service onboarding mail welcomes, reports the review outcome and escapes reviewer text', () => {
  const link = 'https://nuqta.example.test/onboarding';
  const welcome = mailTemplate('merchant_welcome', 'ar', {
    link: 'https://nuqta.example.test/reset-password/fixture-token?welcome=1',
  });
  assert.equal(welcome.subject, 'أهلًا بيك! حسابك جاهز · Perks');
  assert.ok(welcome.text.startsWith('أهلًا بيك! حسابك جاهز\n\nفاضل خطوة واحدة'));
  assert.ok(!welcome.text.includes('لو طلبت تغيير الباسورد'));
  assert.ok(!welcome.subject.includes('fixture-token'));

  const confirmed = mailTemplate('onboarding_payment_confirmed', 'en', {
    link,
    business: 'Ghazal Cafe',
    live: true,
  });
  assert.ok(confirmed.text.includes('subscription transfer for Ghazal Cafe'));
  assert.ok(confirmed.text.includes('no change to its dates'));
  assert.ok(confirmed.text.includes('Open shop dashboard:'));
  // Confirmed before publishing: the owner is told to publish, not sent to a dashboard.
  const unpublished = mailTemplate('onboarding_payment_confirmed', 'ar', {
    link,
    business: 'كافيه غزال',
    live: false,
  });
  assert.ok(unpublished.text.includes('فاضل تنشر محلك'));
  assert.ok(unpublished.text.includes('انشر محلك: ' + link));

  const paused = mailTemplate('onboarding_payment_rejected', 'en', {
    link,
    business: 'Ghazal Cafe',
    reason: '<b>Amount</b> missing',
    suspended: true,
  });
  assert.ok(paused.text.includes('the subscription is paused'));
  assert.ok(paused.text.includes('All shop, customer, card and stamp data is kept'));
  assert.ok(paused.text.includes('Reason: <b>Amount</b> missing'));
  assert.ok(paused.html.includes('Reason: &lt;b&gt;Amount&lt;/b&gt; missing'));
  assert.ok(!paused.html.includes('<b>Amount'));
  const pending = mailTemplate('onboarding_payment_rejected', 'ar', {
    link,
    business: 'كافيه غزال',
    reason: 'المبلغ ناقص',
  });
  assert.ok(pending.text.includes('عشان نكمّل تفعيل محلك'));
  assert.ok(!pending.text.includes('اتوقف'));

  const review = mailTemplate('onboarding_receipt_submitted', 'ar', {
    link: 'https://nuqta.example.test/platform/onboarding-payments',
    business: 'كافيه غزال',
  });
  assert.ok(review.text.includes('كافيه غزال رفع إيصال تحويل الاشتراك'));
  assert.ok(review.text.includes('والمحل مستني موافقتك عشان يشتغل'));
});
test('the verification code email shows the code, no link, and the shared brand layout', () => {
  const mail = mailTemplate('email_verification', 'ar', {
    code: '042917',
    origin: 'https://perks.example.test',
  });
  assert.equal(mail.subject, 'كود تأكيد الإيميل · Perks');
  assert.ok(!mail.subject.includes('042917'));
  assert.ok(mail.text.includes('الكود: 042917'));
  assert.ok(mail.html.includes('>042917</div>'));
  assert.ok(mail.html.includes('https://perks.example.test/brand/perks-email-logo.png'));
  assert.ok(!mail.html.includes('<a href'));
  assert.ok(mail.text.includes('10 دقايق'));
  // Anything but six digits is never rendered as a code.
  assert.ok(!mailTemplate('email_verification', 'en', { code: '<b>1</b>' }).html.includes('<b>1'));
  assert.throws(() => mailTemplate('email_verification', 'en', { origin: 'javascript:x' }));
  // Welcome after the verified code: no password link, straight to the setup.
  const welcome = mailTemplate('merchant_welcome', 'en', {
    link: 'https://perks.example.test/onboarding',
  });
  assert.equal(welcome.subject, 'Welcome to Perks! · Perks');
  assert.ok(welcome.text.includes('Continue setup: https://perks.example.test/onboarding'));
});

test('the ended-subscription email gives the last day to pay, and stops saying it without one', () => {
  const mail = (locale: 'ar' | 'en', payBy?: string) =>
    mailTemplate('subscription_notice', locale, {
      link: 'https://nuqta.example.test/merchant?tab=subscription',
      business: 'Ghazal Cafe',
      stage: 'period_ended',
      date: '2026-03-10T09:00:00Z',
      ...(payBy ? { payBy } : {}),
    }).text;
  assert.match(mail('ar', '2026-03-12T09:00:00Z'), /خلص يوم 10 مارس.*لحد 12 مارس/s);
  assert.match(mail('en', '2026-03-12T09:00:00Z'), /ended on 10 March 2026.*until 12 March 2026/s);
  assert.match(mail('ar'), /لحد يومين بعدها/);
});
