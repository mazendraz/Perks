import { useState, type FormEvent } from 'react';
import type { Language } from '../../../../packages/contracts/src/index.js';
import { api, ApiError, errorText, setCsrf } from '../api.js';
import { PasswordField } from '../controls/PasswordField.js';
import { latinDigits } from '../digit-input.js';
import { SocialButtons } from './SocialSignIn.js';
import { EmailTypoHint } from './EmailTypoHint.js';

export const ADD_SHOP_PATH = '/merchant/onboarding';
/** The plan picked on the landing page, preselected later in the setup's payment step. */
export const SIGNUP_PLAN_KEY = 'perks-signup-plan';
const PLAN_NAMES: Record<string, [ar: string, en: string]> = {
  starter: ['Starter', 'Starter'],
  growth: ['Growth', 'Growth'],
  pro: ['Pro', 'Pro'],
  menu: ['المنيو', 'Menu'],
  menu_orders: ['المنيو بالطلبات', 'Menu with ordering'],
};
/** What the landing page sold: the card, the menu or both, and which menu. */
export const SIGNUP_PRODUCT_KEY = 'perks-signup-product';
export const SIGNUP_MENU_KEY = 'perks-signup-menu';
const PRODUCTS = ['loyalty', 'menu', 'both'];

function rememberProduct() {
  const query = new URLSearchParams(location.search);
  const product = query.get('product') ?? '';
  const menu = query.get('menu') ?? '';
  try {
    if (PRODUCTS.includes(product)) localStorage.setItem(SIGNUP_PRODUCT_KEY, product);
    if (menu === 'show' || menu === 'order') localStorage.setItem(SIGNUP_MENU_KEY, menu);
  } catch {
    /* Storage blocked: the owner picks again while setting up. */
  }
  return PRODUCTS.includes(product) ? product : null;
}

function rememberPlan(): string | null {
  const plan = new URLSearchParams(location.search).get('plan') ?? '';
  if (!PLAN_NAMES[plan]) return null;
  try {
    localStorage.setItem(SIGNUP_PLAN_KEY, plan);
  } catch {
    /* Storage blocked: the owner simply picks the plan again later. */
  }
  return plan;
}

/**
 * Self sign-up on one screen: name, phone and password. The phone is the sign-in; an email is only
 * asked for as a way back into a forgotten password, and nothing waits for a code.
 */
export function MerchantSignup({ lang }: { lang: Language }) {
  const ar = lang === 'ar';
  const [plan] = useState(rememberPlan);
  const [product] = useState(rememberProduct);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const taken =
    error instanceof ApiError &&
    ['PHONE_ALREADY_REGISTERED', 'EMAIL_ALREADY_REGISTERED'].includes(error.code);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ csrfToken?: string }>('/auth/merchant-register', {
        method: 'POST',
        body: { name, phone, email: email || null, password, locale: lang },
      });
      if (result.csrfToken) setCsrf(result.csrfToken);
      location.assign('/onboarding');
    } catch (failure) {
      setError(failure);
      setBusy(false);
    }
  }

  return (
    <main id="main" className="auth-reset">
      <section className="panel" aria-labelledby="merchant-signup-title">
        <h1 id="merchant-signup-title">{ar ? 'اعمل حساب لمحلّك' : 'Create your shop account'}</h1>
        <p className="muted">
          {ar
            ? 'أول 14 يوم مجانًا، ومش هتدفع حاجة دلوقتي.'
            : 'The first 14 days are free, with nothing to pay now.'}
        </p>
        {plan && (
          <p className="notice">
            <span>
              {ar ? 'اخترت باقة ' : 'You picked the '}
              <bdi>
                <strong>{PLAN_NAMES[plan]![ar ? 0 : 1]}</strong>
              </bdi>
              {product === 'both' &&
                !plan.startsWith('menu') &&
                (ar ? ' ومعاها المنيو' : ' with the menu')}
              {ar
                ? '. تقدر تغيّرها وانت بتجهّز محلك.'
                : ' plan. You can change it while setting up your shop.'}
            </span>
          </p>
        )}
        <SocialButtons lang={lang} />
        <form onSubmit={register} aria-busy={busy}>
          <label>
            {ar ? 'اسمك' : 'Your name'}
            <input
              autoComplete="name"
              minLength={2}
              maxLength={120}
              required
              disabled={busy}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            {ar ? 'رقم موبايلك (هتدخل بيه)' : 'Your mobile number (you sign in with it)'}
            <input
              type="tel"
              dir="ltr"
              autoComplete="tel"
              inputMode="tel"
              placeholder="01xxxxxxxxx"
              maxLength={24}
              required
              disabled={busy}
              value={phone}
              onChange={(e) => setPhone(latinDigits(e.target.value))}
            />
          </label>
          <PasswordField
            label={ar ? 'كلمة المرور' : 'Password'}
            lang={lang}
            required
            autoComplete="new-password"
            minLength={10}
            disabled={busy}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            rule="new"
          />
          <label>
            {ar ? 'الإيميل (اختياري)' : 'Email (optional)'}
            <input
              type="email"
              dir="ltr"
              autoComplete="email"
              inputMode="email"
              maxLength={254}
              disabled={busy}
              value={email}
              onChange={(e) => setEmail(e.target.value.trim())}
            />
            <EmailTypoHint email={email} lang={lang} onUse={setEmail} />
          </label>
          <small className="field-hint">
            {ar
              ? 'بيفيدك لو نسيت الباسورد، وعليه بنبعت نتيجة الدفع.'
              : 'It gets you back in if you forget the password, and we send payment results to it.'}
          </small>
          {error != null && (
            <p className="notice error" role="alert">
              {errorText(error, lang)}{' '}
              {taken && <a href="/login">{ar ? 'سجّل دخول' : 'Sign in'}</a>}
            </p>
          )}
          <div className="form-actions">
            <button className="primary" disabled={busy} aria-busy={busy}>
              {busy
                ? ar
                  ? 'بنعمل حسابك…'
                  : 'Creating your account…'
                : ar
                  ? 'اعمل الحساب وجهّز محلك'
                  : 'Create account and set up your shop'}
            </button>
          </div>
          <p className="muted small-print">
            {ar ? 'بالتسجيل إنت موافق على ' : 'By signing up you agree to the '}
            <a href={'/terms?lang=' + lang}>{ar ? 'الشروط' : 'Terms'}</a>
            {ar ? ' و' : ' and '}
            <a href={'/privacy?lang=' + lang}>{ar ? 'سياسة الخصوصية' : 'Privacy policy'}</a>.
          </p>
        </form>
        <p>
          <a href={ADD_SHOP_PATH}>
            {ar ? 'عندك حساب؟ سجّل دخول' : 'Already have an account? Sign in'}
          </a>
        </p>
      </section>
    </main>
  );
}
