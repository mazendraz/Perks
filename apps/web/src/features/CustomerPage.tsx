import { claimOrder, orderFromLink } from './menu/menu-order.js';
import { OrderStamps } from './menu/OrderStamps.js';
import './customer-page.css';
import './join-card.css';
import { JoinLogo } from './JoinLogo.js';
import { PhoneInput } from '../controls/PhoneInput.js';
import type { LegalNotice } from '../../../../packages/contracts/src/legal.js';
import { Select } from '../controls/Select.js';
import { FieldErrors, fieldProps } from '../FieldErrors.js';
import type { VisitNotice } from './StampRequests.js';
import { CustomerRequests } from './StampRequests.js';
import { useLiveRefresh } from '../live-events.js';
import { RefreshQueue } from '../refresh-queue.js';
import { ActionLabel } from '../../../../packages/ui/src/Icon.js';
import { RedeemRewards, type RewardAction } from './RedeemRewards.js';
import { WalletPanel, useWalletAvailability } from './WalletPanel.js';
import { CardSwitcher } from './CardSwitcher.js';
import { useCardExperience } from '../useCardExperience.js';
import { useShopTheme } from '../useShopTheme.js';
import { StampCelebration, gainedStamp, type StampMoment } from './StampCelebration.js';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  type FormEvent,
  type ReactNode,
  type CSSProperties,
} from 'react';
import type {
  Language,
  Session,
  SavedCard,
  Reward,
} from '../../../../packages/contracts/src/index.js';
import { api, errorText, formErrorText, ApiError, setCsrf } from '../api.js';
import { AccountRestore, ConnectionRetry, DeviceNotices } from './CustomerRecovery.js';
import { PasskeyOpen, PasskeySetup } from './CustomerPasskey.js';
import { navigate, replaceRoute } from '../useRoute.js';
import { intlLocale } from '../locale.js';
import { Skeleton } from '../controls/Skeleton.js';
/** Card reveal (720ms) plus a short pause so the new card is seen before the code. */
export const FIRST_CARD_MOMENT_MS = 1600;

/** No answer about the customer or the shop: the connection, a timeout or the server. */
const transient = (error: unknown) =>
  !(error instanceof ApiError) || error.status === 0 || error.status === 429 || error.status >= 500;

