import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subscriptionAlertText } from '../../apps/web/src/features/SubscriptionAlert.js';
import type { SubscriptionAlertState } from '../../packages/contracts/src/owner-plan.js';

const alert = (
  stage: SubscriptionAlertState['stage'],
  extra: Partial<SubscriptionAlertState> = {},
): SubscriptionAlertState => ({ stage, endsAt: null, payBy: null, inReview: false, ...extra });
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

test('the first screen counts the days, and tells staff to tell the owner', () => {
  const soon = (n: number, owner: boolean) =>
    subscriptionAlertText(alert('period_ending', { endsAt: inDays(n) }), 'ar', owner, 'both')!;
  assert.equal(soon(0, true).title, 'اشتراك المحل بيخلص النهارده');
  assert.equal(soon(1, true).title, 'اشتراك المحل بيخلص بكرة');
  assert.equal(soon(2, true).title, 'اشتراك المحل بيخلص بعد يومين');
  assert.equal(soon(5, true).title, 'اشتراك المحل بيخلص بعد 5 أيام');
  assert.doesNotMatch(soon(5, true).text, /بلّغ صاحب المحل/);
  assert.match(soon(5, false).text, /بلّغ صاحب المحل/);
});

test('it names only what this shop has, and never asks for a payment already sent', () => {
  const stopped = (services: 'loyalty' | 'menu', inReview = false) =>
    subscriptionAlertText(alert('stopped', { inReview }), 'ar', true, services)!;
  assert.equal(stopped('loyalty').title, 'الأختام الجديدة واقفة دلوقتي');
  assert.equal(stopped('menu').title, 'طلبات المنيو واقفة دلوقتي');
  assert.match(stopped('menu').text, /ادفع/);
  assert.doesNotMatch(stopped('menu', true).text, /ادفع/);
});

test('late payment that stops nothing at the till is only for the owner', () => {
  assert.ok(subscriptionAlertText(alert('grace'), 'en', true, 'both'));
  assert.equal(subscriptionAlertText(alert('grace'), 'en', false, 'both'), null);
});