export function EnrollmentPage({
  slug,
  lang,
  session,
  refresh,
}: {
  slug: string;
  lang: Language;
  session: Session | null;
  refresh: () => Promise<void>;
}) {
  const ar = lang === 'ar',
    deviceBound = !!session?.user.deviceBound;
  const [info, setInfo] = useState<{
      merchant: {
        id: string;
        name: string;
        terms: string;
        primary_color: string;
        accent_color: string;
        surface_color: string;
        status: string;
        logo_asset_id?: string | null;
      };
      branches: { id: string; name: string }[];
      programs: {
        id: string;
        name: string;
        versionId: string;
        threshold: number;
        rewardTitle: string;
        rewardTerms: string;
        termsHash: string;
      }[];
    } | null>(null),
    [program, setProgram] = useState(''),
    [alias, setAlias] = useState(session?.user.displayName || ''),
    [phone, setPhone] = useState(''),
    [terms, setTerms] = useState(false),
    [notify, setNotify] = useState(false),
    [legal, setLegal] = useState<LegalNotice | null>(null),
    [busy, setBusy] = useState(false),
    [prepared, setPrepared] = useState(deviceBound),
    [error, setError] = useState(''),
    [validation, setValidation] = useState<ApiError | null>(null);
  // A new card is tied to the number: the customer sees it once more before it is saved, since a
  // wrong digit means a second account (or someone else's number).
  // The account exists but this browser cannot open it: what was being joined waits for the restore.
  const [restore, setRestore] = useState<Record<string, unknown> | null>(null);
  // The page could not be read (offline, timeout, server error): retry, never a new sign-up.
  const [unreachable, setUnreachable] = useState(false),
    [attempt, setAttempt] = useState(0),
    // A known customer: true once we know they do not hold this shop's card yet.
    [newHere, setNewHere] = useState(false),
    finishing = useRef(false);
  const failed = (error: unknown) => {
    if (transient(error)) setUnreachable(true);
    else setError(errorText(error, lang).split(' · ')[0]!);
  };
  const [askPhone, setAskPhone] = useState(false),
    phoneConfirmed = useRef(false),
    joinForm = useRef<HTMLFormElement>(null);
  useEffect(() => {
    let active = true;
    setTerms(false);
    setLegal(null);
    void api<LegalNotice>('/public/legal?lang=' + lang)
      .then((value) => {
        if (active) setLegal(value);
      })
      .catch((error) => {
        if (active) failed(error);
      });
    return () => {
      active = false;
    };
  }, [lang, attempt]);
  useEffect(() => {
    let alive = true;
    void api<NonNullable<typeof info>>('/public/merchants/' + encodeURIComponent(slug))
      .then((value) => {
        if (!alive) return;
        setInfo(value);
        setProgram(value.programs[0]?.id || '');
      })
      .catch((error) => {
        if (alive) failed(error);
      });
    if (!deviceBound)
      void api<{ csrfToken: string }>('/customer/bootstrap')
        .then((value) => {
          if (!alive) return;
          if (!session) setCsrf(value.csrfToken);
          setPrepared(true);
        })
        .catch((error) => {
          if (alive) failed(error);
        });
    else setPrepared(true);
    return () => {
      alive = false;
    };
  }, [slug, session?.user.id, deviceBound, attempt]);
  // A customer who already has this shop's card goes straight to it, whatever link brought them.
  const merchantId = info?.merchant.id;
  const cardHere = async () =>
    (await api<{ cards: SavedCard[] }>('/me/memberships', { workspace: 'customer' })).cards.find(
      (card) => card.merchant_id === merchantId && card.status === 'active',
    );
  useEffect(() => {
    if (!deviceBound || !merchantId || finishing.current) return;
    let alive = true;
    setNewHere(false);
    void cardHere()
      .then((card) => {
        if (!alive || finishing.current) return;
        if (card) replaceRoute('/customer/' + card.id + location.search);
        else {
          // Opened from the Wallet in another tab while the ways back were on screen.
          setRestore(null);
          setNewHere(true);
        }
      })
      .catch((error) => {
        if (alive) failed(error);
      });
    return () => {
      alive = false;
    };
  }, [deviceBound, session?.user.id, merchantId, attempt]);
  // Signed up from a menu order: the new card takes that order's stamp. Known only to the phone
  // that sent the order; a copied link brings nothing.
  const [order] = useState(() => orderFromLink(location.search));
  const openCard = async (result: { membershipId: string; alreadyMember?: boolean }) => {
    if (order && !result.alreadyMember) claimOrder(order, result.membershipId);
    await refresh();
    const context = new URLSearchParams(location.search);
    context.delete('menu');
    context.delete('order');
    if (!result.alreadyMember) context.set('new', '1');
    navigate(
      '/customer/' + result.membershipId + (context.toString() ? '?' + context.toString() : ''),
    );
  };
  // Asked once at sign-up: reminders about this card on the phone and on WhatsApp.
  const saveNotify = async (merchantId: string) => {
    if (!notify) return;
    for (const channel of ['push', 'whatsapp'])
      await api('/me/merchants/' + merchantId + '/preferences', {
        method: 'PATCH',
        body: { channel, granted: true },
      }).catch(() => {
        /* The customer can still turn it on from My account. */
      });
  };
  const join = async (event: FormEvent) => {
    event.preventDefault();
    if (!info || !prepared || !legal || legal.locale !== lang || (deviceBound && !newHere)) return;
    const chosen = info.programs.find((p) => p.id === program);
    if (!chosen) return;
    if (!deviceBound && !phoneConfirmed.current) {
      setAskPhone(true);
      return;
    }
    phoneConfirmed.current = false;
    setAskPhone(false);
    setBusy(true);
    let enrollBody: Record<string, unknown> | null = null;
    setError('');
    setValidation(null);
    const query = new URLSearchParams(location.search),
      requestedBranch = query.get('b'),
      branchId =
        info.branches.find((b) => b.id === requestedBranch)?.id ||
        (!requestedBranch ? info.branches[0]?.id : undefined);
    if (!branchId) {
      setError(
        ar
          ? 'الفرع مش متاح دلوقتي. اعمل سكان للكود الحالي.'
          : 'This branch is unavailable. Scan its current code.',
      );
      setBusy(false);
      return;
    }
    try {
      const common = (enrollBody = {
        merchantId: info.merchant.id,
        programId: chosen.id,
        programVersionId: chosen.versionId,
        branchId,
        // A known customer accepts with the button itself; the terms are linked right under it.
        acceptedTerms: deviceBound || terms,
        acceptedTermsHash: chosen.termsHash,
        acceptedPrivacyVersion: legal.acceptance.version,
        acceptedPrivacyHash: legal.acceptance.hash,
        acceptedPrivacyLocale: legal.locale,
        source: query.get('src') === 'nfc' ? 'nfc' : query.get('src') === 'qr' ? 'qr' : 'link',
      });
      if (deviceBound) {
        const result = await api<{ membershipId: string; alreadyMember: boolean }>(
          '/me/memberships',
          {
            method: 'POST',
            key: crypto.randomUUID(),
            body: {
              ...common,
              alias: session?.user.displayName || alias || (ar ? 'عميل' : 'Customer'),
            },
          },
        );
        await saveNotify(info.merchant.id);
        await openCard(result);
      } else {
        const result = await api<{
          membershipId: string;
          alreadyMember: boolean;
          csrfToken: string;
        }>('/customer/register', {
          method: 'POST',
          body: {
            ...common,
            displayName: alias,
            phone,
            placementCode: query.get('code') || undefined,
          },
        });
        setCsrf(result.csrfToken);
        await saveNotify(info.merchant.id);
        await openCard(result);
      }
    } catch (error) {
      // The device cookie exists before registration, so a lost committed reply
      // can recover the card without storing a bearer token or re-entering a number.
      if (error instanceof ApiError && error.status === 0) {
        try {
          const restored = await api<Session>('/session', { workspace: 'customer' });
          setCsrf(restored.csrfToken);
          const cards = await api<{ cards: SavedCard[] }>('/me/memberships', {
            workspace: 'customer',
          });
          const card = cards.cards.find(
            (card) => card.merchant_id === info.merchant.id && card.program_id === chosen.id,
          );
          if (card) {
            await openCard({ membershipId: card.id });
            return;
          }
        } catch {
          /* Keep the form and original network error for a deliberate retry. */
        }
      }
      // The account exists but this browser cannot open it: the ways back, not a dead end.
      if (
        error instanceof ApiError &&
        enrollBody &&
        [
          'CUSTOMER_PHONE_EXISTS',
          'CUSTOMER_DEVICE_REVOKED',
          'DEVICE_SCOPE_RECOVERY_REQUIRED',
        ].includes(error.code)
      ) {
        setRestore({ ...enrollBody, alias: session?.user.displayName || alias });
        setBusy(false);
        return;
      }
      setValidation(error instanceof ApiError ? error : null);
      setError(formErrorText(error, lang).split(' · ')[0]!);
      if (
        error instanceof ApiError &&
        ['TERMS_CHANGED', 'PROGRAM_VERSION_CHANGED', 'PRIVACY_CHANGED'].includes(error.code)
      ) {
        setTerms(false);
        try {
          const value = await api<NonNullable<typeof info>>(
            '/public/merchants/' + encodeURIComponent(slug),
          );
          setInfo(value);
          setProgram(value.programs[0]?.id || '');
          setLegal(await api<LegalNotice>('/public/legal?lang=' + lang));
        } catch {
          /* Consent remains unchecked. */
        }
      }
    } finally {
      setBusy(false);
    }
  };
  // The account is open here now. Terms accepted before the restore still count, so the card this
  // customer was joining opens without asking again.
  const restored = async (body: Record<string, unknown> | null) => {
    finishing.current = true;
    try {
      await refresh();
      const card = await cardHere();
      if (card) {
        replaceRoute('/customer/' + card.id + location.search);
        return;
      }
      if (body && info) {
        const result = await api<{ membershipId: string; alreadyMember: boolean }>(
          '/me/memberships',
          { method: 'POST', key: crypto.randomUUID(), body },
        );
        await saveNotify(info.merchant.id);
        await openCard(result);
        return;
      }
      setRestore(null);
      setNewHere(true);
    } finally {
      finishing.current = false;
    }
  };
  useShopTheme(
    info && {
      primary: info.merchant.primary_color,
      accent: info.merchant.accent_color,
      surface: info.merchant.surface_color,
    },
    'page',
  );
  // The header and footer belong to the app: this page restyles them only while it is open.
  useLayoutEffect(() => {
    document.documentElement.dataset.joinPage = '';
    return () => {
      delete document.documentElement.dataset.joinPage;
    };
  }, []);
  const chosen = info?.programs.find((p) => p.id === program);
  const termsDetails = (shopTerms: string, plan: typeof chosen) => (
    <details>
      <summary>{ar ? 'الشروط والخصوصية' : 'Terms and privacy'}</summary>
      {shopTerms.trim() && <p>{shopTerms}</p>}
      {plan && (
        <p>
          <strong>{plan.rewardTitle}</strong>
        </p>
      )}
      <p>{plan?.rewardTerms}</p>
      <p>
        {ar
          ? 'بنحفظ اسمك ورقمك للكارت واسترجاعه بطلبك، وبنربطه بالجهاز ده. ممكن نستخدم موقعك لحظة السكان أو الطلب بس عشان نعرف إنت في أنهي فرع، ومش بنحفظه. التسجيل مش موافقة على التسويق.'
          : 'Your name and number are used for your card and recovery you request. The card is linked to this device. Your location may be used only at the moment you scan or send a request, to know which branch you are at, and is never stored. Registration does not opt you into marketing.'}
      </p>
      {import.meta.env.DEV && (
        <p className="muted">
          {ar
            ? 'مسودة محلية، والمراجعة القانونية مطلوبة قبل الإطلاق.'
            : 'Local draft. Legal review is required before launch.'}
        </p>
      )}
      <nav
        className="legal-links"
        aria-label={ar ? 'اقرأ الشروط والخصوصية' : 'Read terms and privacy'}
      >
        <a href={'/privacy?lang=' + lang} target="_blank" rel="noopener noreferrer">
          {ar ? 'الخصوصية كاملة' : 'Full privacy notice'}
        </a>
        <a href={'/terms?lang=' + lang} target="_blank" rel="noopener noreferrer">
          {ar ? 'شروط الاستخدام' : 'Terms of use'}
        </a>
      </nav>
    </details>
  );
  if (unreachable && !restore)
    return (
      <ConnectionRetry
        lang={lang}
        retry={async () => {
          setUnreachable(false);
          setError('');
          setAttempt((n) => n + 1);
        }}
      />
    );
  const opening = deviceBound && !newHere && !restore && !error;
  return (
    <main
      id="main"
      className={'join-page join-card-page' + (order ? ' for-order' : '')}
      style={{ '--brand': info?.merchant.primary_color || '#2b55cf' } as CSSProperties}
    >
      {info ? (
        <>
          <div className="join-card-hero">
            <div className="join-card">
              <div className="join-card-face">
                {info.merchant.logo_asset_id && (
                  <JoinLogo
                    src={
                      '/api/v1/public/merchants/' +
                      info.merchant.id +
                      '/logos/' +
                      info.merchant.logo_asset_id
                    }
                    colors={{
                      primary: info.merchant.primary_color,
                      accent: info.merchant.accent_color,
                      surface: info.merchant.surface_color,
                    }}
                  />
                )}
                <span className="join-card-tag">
                  {ar ? 'كارتك قريب منك' : 'Your card, always close'}
                </span>
                <h1 dir="auto" data-long={info.merchant.name.length > 14 ? '' : undefined}>
                  {info.merchant.name}
                </h1>
                <p>
                  {ar ? 'كل زيارة بتقرّبك لمكافأة.' : 'Every visit brings you closer to a reward.'}
                </p>
              </div>
              {chosen && (
                <div className="join-card-reward">
                  <div>
                    <strong>{ar ? 'مكافأتك' : 'YOUR REWARD'}</strong>
                    <span>
                      {chosen.threshold} {ar ? 'أختام للمكافأة' : 'stamps to your reward'}
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 50 48"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="2" y="13.5" width="46" height="11" rx="3.6" />
                    <path d="M5.6 24.5v16.7a5 5 0 0 0 5 5h28.8a5 5 0 0 0 5-5V24.5M25 13.5v32.7" />
                    <path d="M25 13.5C21.5 7 17.5 2 13 2c-3.3 0-5 2.2-5 5 0 3.6 2.6 6.5 6 6.500M25 13.500C28.5 7 32.5 2 37 2c3.3 0 5 2.2 5 5 0 3.6-2.6 6.5-6 6.5" />
                  </svg>
                </div>
              )}
            </div>
          </div>
          <div className="join-sheet">
            {order && !opening && (
              <p className="join-order">
                {ar
                  ? `سجّل عشان تاخد ختم طلب #${order.number}`
                  : `Sign up to get the stamp for order #${order.number}`}
              </p>
            )}
            {restore ? (
              <AccountRestore
                merchantId={info.merchant.id}
                merchantName={info.merchant.name}
                phone={phone}
                lang={lang}
                onBack={() => setRestore(null)}
                onRestored={() => restored(restore)}
              />
            ) : opening ? (
              <p role="status">{ar ? 'بنفتح كارتك…' : 'Opening your card…'}</p>
            ) : (
              <form
                ref={joinForm}
                className="customer-first-visit"
                onSubmit={(event) => void join(event)}
              >
                <FieldErrors error={validation} lang={lang} />
                {error && (
                  <p className="notice error" role="alert">
                    {error}
                  </p>
                )}
                {info.programs.length > 1 && (
                  <label>
                    {ar ? 'اختار كارتك' : 'Choose your card'}
                    <Select
                      value={program}
                      onChange={(event) => {
                        setProgram(event.target.value);
                        setTerms(false);
                      }}
                    >
                      {info.programs.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                  </label>
                )}
                {deviceBound && (
                  <p className="join-hello">
                    <strong>
                      {session?.user.displayName
                        ? (ar ? 'أهلًا ' : 'Welcome back, ') + session.user.displayName
                        : ar
                          ? 'أهلًا بيك تاني'
                          : 'Welcome back'}
                    </strong>
                    <span>
                      {ar
                        ? 'الموبايل ده عارفك. الكارت هيتضاف لكروتك بضغطة.'
                        : 'This phone knows you. One tap adds this card to your cards.'}
                    </span>
                  </p>
                )}
                {!deviceBound && (
                  <>
                    <label>
                      {ar ? 'اسمك' : 'Your name'}
                      <input
                        required
                        autoComplete="name"
                        maxLength={60}
                        {...fieldProps(validation, 'displayName')}
                        value={alias}
                        onChange={(event) => setAlias(event.target.value)}
                      />
                    </label>
                    <label>
                      {ar ? 'رقم موبايلك' : 'Mobile number'}
                      <PhoneInput
                        lang={lang}
                        aria-label={ar ? 'رقم موبايلك' : 'Mobile number'}
                        required
                        {...fieldProps(validation, 'phone')}
                        value={phone}
                        onChange={(event) => {
                          setPhone(event.target.value);
                          setAskPhone(false);
                        }}
                      />
                    </label>
                  </>
                )}
                {!deviceBound && termsDetails(info.merchant.terms, chosen)}
                {!deviceBound && (
                  <label className="join-check">
                    <input
                      required
                      type="checkbox"
                      {...fieldProps(validation, 'acceptedTerms')}
                      checked={terms}
                      onChange={(event) => setTerms(event.target.checked)}
                    />
                    {ar
                      ? 'موافق على شروط البرنامج والمكافأة والخصوصية'
                      : 'I accept the program, reward and privacy terms'}
                  </label>
                )}
                <label className="join-check">
                  <input
                    type="checkbox"
                    checked={notify}
                    onChange={(event) => setNotify(event.target.checked)}
                  />
                  <span>
                    {ar
                      ? 'فكّرني لما مكافأتي تقرب أو تجهز'
                      : 'Remind me when my reward is close or ready'}
                  </span>
                  <small>
                    {ar
                      ? 'على الموبايل وواتساب، من المحل ده بس. تقدر تقفلها في أي وقت.'
                      : 'On your phone and WhatsApp, from this shop only. Turn it off any time.'}
                  </small>
                </label>
                {askPhone && (
                  <div className="join-phone-check" role="alert">
                    <span>{ar ? 'ده رقمك؟' : 'Is this your number?'}</span>
                    <bdi dir="ltr" className="join-phone-number">
                      {phone}
                    </bdi>
                    <small>
                      {ar
                        ? 'ده اللي هيرجّعلك كروتك لو غيّرت موبايلك، فاتأكد إنه صح.'
                        : 'It brings your cards back if you change phones, so make sure it is right.'}
                    </small>
                    <div className="form-actions">
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() => {
                          phoneConfirmed.current = true;
                          joinForm.current?.requestSubmit();
                        }}
                      >
                        {ar ? 'أيوه، افتح الكارت' : 'Yes, open my card'}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          setAskPhone(false);
                          joinForm.current
                            ?.querySelector<HTMLInputElement>(
                              'input[type=tel],input[inputmode=tel]',
                            )
                            ?.focus();
                        }}
                      >
                        {ar ? 'عدّل الرقم' : 'Change it'}
                      </button>
                    </div>
                  </div>
                )}
                <button
                  className="primary full"
                  hidden={askPhone}
                  disabled={busy || !prepared || !program || !legal || legal.locale !== lang}
                >
                  {busy
                    ? ar
                      ? 'بنجهّز كارتك…'
                      : 'Preparing your card…'
                    : ar
                      ? deviceBound
                        ? 'ضيف الكارت'
                        : 'افتح الكارت'
                      : deviceBound
                        ? 'Add this card'
                        : 'Open my card'}
                </button>
                {deviceBound && (
                  <>
                    <p className="muted">
                      {ar
                        ? 'لما تضيف الكارت، إنت موافق على شروط البرنامج والمكافأة والخصوصية.'
                        : 'By adding this card you accept the program, reward and privacy terms.'}
                    </p>
                    {termsDetails(info.merchant.terms, chosen)}
                  </>
                )}
                {!deviceBound && (
                  <p className="muted">
                    {ar
                      ? 'كارتك هيفضل على الجهاز ده. لو غيّرت موبايلك، افتحه من الـWallet أو اطلب من الكاشير في أي محل Perks يرجعهولك.'
                      : 'Your card stays on this device. If you change phones, open it from your Wallet or ask the cashier at any Perks shop to restore it.'}
                  </p>
                )}
                {!deviceBound && <PasskeyOpen lang={lang} onOpened={() => restored(null)} />}
              </form>
            )}
          </div>
        </>
      ) : error ? (
        <p className="notice error" role="alert">
          {error}
        </p>
      ) : (
        <p role="status">{ar ? 'بنفتح النشاط…' : 'Loading business…'}</p>
      )}
    </main>
  );
}

export function InvitePage({
  token,
  lang,
  refresh,
}: {
  token: string;
  lang: Language;
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const ar = lang === 'ar';
  const accept = async () => {
    setBusy(true);
    try {
      const accepted = await api<{ merchantId: string }>(
        '/invitations/' + encodeURIComponent(token) + '/accept',
        {
          method: 'POST',
          body: {},
        },
      );
      await refresh();
      const next = await api<Session>('/session');
      navigate(
        next.grants.find((g) => g.merchant_id === accepted.merchantId)?.role === 'cashier'
          ? '/cashier'
          : '/merchant',
      );
    } catch (e) {
      setError(errorText(e, lang));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel">
      <h1>{ar ? 'دعوة لفريق العمل' : 'Team invitation'}</h1>
      <p>
        {ar
          ? 'اقبل الدعوة بالبريد اللي اتبعتت عليه. صلاحياتك وفروعك بتتحدد من مالك النشاط.'
          : 'Accept with the invited email. Your business owner assigns your role and branches.'}
      </p>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy} aria-busy={busy} onClick={() => void accept()}>
        {ar ? 'قبول الدعوة' : 'Accept invitation'}
      </button>
    </section>
  );
}
type CardActivity = {
  id: string;
  public_reference: string;
  type: string;
  quantity: number;
  at: string;
  source?: string;
};

type CardDetails = { rewards?: Reward[]; activity?: CardActivity[]; error?: string };

function CardDetailsArea({ children }: { children: ReactNode }) {
  const area = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outer = area.current!;
    const inner = body.current!;
    if (typeof ResizeObserver === 'undefined' || typeof outer.animate !== 'function') return;
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let height = inner.offsetHeight;
    let animation: Animation | undefined;
    const clear = () => {
      animation?.cancel();
      animation = undefined;
      delete outer.dataset.resizing;
    };
    const observer = new ResizeObserver(() => {
      const nextHeight = inner.offsetHeight;
      if (nextHeight === height) return;
      const from = animation ? outer.getBoundingClientRect().height : height;
      height = nextHeight;
      clear();
      if (reducedMotion.matches || Math.abs(from - height) < 2) return;
      outer.dataset.resizing = 'true';
      animation = outer.animate([{ height: from + 'px' }, { height: height + 'px' }], {
        duration: 150,
        easing: 'ease-out',
      });
      animation.onfinish = clear;
    });
    observer.observe(inner);
    reducedMotion.addEventListener?.('change', clear);
    return () => {
      observer.disconnect();
      reducedMotion.removeEventListener?.('change', clear);
      clear();
    };
  }, []);
  return (
    <div className="customer-details-area" ref={area}>
      <div className="membership-content" ref={body}>
        {children}
      </div>
    </div>
  );
}

export function CustomerPage({
  lang,
  membershipId: routeId,
  stampDock,
}: {
  lang: Language;
  membershipId?: string;
  stampDock?: HTMLElement | null;
}) {
  const ar = lang === 'ar',
    [cards, setCards] = useState<SavedCard[]>([]),
    [loaded, setLoaded] = useState(false),
    [detailsByCard, setDetailsByCard] = useState<Record<string, CardDetails>>({});
  const [selectedId, setSelectedId] = useState<string>();
  const membershipId = routeId ?? (cards.find((item) => item.id === selectedId) ?? cards[0])?.id;
  const selectCard = useCallback(
    (id: string) => {
      setSelectedId(id);
      if (routeId) {
        // A placement query belongs to its original membership only.
        history.replaceState(history.state, '', '/customer/' + encodeURIComponent(id));
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    },
    [routeId],
  );
  const [waiting, setWaiting] = useState(false);
  const [rewardAction, setRewardAction] = useState<RewardAction | null>(null);
  const [visitNotice, setVisitNotice] = useState<VisitNotice | null>(null);
  const loadGeneration = useRef(0);
  const cardsQueue = useRef(new RefreshQueue());
  const detailsQueue = useRef(new RefreshQueue());
  const [loadError, setLoadError] = useState('');
  const { rewards, activity, error: detailsError } = detailsByCard[membershipId ?? ''] ?? {};
  const walletAvailability = useWalletAvailability();
  const requests = useRef(new Map<string, Promise<void>>());
  const readDetails = useCallback(
    (id: string) => {
      const pending = requests.current.get(id);
      if (pending) return pending;
      const generation = loadGeneration.current;
      const path = '/me/memberships/' + encodeURIComponent(id);
      const update = (patch: CardDetails) => {
        if (generation !== loadGeneration.current) return;
        setDetailsByCard((current) => ({
          ...current,
          [id]: { ...current[id], ...patch },
        }));
      };
      const read = Promise.allSettled([
        api<{ rewards: Reward[] }>(path + '/rewards', { timeoutMs: 10000 }).then(({ rewards }) =>
          update({ rewards }),
        ),
        api<{ activity: CardActivity[] }>(path + '/activity', { timeoutMs: 10000 }).then(
          ({ activity }) => update({ activity }),
        ),
      ])
        .then((results) => {
          const failure = results.find((result) => result.status === 'rejected');
          update({ error: failure ? errorText(failure.reason, lang) : undefined });
        })
        .finally(() => {
          if (requests.current.get(id) === read) requests.current.delete(id);
        });
      requests.current.set(id, read);
      return read;
    },
    [lang],
  );

  const loadCards = async () => {
    const generation = loadGeneration.current;
    await cardsQueue.current.run(async () => {
      try {
        const list = await api<{ cards: SavedCard[] }>('/me/memberships', { timeoutMs: 10000 });
        if (generation !== loadGeneration.current) return;
        setCards(list.cards);
        setSelectedId((current) =>
          list.cards.some((item) => item.id === current) ? current : list.cards[0]?.id,
        );
        setLoadError('');
        setLoaded(true);
      } catch (e) {
        if (generation !== loadGeneration.current) return;
        setLoadError(errorText(e, lang));
        setLoaded(true);
      }
    });
  };
  const load = async () => {
    if (membershipId) void detailsQueue.current.run(() => readDetails(membershipId));
    await loadCards();
  };
  useLiveRefresh('/me/events', load);
  useEffect(() => {
    void loadCards();
    return () => {
      loadGeneration.current++;
      requests.current.clear();
      cardsQueue.current.invalidate();
      detailsQueue.current.invalidate();
    };
  }, []);
  useLayoutEffect(() => {
    setVisitNotice(null);
    setWaiting(false);
    setRewardAction(null);
  }, [membershipId]);
  useEffect(() => {
    if (membershipId) void detailsQueue.current.run(() => readDetails(membershipId));
    return () => detailsQueue.current.invalidate();
  }, [membershipId, readDetails]);
  const selectedIndex = cards.findIndex((item) => item.id === membershipId);
  const previousId = selectedIndex < 0 ? undefined : cards[selectedIndex - 1]?.id;
  const nextId = selectedIndex < 0 ? undefined : cards[selectedIndex + 1]?.id;
  useEffect(() => {
    for (const id of [previousId, nextId]) {
      if (id && !detailsByCard[id]) void readDetails(id);
    }
  }, [previousId, nextId, readDetails]);

  const card = cards.find((x) => x.id === membershipId);
  useCardExperience(card?.id);
  useShopTheme(
    card && {
      primary: card.primary_color,
      accent: card.accent_color,
      surface: card.surface_color,
    },
  );
  // When the cashier approves (or a sticker visit is awarded), the card comes up full-screen
  // and the new stamp is pressed in front of the customer.
  const [moment, setMoment] = useState<StampMoment | null>(null),
    lastCard = useRef<SavedCard | null>(null);
  useLayoutEffect(() => {
    if (!card) return;
    const before = lastCard.current;
    lastCard.current = card;
    if (!before || !gainedStamp(before, card)) return;
    setMoment((open) =>
      open && open.to.id === card.id ? { ...open, to: card } : { from: before, to: card },
    );
  }, [card]);
  useEffect(() => {
    if (moment && moment.to.id !== membershipId) setMoment(null);
  }, [membershipId]);
  // A stamp that lands while a reward is waiting does not move the full card: say where it went.
  const savedBalance = useRef<{ id: string; balance: number } | null>(null);
  useEffect(() => {
    if (!card) return;
    const before = savedBalance.current;
    savedBalance.current = { id: card.id, balance: card.balance };
    if (before?.id === card.id && (card.pending_rewards ?? 0) > 0 && card.balance > before.balance)
      setVisitNotice({
        tone: 'info',
        text: ar
          ? 'الختم اتحفظ للكارت الجاي (' +
            card.balance +
            '). استبدل مكافأتك علشان يبدأ الكارت الجديد.'
          : 'Stamp saved for your next card (' +
            card.balance +
            '). Redeem your reward to start the new card.',
      });
  }, [card?.id, card?.balance, card?.pending_rewards]);
  return (
    <>
      <DeviceNotices lang={lang} />
      {moment && <StampCelebration moment={moment} lang={lang} onClose={() => setMoment(null)} />}
      {(loadError || detailsError) && (
        <div className="notice error" role="alert">
          {loadError || detailsError}
          {(loadError || detailsError) && (
            <button className="secondary small" onClick={() => void load()}>
              <ActionLabel icon="refresh">{ar ? 'جرّب تاني' : 'Try again'}</ActionLabel>
            </button>
          )}
        </div>
      )}
      {!loaded && (
        <div className="customer-card-loading" role="status">
          <span className="customer-card-placeholder" aria-hidden="true" />
          <p>{ar ? 'بنفتح كروتك المحفوظة…' : 'Opening your saved cards…'}</p>
        </div>
      )}
      <div className="customer-wallet">
        <div className="page-heading">
          <h1>{ar ? 'كروتي' : 'My cards'}</h1>
        </div>
        {!routeId && loaded && !loadError && !cards.length && (
          <div className="empty-state">
            <h2>{ar ? 'لسه مفيش كروت' : 'No cards yet'}</h2>
            <p>
              {ar
                ? 'امسح كود تسجيل أي نشاط مشترك عشان تبدأ.'
                : 'Scan a participating business enrollment QR to get started.'}
            </p>
            <button className="secondary" onClick={() => navigate('/customer/account')}>
              {ar ? 'رجوع لحسابي' : 'Back to my account'}
            </button>
          </div>
        )}
        {card ? (
          <div className="card-detail" style={{ '--brand': card.primary_color } as CSSProperties}>
            <div className="membership-layout">
              <aside className="membership-aside">
                <CardSwitcher
                  cards={cards}
                  cardId={card.id}
                  lang={lang}
                  onSelect={selectCard}
                  disabled={!!moment}
                  waiting={waiting}
                  celebrating={!!moment}
                  reveal={new URLSearchParams(location.search).get('new') === '1'}
                />
                {card.card_number && (
                  <p className="muted customer-card-number">
                    {ar ? 'رقم الكارت' : 'Card number'}{' '}
                    <strong>
                      <bdi dir="ltr">{card.card_number}</bdi>
                    </strong>
                    {new URLSearchParams(location.search).get('new') === '1' && (
                      <span>
                        {ar
                          ? 'احتفظ بيه عشان تفتح الكارت على جهاز جديد.'
                          : 'Keep it to open this card on a new device.'}
                      </span>
                    )}
                  </p>
                )}
                {visitNotice && (
                  <div
                    className={
                      'notice collection-notice' + (visitNotice.tone === 'error' ? ' error' : '')
                    }
                    role="status"
                  >
                    <p>{visitNotice.text}</p>
                    {visitNotice.retry && (
                      <button className="secondary small" onClick={visitNotice.retry}>
                        {ar ? 'جرّب تاني' : 'Try again'}
                      </button>
                    )}
                  </div>
                )}
              </aside>
              <CardDetailsArea>
                {card.menu_code && (
                  <OrderStamps
                    key={'order-' + card.id}
                    code={card.menu_code}
                    membershipId={card.id}
                    lang={lang}
                    onStamped={() => void load()}
                  />
                )}
                <PasskeySetup lang={lang} offer />
                <WalletPanel membershipId={card.id} wallets={walletAvailability} lang={lang} />
                {!card.earning_active && (
                  <p className="notice">
                    {ar
                      ? 'جمع الأختام متوقف حاليًا. تقدر تستبدل مكافآتك لحد تاريخ صلاحيتها.'
                      : 'Stamp collection is paused. You can still redeem unexpired rewards.'}
                  </p>
                )}
                <CustomerRequests
                  key={'stamp-' + card.id}
                  card={card}
                  lang={lang}
                  stampDock={stampDock}
                  rewardAction={rewardAction}
                  onPending={setWaiting}
                  onAwarded={load}
                  onNotice={setVisitNotice}
                />
                {card.menu_code && (
                  <a
                    className="secondary customer-menu-link"
                    href={'/menu/' + card.menu_code + '?lang=' + lang}
                  >
                    <ActionLabel icon="receipt">
                      {ar ? 'منيو ' : 'Menu of '}
                      <bdi>{card.merchant_name}</bdi>
                    </ActionLabel>
                  </a>
                )}
                <details className="customer-history">
                  <summary>{ar ? 'سجل النشاط' : 'Activity history'}</summary>
                  <RedeemRewards
                    key={'rewards-' + card.id}
                    card={card}
                    rewards={rewards}
                    loading={rewards === undefined && !detailsError}
                    onChanged={load}
                    onAction={setRewardAction}
                    lang={lang}
                  />
                  {activity === undefined && !detailsError ? (
                    <Skeleton label={ar ? 'بنحمّل السجل…' : 'Loading activity…'} />
                  ) : activity?.length ? (
                    activity.map((a) => (
                      <div className="activity-row" key={a.id}>
                        <div>
                          <strong>
                            {a.type === 'award' && a.source === 'welcome'
                              ? ar
                                ? 'ختم ترحيب 🎁'
                                : 'Welcome stamp 🎁'
                              : a.type === 'award'
                                ? ar
                                  ? a.quantity === 1
                                    ? 'ختم جديد'
                                    : 'أختام جديدة'
                                  : a.quantity === 1
                                    ? 'New stamp'
                                    : 'New stamps'
                                : a.type === 'redeem'
                                  ? ar
                                    ? 'استبدال مكافأة'
                                    : 'Reward redeemed'
                                  : ar
                                    ? 'تصحيح'
                                    : 'Correction'}
                          </strong>
                          <small>
                            {new Date(a.at).toLocaleString(intlLocale(lang), {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
                          </small>
                        </div>
                        <strong>
                          {a.type === 'redeem' ? '★' : (a.quantity > 0 ? '+' : '') + a.quantity}
                        </strong>
                      </div>
                    ))
                  ) : (
                    <p className="muted">{ar ? 'لسه مفيش عمليات.' : 'No activity yet.'}</p>
                  )}
                </details>
              </CardDetailsArea>
            </div>
          </div>
        ) : (
          routeId &&
          loaded &&
          !loadError && (
            <div className="empty-state">
              {ar ? 'الكارت مش متاح للحساب ده.' : 'This card is not available to your account.'}
            </div>
          )
        )}
      </div>
    </>
  );
}
