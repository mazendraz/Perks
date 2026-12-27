import {
  ImageProblem,
  imageProblemText,
  prepareLogo,
  prepareReceipt,
} from '../controls/image-prepare.js';
import { useStepDraft } from './step-draft.js';
import { PlaceField } from './BranchPlace.js';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { CardData, Language } from '../../../../packages/contracts/src/index.js';
import { LoyaltyCard } from '../../../../packages/ui/src/LoyaltyCard.js';
import { Icon } from '../../../../packages/ui/src/Icon.js';
import { api, ApiError, errorText } from '../api.js';
import { FileUpload } from '../controls/FileUpload.js';
import {
  ColorField,
  LogoStyleControl,
  PalettePaste,
  StampControls,
  TemplatePicker,
} from './BrandControls.js';
import { suggestedStamps } from '../../../../packages/contracts/src/branding.js';
import { SubscriptionReceipt } from './SubscriptionReceipt.js';
import { publicPlanCatalog } from '../../../../packages/contracts/src/plan-catalog.js';
import type {
  MerchantOnboardingSetup,
  OnboardingMenuAddon,
  OnboardingServices,
  ShopType,
} from '../../../../packages/contracts/src/merchant-onboarding.js';
import { shopTypes } from '../../../../packages/contracts/src/merchant-onboarding.js';
import type { MerchantMenu } from '../../../../packages/contracts/src/merchant-menu.js';
import { menuOrdersLive } from '../../../../packages/contracts/src/menu-pricing.js';
import { SIGNUP_MENU_KEY, SIGNUP_PLAN_KEY, SIGNUP_PRODUCT_KEY } from './MerchantSignup.js';
import { OnboardingMenuStep } from './OnboardingMenuStep.js';
import { shopSuggestions } from './onboarding-suggestions.js';
import { GuideSays } from '../guide/GuideSays.js';
import { ONBOARDING } from '../guide/guides.js';
import { arCount } from '../locale.js';
import { Skeleton } from '../controls/Skeleton.js';

type Draft = {
  logo_id?: string | null;
  publication?: Publication | null;
  rejection_reason?: string | null;
  id: string;
  details: {
    name?: string;
    setup?: MerchantOnboardingSetup;
    services?: OnboardingServices;
    shopType?: ShopType;
    menu?: MerchantMenu;
  };
  revision: number;
};
/** code is the card's join code (none for a menu-only shop); menuCode comes with the first publish. */
type Publication = {
  merchantId: string;
  placementId?: string | null;
  code?: string | null;
  services?: OnboardingServices;
  menuCode?: string | null;
};
type Plan = { plan_key: string; name_ar: string; name_en: string; amount_minor: number };
type MenuAddon = { plan_key: string; addon_key: OnboardingMenuAddon; amount_minor: number };
export type Order = {
  id: string;
  plan_key?: string;
  menu_addon?: OnboardingMenuAddon | null;
  amount_minor: number;
  recipient_account: string;
  submitted_reference?: string;
  confirmed_at?: string;
  rejection_reason?: string;
};
type StepId = 'name' | 'card' | 'menu' | 'payment' | 'publish';
const MENU_PLANS = ['menu', 'menu_orders'];
const isMenuPlan = (key?: string) => MENU_PLANS.includes(key ?? '');
/** The menu the owner picked so far: in the order, or on the landing page before it. */
const pickedOrdering = (services: OnboardingServices, order: Order | null) => {
  if (order) return order.plan_key === 'menu_orders' || order.menu_addon === 'menu_orders';
  try {
    return services === 'menu'
      ? localStorage.getItem(SIGNUP_PLAN_KEY) === 'menu_orders'
      : localStorage.getItem(SIGNUP_MENU_KEY) === 'order';
  } catch {
    return false;
  }
};
/** Whether a chosen plan still matches what the shop takes (it can change on the first step). */
const orderFits = (services: OnboardingServices, order: Order | null) =>
  !!order &&
  (services === 'menu'
    ? isMenuPlan(order.plan_key)
    : !isMenuPlan(order.plan_key) && (services === 'both' || !order.menu_addon));
/** What the landing page sold, kept by the sign-up page. */
function rememberedServices(): OnboardingServices {
  try {
    const saved = localStorage.getItem(SIGNUP_PRODUCT_KEY);
    if (saved === 'loyalty' || saved === 'menu' || saved === 'both') return saved;
  } catch {
    /* Storage blocked: the card, as before. */
  }
  return 'loyalty';
}
const endpoint = '/merchant-onboarding/draft';
export const money = (ar: boolean, minor: number) =>
  new Intl.NumberFormat(ar ? 'ar-EG-u-nu-latn' : 'en-EG', {
    style: 'currency',
    currency: 'EGP',
    maximumFractionDigits: 0,
  }).format(minor / 100);
const planName = (ar: boolean, plans: Plan[] | null, key?: string) => {
  const plan = plans?.find((p) => p.plan_key === key);
  return plan ? (ar ? plan.name_ar : plan.name_en) : (key ?? '');
};
/** One line of what a plan includes, from the same catalog as the landing page. */
function planLimits(ar: boolean, key: string) {
  if (key === 'menu')
    return ar
      ? 'منيو إلكتروني بـQR · فرع واحد · تعدّل الأصناف والأسعار في أي وقت'
      : 'Digital menu by QR · one branch · change items and prices any time';
  if (key === 'menu_orders')
    return ar
      ? 'المنيو + الزبون يبعت طلبه من موبايله ويوصل الكاشير على طول · فرع واحد'
      : 'The menu, plus customers send their order from their phone straight to the till · one branch';
  const plan = publicPlanCatalog.find((p) => p.key === key);
  if (!plan) return '';
  const branches = ar
    ? plan.includedBranches === 1
      ? 'فرع واحد'
      : plan.includedBranches === 2
        ? 'فرعين'
        : arCount(plan.includedBranches, 'branch')
    : `${plan.includedBranches} branch${plan.includedBranches === 1 ? '' : 'es'}`;
  const staff =
    plan.includedStaff === null
      ? ar
        ? 'موظفين من غير حد'
        : 'unlimited staff'
      : ar
        ? `${plan.includedStaff} موظفين`
        : `${plan.includedStaff} staff`;
  const programs = ar
    ? plan.activePrograms === 1
      ? 'برنامج أختام واحد'
      : `${plan.activePrograms} برامج أختام`
    : `${plan.activePrograms} stamp program${plan.activePrograms === 1 ? '' : 's'}`;
  return [branches, staff, programs].join(' · ');
}

export function MerchantOnboarding({
  userId,
  lang,
  addShop,
  hasShop,
}: {
  userId: string;
  lang: Language;
  addShop: boolean;
  hasShop: boolean;
}) {
  const ar = lang === 'ar';
  const [draft, setDraft] = useState<Draft | null>(null);
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [menuAddons, setMenuAddons] = useState<MenuAddon[]>([]);
  // Days of free trial this owner gets (0: pays before going live).
  const [trialDays, setTrialDays] = useState(0);
  const [order, setOrder] = useState<Order | null>(null);
  const [loaded, setLoaded] = useState(false);
  // Set when the shop goes live in this visit: the receipt printer plays once over the result.
  const [justLive, setJustLive] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  // A finished step the owner chose to reopen; otherwise the first unfinished step is open.
  const [reopened, setReopened] = useState<StepId | null>(null);

  useEffect(() => {
    let active = true;
    const merchantId = addShop ? new URLSearchParams(location.search).get('merchantId') : null;
    const draftPath = merchantId
      ? endpoint + '?merchantId=' + encodeURIComponent(merchantId)
      : endpoint;
    void Promise.all([
      api<{ draft: Draft | null }>(draftPath),
      api<{ plans: Plan[]; menuAddons?: MenuAddon[]; trialDays?: number }>(
        '/merchant-onboarding/plans',
      ),
      api<{ order: Order | null }>('/merchant-onboarding/order'),
    ])
      .then(([saved, catalog, payment]) => {
        if (!active) return;
        setDraft(addShop && !merchantId && saved.draft?.publication ? null : saved.draft);
        setPlans(catalog.plans);
        setMenuAddons(catalog.menuAddons ?? []);
        setTrialDays(catalog.trialDays ?? 0);
        setOrder(payment.order);
        setLoaded(true);
      })
      .catch((failure: unknown) => {
        if (active) setError(failure);
      });
    return () => {
      active = false;
    };
  }, [addShop, attempt]);
  const reload = () => {
    setError(null);
    setAttempt((value) => value + 1);
  };

  if (draft?.publication) {
    const onTrial = trialDays > 0 && !order?.submitted_reference;
    return (
      <>
        <Published draft={draft} lang={lang} />
        {justLive && order && (
          <SubscriptionReceipt
            lang={lang}
            plan={planName(ar, plans, order.plan_key)}
            shop={draft.details.name}
            seed={order.id}
            rows={
              onTrial
                ? [
                    {
                      label: ar ? 'تجربة مجانية' : 'Free trial',
                      value: ar ? arCount(trialDays, 'day') : `${trialDays} days`,
                    },
                    {
                      label: ar ? 'بعد التجربة' : 'After trial',
                      value: money(ar, order.amount_minor),
                    },
                  ]
                : [
                    { label: ar ? 'الدفع' : 'Paid with', value: 'InstaPay' },
                    ...(order.submitted_reference
                      ? [
                          {
                            label: ar ? 'رقم العملية' : 'Transaction',
                            value: order.submitted_reference,
                          },
                        ]
                      : []),
                  ]
            }
            total={money(ar, onTrial ? 0 : order.amount_minor)}
            totalLabel={onTrial ? (ar ? 'المطلوب دلوقتي' : 'DUE TODAY') : undefined}
            onClose={() => setJustLive(false)}
          />
        )}
      </>
    );
  }
  if (!loaded)
    return (
      <main id="main" className="join-page onboarding-page">
        <section className="panel">
          <h1>{ar ? 'جهّز محلك' : 'Set up your shop'}</h1>
          {error != null ? (
            <>
              <p role="alert" className="notice error">
                {errorText(error, lang)}
              </p>
              <button type="button" className="secondary" onClick={reload}>
                {ar ? 'جرّب تاني' : 'Try again'}
              </button>
            </>
          ) : (
            <Skeleton label={ar ? 'بنحمّل بيانات محلك…' : 'Loading your shop…'} lines={5} />
          )}
        </section>
      </main>
    );

  const receiptSent = !!order?.submitted_reference && !order.rejection_reason;
  // A first shop goes live on a free trial: picking the plan is enough. A draft whose transfer
  // was already sent keeps the paid path.
  const trial = trialDays > 0 && !order?.submitted_reference;
  // Drafts from before the choice was asked are card shops.
  const services: OnboardingServices = draft?.details.services ?? 'loyalty';
  const hasCard = services !== 'menu';
  const hasMenu = services !== 'loyalty';
  const fits = orderFits(services, order);
  const done: Record<StepId, boolean> = {
    name: !!draft?.details.name && !!draft.details.services,
    card: !!draft?.details.setup && (!hasCard || !!draft.details.setup.rewardTitle),
    menu: !!draft?.details.menu,
    payment: fits && (trial ? !!order && !order.rejection_reason : receiptSent),
    publish: false,
  };
  const order_: StepId[] = hasMenu
    ? ['name', 'card', 'menu', 'payment', 'publish']
    : ['name', 'card', 'payment', 'publish'];
  const current = order_.find((id) => !done[id])!;
  const open = reopened && done[reopened] ? reopened : current;
  const advance = () => {
    setReopened(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const setup = draft?.details.setup;
  const menuItems = draft?.details.menu?.categories.reduce((n, c) => n + c.items.length, 0) ?? 0;
  const serviceName = {
    loyalty: ar ? 'كارت ولاء' : 'Loyalty card',
    menu: ar ? 'منيو إلكتروني' : 'Digital menu',
    both: ar ? 'كارت ولاء ومنيو' : 'Card and menu',
  }[services];
  const allSteps: { id: StepId; label: string; summary?: string }[] = [
    {
      id: 'name',
      label: ar ? 'المحل' : 'Your shop',
      summary: draft?.details.name ? `${draft.details.name} · ${serviceName}` : undefined,
    },
    {
      id: 'card',
      label: hasCard
        ? ar
          ? 'الفرع وكارت الولاء'
          : 'Branch and loyalty card'
        : ar
          ? 'الفرع وشكل المحل'
          : 'Branch and look',
      summary: setup
        ? hasCard && setup.rewardTitle
          ? `${setup.branchName} · ${setup.rewardTitle} ${ar ? 'بعد' : 'after'} ${setup.threshold} ${ar ? 'أختام' : 'stamps'}`
          : setup.branchName
        : undefined,
    },
    {
      id: 'menu',
      label: ar ? 'المنيو' : 'Menu',
      summary: done.menu
        ? menuItems
          ? ar
            ? arCount(menuItems, 'item')
            : `${menuItems} item${menuItems === 1 ? '' : 's'}`
          : ar
            ? 'الأصناف بعدين'
            : 'Items later'
        : undefined,
    },
    {
      id: 'payment',
      label: trial ? (ar ? 'الباقة' : 'Plan') : ar ? 'الباقة والدفع' : 'Plan and payment',
      summary:
        done.payment && order
          ? `${planName(ar, plans, order.plan_key)} · ${money(ar, order.amount_minor)}`
          : undefined,
    },
    { id: 'publish', label: ar ? 'تفعيل المحل' : 'Shop goes live' },
  ];
  const steps = allSteps.filter((step) => order_.includes(step.id));
  // Payment cannot be reopened once a receipt is with the reviewer.
  const editable = (id: StepId) =>
    done[id] && id !== open && (id === 'name' || id === 'card' || id === 'menu');
  const guideLine =
    open === 'payment' && trial
      ? 'trial'
      : open === 'name' && services === 'menu'
        ? 'nameMenu'
        : open === 'card' && !hasCard
          ? 'branch'
          : open;
  const firstUse = hasCard
    ? ar
      ? 'خطوات قليلة وتبدأ تدّي أختام لزباينك.'
      : 'A few steps and you can start stamping.'
    : ar
      ? 'خطوات قليلة والمنيو بتاعك يبقى على موبايل زباينك.'
      : 'A few steps and your menu is on your customers’ phones.';

  return (
    <main id="main" className="join-page onboarding-page">
      <header className="onboarding-head">
        <h1>
          {addShop
            ? ar
              ? 'جهّز محل جديد'
              : 'Set up a new shop'
            : ar
              ? 'جهّز محلك'
              : 'Set up your shop'}
        </h1>
        {addShop && hasShop && (
          <p>{ar ? 'حسابك عليه محل بالفعل.' : 'Your account already has a shop on Perks.'}</p>
        )}
        <p className="muted">
          {firstUse}{' '}
          {trial
            ? ar
              ? `أول ${arCount(trialDays, 'day')} مجانًا، ومش محتاج تدفع حاجة دلوقتي. كل حاجة بتتحفظ أول بأول، وتقدر تكمّل في أي وقت.`
              : `The first ${trialDays} days are free, with nothing to pay now. Everything is saved as you go.`
            : ar
              ? 'محلك بيفتح أول ما نأكد التحويل. كل حاجة بتتحفظ أول بأول، وتقدر تكمّل في أي وقت.'
              : 'Your shop opens once we confirm your transfer. Everything is saved as you go.'}
        </p>
      </header>
      <ol className="onboarding-steps" aria-label={ar ? 'خطوات التجهيز' : 'Setup steps'}>
        {steps.map((step, index) => (
          <li
            key={step.id}
            className={step.id === open ? 'current' : done[step.id] ? 'done' : 'upcoming'}
            aria-current={step.id === open ? 'step' : undefined}
          >
            <span className="onboarding-step-mark" aria-hidden="true">
              {done[step.id] && step.id !== open ? <Icon name="check" size={16} /> : index + 1}
            </span>
            <span className="onboarding-step-text">
              <strong>{step.label}</strong>
              {step.summary && step.id !== open && (
                <bdi className="onboarding-step-summary">{step.summary}</bdi>
              )}
            </span>
            {editable(step.id) && (
              <button type="button" className="text-button" onClick={() => setReopened(step.id)}>
                {ar ? 'عدّل' : 'Edit'}
              </button>
            )}
          </li>
        ))}
      </ol>
      {open !== 'publish' && <GuideSays key={guideLine} line={ONBOARDING[guideLine]} lang={lang} />}
      <section className="panel onboarding-step" aria-labelledby={'onboarding-step-' + open}>
        {open === 'name' && (
          <NameStep
            draft={draft}
            userId={userId}
            lang={lang}
            onSaved={(next) => {
              setDraft(next);
              advance();
            }}
            onConflict={reload}
          />
        )}
        {open === 'card' && draft && (
          <ShopSetup
            key={draft.id + ':' + attempt + ':' + services}
            draft={draft}
            lang={lang}
            hasCard={hasCard}
            onChange={setDraft}
            onSaved={(next) => {
              setDraft(next);
              advance();
            }}
          />
        )}
        {open === 'menu' && draft && (
          <OnboardingMenuStep
            key={draft.id + ':' + attempt}
            draft={draft}
            lang={lang}
            endpoint={endpoint}
            ordering={pickedOrdering(services, fits ? order : null)}
            onSaved={(next: Draft) => {
              setDraft(next);
              advance();
            }}
          />
        )}
        {open === 'payment' && draft && (
          <PaymentStep
            key={services}
            lang={lang}
            services={services}
            plans={plans ?? []}
            menuAddons={menuAddons}
            order={fits ? order : null}
            previous={order}
            trialDays={trial ? trialDays : 0}
            onOrder={(next) => {
              setOrder(next);
              if (trial || next.submitted_reference) advance();
            }}
          />
        )}
        {open === 'publish' && draft && order && (
          <PublishStep
            auto
            lang={lang}
            draft={draft}
            order={order}
            plans={plans}
            trialDays={trial ? trialDays : 0}
            onPublished={(publication) => {
              setJustLive(true);
              if (addShop) {
                const url = new URL(location.href);
                url.searchParams.set('merchantId', publication.merchantId);
                history.replaceState(history.state, '', url);
              }
              setDraft({ ...draft, publication });
            }}
            onRefresh={reload}
          />
        )}
      </section>
    </main>
  );
}

function StepHeading({ id, title, children }: { id: StepId; title: string; children?: ReactNode }) {
  return (
    <div className="onboarding-step-head">
      <h2 id={'onboarding-step-' + id}>{title}</h2>
      {children && <p className="muted">{children}</p>}
    </div>
  );
}

function NameStep({
  draft,
  userId,
  lang,
  onSaved,
  onConflict,
}: {
  draft: Draft | null;
  userId: string;
  lang: Language;
  onSaved: (draft: Draft) => void;
  onConflict: () => void;
}) {
  const ar = lang === 'ar';
  const [typed, setTyped, forget] = useStepDraft(
    // Before there is a draft, what was typed belongs to the account, not to the device.
    'name:' + (draft?.id ?? 'new:' + userId),
    (): { name: string; services: OnboardingServices; shopType: ShopType | null } => ({
      name: draft?.details.name ?? '',
      services: draft?.details.services ?? rememberedServices(),
      shopType: draft?.details.shopType ?? null,
    }),
  );
  const { name, services, shopType } = typed;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const choices: { key: OnboardingServices; title: string; line: string }[] = [
    {
      key: 'loyalty',
      title: ar ? 'كارت ولاء' : 'Loyalty card',
      line: ar
        ? 'الزبون ياخد ختم مع كل زيارة وهدية لما يكمّل.'
        : 'Customers collect a stamp each visit and a reward when they fill it.',
    },
    {
      key: 'menu',
      title: ar ? 'منيو إلكتروني' : 'Digital menu',
      line: ar
        ? 'الزبون يفتح المنيو بالـQR، وتغيّر الأسعار في ثانية.'
        : 'Customers open the menu by QR; you change prices in a second.',
    },
    {
      key: 'both',
      title: ar ? 'الاتنين' : 'Both',
      line: ar
        ? 'المنيو والكارت في نفس الصفحة: الزبون يشوف أختامه وهو بيختار.'
        : 'Menu and card together: customers see their stamps while they choose.',
    },
  ];

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !name.trim() || !shopType) return;
    setBusy(true);
    setError(null);
    try {
      const current = draft ?? (await api<{ draft: Draft }>(endpoint, { method: 'POST' })).draft;
      const result = await api<{ draft: Draft }>(endpoint, {
        method: 'PATCH',
        body: { name, revision: current.revision, services, shopType },
      });
      forget();
      onSaved(result.draft);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} aria-busy={busy}>
      <StepHeading id="name" title={ar ? 'عرّفنا بمحلك' : 'Tell us about your shop'}>
        {ar
          ? 'الاسم ده هيظهر لزباينك على الكارت والمنيو.'
          : 'Your customers see this name on their card and menu.'}
      </StepHeading>
      <label htmlFor="merchant-onboarding-name">{ar ? 'اسم المحل' : 'Shop name'}</label>
      <input
        id="merchant-onboarding-name"
        value={name}
        onChange={(event) => setTyped({ ...typed, name: event.target.value })}
        placeholder={ar ? 'مثلًا: كافيه الياسمين' : 'e.g. Jasmine Café'}
        maxLength={120}
        disabled={busy}
        required
        autoFocus
      />
      <fieldset className="onboarding-choice" disabled={busy}>
        <legend>{ar ? 'محلك بيبيع إيه؟' : 'What does your shop sell?'}</legend>
        <div className="chip-row" role="group">
          {shopTypes.map((type) => (
            <button
              key={type}
              type="button"
              className={'chip' + (shopType === type ? ' active' : '')}
              aria-pressed={shopType === type}
              onClick={() => setTyped({ ...typed, shopType: type })}
            >
              {shopSuggestions[type].label[ar ? 'ar' : 'en']}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="onboarding-choice plan-choices" disabled={busy}>
        <legend>{ar ? 'عايز تبدأ بإيه؟' : 'What do you want to start with?'}</legend>
        {choices.map((choice) => (
          <label key={choice.key} className="plan-choice">
            <input
              type="radio"
              name="onboarding-services"
              value={choice.key}
              checked={services === choice.key}
              onChange={() => setTyped({ ...typed, services: choice.key })}
            />
            <span className="plan-choice-body">
              <strong>{choice.title}</strong>
              <small className="muted">{choice.line}</small>
            </span>
          </label>
        ))}
        <small className="field-hint">
          {ar
            ? 'تقدر تضيف الخدمة التانية بعدين من «باقتي» في لوحة المحل.'
            : 'You can add the other service later from My plan in the dashboard.'}
        </small>
      </fieldset>
      {error != null && (
        <p role="alert" className="notice error">
          {errorText(error, lang)}
        </p>
      )}
      <div className="form-actions">
        <button className="primary" disabled={busy || !name.trim() || !shopType}>
          {busy ? (ar ? 'بنحفظ…' : 'Saving…') : ar ? 'احفظ وكمّل' : 'Save and continue'}
        </button>
        {error instanceof ApiError && error.status === 409 && (
          <button type="button" className="secondary" onClick={onConflict}>
            {ar ? 'حمّل آخر نسخة' : 'Load latest version'}
          </button>
        )}
      </div>
    </form>
  );
}

function ShopSetup({
  draft,
  lang,
  hasCard,
  onChange,
  onSaved,
}: {
  draft: Draft;
  lang: Language;
  /** A menu-only shop sets its branch and colours, with no reward. */
  hasCard: boolean;
  onChange: (draft: Draft) => void;
  onSaved: (draft: Draft) => void;
}) {
  const ar = lang === 'ar';
  const suggestion = shopSuggestions[draft.details.shopType ?? 'other'];
  const [setup, setSetup, forget] = useStepDraft(
    'card:' + draft.id,
    (): MerchantOnboardingSetup => {
      const saved = draft.details.setup ?? {
        branchName: '',
        cardColor: '#173d37',
      };
      // The reward the kind of shop usually gives, ready to change.
      return {
        ...saved,
        rewardTitle: saved.rewardTitle ?? (ar ? suggestion.reward.ar : suggestion.reward.en),
        threshold: saved.threshold ?? suggestion.threshold,
      };
    },
  );
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const logoUrl = draft.logo_id
    ? `/api/v1/merchant-onboarding/draft/${draft.id}/logo?v=${draft.logo_id}`
    : undefined;
  const preview: CardData = {
    id: draft.id,
    merchant_id: draft.id,
    merchant_name: draft.details.name ?? '',
    logo_url: logoUrl,
    logo_style: setup.logoStyle ?? 'framed',
    logo_size: setup.logoSize ?? 43,
    stamp_shape: setup.stampShape,
    stamp_icon: setup.stampIcon,
    stamp_style: setup.stampStyle,
    alias: ar ? 'معاينة' : 'Preview',
    program_name: ar ? 'كارت الولاء' : 'Loyalty card',
    threshold: setup.threshold ?? suggestion.threshold,
    balance: 0,
    primary_color: setup.cardColor,
    accent_color: setup.accentColor ?? '#ddd3a7',
    surface_color: setup.surfaceColor ?? '#f5f1e7',
    template: setup.template ?? 'classic',
    reward_title: setup.rewardTitle ?? '',
    revision: draft.revision,
    cycle_number: 1,
  };

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ draft: Draft }>(endpoint, {
        method: 'PATCH',
        body: {
          name: draft.details.name,
          revision: draft.revision,
          // A menu-only shop has no reward to keep.
          setup: hasCard ? setup : { ...setup, rewardTitle: undefined, threshold: undefined },
        },
      });
      forget();
      onSaved(result.draft);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function uploadLogo(file: File) {
    if (logoBusy || busy) return;
    setLogoBusy(true);
    setError(null);
    try {
      const { base64 } = await prepareLogo(file);
      const result = await api<{ draft: Draft }>(endpoint + '/' + draft.id + '/logo', {
        method: 'POST',
        body: { image: base64, revision: draft.revision },
      });
      onChange(result.draft);
    } catch (failure) {
      setError(failure);
    } finally {
      setLogoBusy(false);
    }
  }

  return (
    <form onSubmit={save} aria-busy={busy}>
      {hasCard ? (
        <>
          <StepHeading id="card" title={ar ? 'الفرع وكارت الولاء' : 'Branch and loyalty card'}>
            {ar
              ? 'دي المعاينة اللي زباينك هيشوفوها. كل تعديل بيظهر عليها على طول.'
              : 'This is the card your customers will see. Every change shows on it right away.'}
          </StepHeading>
          <div className="onboarding-card-preview">
            <LoyaltyCard lang={lang} motion="quiet" card={preview} />
          </div>
        </>
      ) : (
        <StepHeading id="card" title={ar ? 'الفرع وشكل المحل' : 'Branch and look'}>
          {ar
            ? 'اللوجو والألوان دي هي اللي هتظهر في المنيو. هتشوف المنيو بيها في الخطوة الجاية.'
            : 'The menu uses this logo and these colours. You will see it in the next step.'}
        </StepHeading>
      )}
      <fieldset disabled={busy}>
        <label>
          {ar ? 'اسم أول فرع' : 'First branch name'}
          <input
            required
            minLength={2}
            maxLength={120}
            placeholder={ar ? 'مثلًا: فرع المعادي' : 'e.g. Maadi branch'}
            value={setup.branchName}
            onChange={(e) => setSetup({ ...setup, branchName: e.target.value })}
          />
        </label>
        <PlaceField
          value={setup.branchLocation ?? null}
          onChange={(at) => setSetup((value) => ({ ...value, branchLocation: at ?? undefined }))}
          maps="/merchant-onboarding/maps"
          lang={lang}
          busy={busy}
        />
        {hasCard && (
          <div className="form-grid">
            <label>
              {ar ? 'المكافأة' : 'Reward'}
              <input
                required
                minLength={2}
                maxLength={240}
                placeholder={ar ? 'مثلًا: مشروب مجاني' : 'e.g. A free drink'}
                value={setup.rewardTitle}
                onChange={(e) => setSetup({ ...setup, rewardTitle: e.target.value })}
              />
            </label>
            <label>
              {ar ? 'عدد الأختام للمكافأة' : 'Stamps for the reward'}
              <input
                type="number"
                inputMode="numeric"
                min={2}
                max={50}
                required
                value={setup.threshold || ''}
                onChange={(e) => setSetup({ ...setup, threshold: Number(e.target.value) })}
              />
            </label>
          </div>
        )}
        <label htmlFor="onboarding-shop-logo">
          {ar ? 'لوجو المحل (اختياري)' : 'Shop logo (optional)'}
        </label>
        <FileUpload
          id="onboarding-shop-logo"
          accept="image/*,.svg"
          hint={ar ? 'أي صورة: PNG أو JPG أو SVG' : 'Any picture: PNG, JPG or SVG'}
          disabled={logoBusy || busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void uploadLogo(file);
          }}
        />
        <small className="field-hint">
          {logoBusy
            ? ar
              ? 'بنرفع اللوجو…'
              : 'Uploading logo…'
            : ar
              ? 'صورة أقل من 2 ميجا. تقدر تضيفه أو تغيّره بعدين من لوحة المحل.'
              : 'An image under 2 MB. You can add or change it later from the dashboard.'}
        </small>
        <details className="onboarding-design">
          <summary>
            {hasCard
              ? ar
                ? 'خصّص ألوان وشكل الكارت (اختياري)'
                : 'Customize card colors and style (optional)'
              : ar
                ? 'اختار ألوان محلك (اختياري)'
                : 'Choose your shop colours (optional)'}
          </summary>
          {hasCard && (
            <LogoStyleControl
              lang={lang}
              logoUrl={logoUrl}
              businessName={preview.merchant_name}
              surfaceColor={preview.surface_color}
              value={setup.logoStyle ?? 'framed'}
              size={setup.logoSize ?? 43}
              onSizeChange={(logoSize) => setSetup((value) => ({ ...value, logoSize }))}
              onChange={(logoStyle) => setSetup((value) => ({ ...value, logoStyle }))}
            />
          )}
          <div className="form-grid">
            <ColorField
              name="cardColor"
              label={ar ? 'اللون الأساسي' : 'Primary color'}
              value={preview.primary_color}
              onChange={(cardColor) => setSetup((value) => ({ ...value, cardColor }))}
            />
            <ColorField
              name="accentColor"
              label={ar ? 'اللون الثانوي' : 'Accent color'}
              value={preview.accent_color}
              onChange={(accentColor) => setSetup((value) => ({ ...value, accentColor }))}
            />
            <ColorField
              name="surfaceColor"
              label={ar ? 'الخلفية' : 'Background'}
              value={preview.surface_color}
              onChange={(surfaceColor) => setSetup((value) => ({ ...value, surfaceColor }))}
            />
          </div>
          <PalettePaste
            lang={lang}
            onApply={([cardColor, accentColor, surfaceColor]) =>
              setSetup((value) => ({
                ...value,
                cardColor: cardColor ?? value.cardColor,
                accentColor: accentColor ?? value.accentColor,
                surfaceColor: surfaceColor ?? value.surfaceColor,
              }))
            }
          />
          {hasCard && (
            <>
              <TemplatePicker
                lang={lang}
                card={preview}
                onChange={(template) =>
                  setSetup((value) => ({ ...value, template, ...suggestedStamps(template) }))
                }
              />
              <StampControls
                lang={lang}
                card={preview}
                onChange={(stamps) => setSetup((value) => ({ ...value, ...stamps }))}
              />
            </>
          )}
        </details>
      </fieldset>
      {error != null && (
        <p role="alert" className="notice error">
          {errorText(error, lang)}
        </p>
      )}
      <div className="form-actions">
        <button className="primary" disabled={busy || logoBusy}>
          {busy ? (ar ? 'بنحفظ…' : 'Saving…') : ar ? 'احفظ وكمّل' : 'Save and continue'}
        </button>
      </div>
    </form>
  );
}

function PaymentStep({
  lang,
  services,
  plans: allPlans,
  menuAddons,
  order,
  previous,
  trialDays,
  onOrder,
}: {
  lang: Language;
  services: OnboardingServices;
  plans: Plan[];
  menuAddons: MenuAddon[];
  /** The chosen plan, when it still fits what the shop takes. */
  order: Order | null;
  /** The last order, even one for other services: a rejected transfer is still explained. */
  previous: Order | null;
  /** Days of free trial; 0 asks for the transfer here. */
  trialDays: number;
  onOrder: (order: Order) => void;
}) {
  const ar = lang === 'ar';
  // Only the plans that sell what the shop chose on the first step.
  // Ordering is sold once it is announced (menuOrdersLive), as on the landing page.
  const plans = allPlans.filter(
    (plan) =>
      (services === 'menu' ? isMenuPlan(plan.plan_key) : !isMenuPlan(plan.plan_key)) &&
      (menuOrdersLive || plan.plan_key !== 'menu_orders'),
  );
  const [selected, setSelected] = useState(() => {
    if (order?.plan_key) return order.plan_key;
    let picked: string | null = null;
    try {
      picked = localStorage.getItem(SIGNUP_PLAN_KEY);
    } catch {
      /* Storage blocked: fall back to the first plan. */
    }
    return plans.find((plan) => plan.plan_key === picked)?.plan_key ?? plans[0]?.plan_key ?? '';
  });
  // With both, which menu: just the menu, or the menu with ordering.
  const [menuKind, setMenuKind] = useState<'show' | 'order'>(() => {
    if (!menuOrdersLive) return 'show';
    if (order?.menu_addon === 'menu_orders') return 'order';
    if (order) return 'show';
    try {
      return localStorage.getItem(SIGNUP_MENU_KEY) === 'order' ? 'order' : 'show';
    } catch {
      return 'show';
    }
  });
  const [choosing, setChoosing] = useState(!order || !!order.rejection_reason);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  /** The add-on a card plan needs for the chosen menu; none when the plan already includes it. */
  const addonFor = (planKey: string) =>
    services === 'both'
      ? (menuAddons.find(
          (addon) =>
            addon.plan_key === planKey &&
            addon.addon_key === (menuKind === 'order' ? 'menu_orders' : 'menu_display'),
        ) ?? null)
      : null;
  /** What each menu costs with the plan picked below. */
  const menuPrice = (kind: 'show' | 'order') => {
    const price = menuAddons.find(
      (addon) =>
        addon.plan_key === selected &&
        addon.addon_key === (kind === 'order' ? 'menu_orders' : 'menu_display'),
    )?.amount_minor;
    return price
      ? '+ ' + money(ar, price) + (ar ? ' / شهريًا' : ' / month')
      : ar
        ? 'داخل في الباقة'
        : 'included';
  };
  const monthly = (plan: Plan) => plan.amount_minor + (addonFor(plan.plan_key)?.amount_minor ?? 0);

  async function choose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ order: Order }>('/merchant-onboarding/order', {
        method: 'POST',
        body: { planKey: selected, menuAddon: addonFor(selected)?.addon_key },
      });
      onOrder(result.order);
      setChoosing(false);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  if (!plans.length && choosing)
    return (
      <>
        <StepHeading id="payment" title={ar ? 'الباقة والدفع' : 'Plan and payment'} />
        <p className="notice">
          {ar
            ? 'الاشتراك من الموقع مش متاح دلوقتي. كلّمنا على واتساب وهنجهّزلك محلك.'
            : 'Online sign-up is not available right now. Message us on WhatsApp and we will set up your shop.'}
        </p>
      </>
    );

  if (choosing)
    return (
      <form onSubmit={choose} aria-busy={busy}>
        <StepHeading id="payment" title={ar ? 'اختار باقتك' : 'Choose your plan'}>
          {trialDays
            ? ar
              ? `أول ${arCount(trialDays, 'day')} مجانًا، ومش محتاج تدفع حاجة دلوقتي. بعدها بتدفع سعر الباقة كل شهر بـ InstaPay، ومن غير رسوم تجهيز. تقدر تغيّر الباقة بعدين من لوحة المحل.`
              : `The first ${trialDays} days are free, with nothing to pay now. After that you pay the plan price monthly by InstaPay, with no setup fee. You can change plans later from the dashboard.`
            : ar
              ? 'الدفع شهري بـ InstaPay، ومن غير رسوم تجهيز. تقدر تغيّر الباقة بعدين من لوحة المحل.'
              : 'Paid monthly by InstaPay, with no setup fee. You can change plans later from the dashboard.'}
        </StepHeading>
        {previous?.rejection_reason && (
          <p role="alert" className="notice error">
            {ar ? 'مقدرناش نأكد التحويل اللي فات: ' : 'We could not confirm your last transfer: '}
            {previous.rejection_reason}
          </p>
        )}
        {services === 'both' && menuOrdersLive && (
          <fieldset className="onboarding-choice" disabled={busy}>
            <legend>{ar ? 'المنيو هيبقى إزاي؟' : 'Which menu?'}</legend>
            <div className="chip-row" role="group">
              <button
                type="button"
                className={'chip' + (menuKind === 'show' ? ' active' : '')}
                aria-pressed={menuKind === 'show'}
                onClick={() => setMenuKind('show')}
              >
                {ar ? 'منيو للعرض بس' : 'Menu to browse only'}
                {selected && <small> · {menuPrice('show')}</small>}
              </button>
              <button
                type="button"
                className={'chip' + (menuKind === 'order' ? ' active' : '')}
                aria-pressed={menuKind === 'order'}
                onClick={() => setMenuKind('order')}
              >
                {ar ? 'منيو بالطلب' : 'Menu with ordering'}
                {selected && <small> · {menuPrice('order')}</small>}
              </button>
            </div>
            <small className="field-hint">
              {menuKind === 'order'
                ? ar
                  ? 'الزبون يختار أصنافه ويبعت طلبه من موبايله، والطلب يرن عند الكاشير على طول.'
                  : 'Customers pick their items and send the order from their phone; it rings at the till right away.'
                : ar
                  ? 'الزبون يتفرّج على الأصناف والأسعار من موبايله بالـQR.'
                  : 'Customers browse items and prices on their phone by QR.'}
            </small>
          </fieldset>
        )}
        <fieldset className="plan-choices" disabled={busy}>
          <legend className="sr-only">{ar ? 'الباقة' : 'Plan'}</legend>
          {plans.map((plan) => (
            <label key={plan.plan_key} className="plan-choice">
              <input
                type="radio"
                name="onboarding-plan"
                value={plan.plan_key}
                checked={selected === plan.plan_key}
                onChange={() => setSelected(plan.plan_key)}
              />
              <span className="plan-choice-body">
                <span className="plan-choice-head">
                  <strong>{ar ? plan.name_ar : plan.name_en}</strong>
                  <span className="plan-choice-price">
                    {money(ar, monthly(plan))}
                    <small>{ar ? ' / شهريًا' : ' / month'}</small>
                  </span>
                </span>
                {trialDays > 0 && (
                  <small className="plan-choice-trial">
                    {ar
                      ? `أول ${arCount(trialDays, 'day')} مجانًا، وبعدها ${money(ar, monthly(plan))} في الشهر`
                      : `${trialDays} days free, then ${money(ar, monthly(plan))} a month`}
                  </small>
                )}
                <small className="muted">{planLimits(ar, plan.plan_key)}</small>
                {services === 'both' && (
                  <small className="plan-choice-menu">
                    {addonFor(plan.plan_key)
                      ? ar
                        ? `الكارت ${money(ar, plan.amount_minor)} + ${menuKind === 'order' ? 'المنيو بالطلب' : 'المنيو'} ${money(ar, addonFor(plan.plan_key)!.amount_minor)}`
                        : `Card ${money(ar, plan.amount_minor)} + ${menuKind === 'order' ? 'menu with ordering' : 'menu'} ${money(ar, addonFor(plan.plan_key)!.amount_minor)}`
                      : ar
                        ? `${menuKind === 'order' ? 'المنيو بالطلب' : 'المنيو'} داخل في الباقة`
                        : `${menuKind === 'order' ? 'Menu with ordering' : 'The menu'} is included`}
                  </small>
                )}
              </span>
            </label>
          ))}
        </fieldset>
        {error != null && (
          <p className="notice error" role="alert">
            {errorText(error, lang)}
          </p>
        )}
        <div className="form-actions">
          <button className="primary" disabled={!selected || busy}>
            {busy
              ? ar
                ? 'لحظة…'
                : 'One moment…'
              : trialDays
                ? ar
                  ? `ابدأ ${arCount(trialDays, 'day')} مجانًا`
                  : `Start ${trialDays} days free`
                : ar
                  ? 'كمّل للدفع'
                  : 'Continue to payment'}
          </button>
          {order && !order.rejection_reason && (
            <button type="button" className="secondary" onClick={() => setChoosing(false)}>
              {ar ? 'رجوع' : 'Back'}
            </button>
          )}
        </div>
      </form>
    );

  if (!order) return null;
  return (
    <>
      <StepHeading id="payment" title={ar ? 'ادفع الاشتراك بـ InstaPay' : 'Pay by InstaPay'}>
        {ar ? 'باقة ' : 'Plan: '}
        <bdi>{planName(ar, plans, order.plan_key)}</bdi>
        {' · '}
        {money(ar, order.amount_minor)} {ar ? 'شهريًا' : 'a month'}
        {' · '}
        <button type="button" className="link-button" onClick={() => setChoosing(true)}>
          {ar ? 'غيّر الباقة' : 'Change plan'}
        </button>
      </StepHeading>
      <ol className="transfer-steps">
        <li>
          <span>
            {ar ? 'حوّل ' : 'Send '}
            <strong>{money(ar, order.amount_minor)}</strong>
            {ar ? ' بالظبط على رقم InstaPay ده:' : ' exactly to this InstaPay number:'}
          </span>
          <CopyField value={order.recipient_account} lang={lang} />
        </li>
        <li>
          {ar
            ? 'بعد التحويل، خد صورة (سكرين شوت) من رسالة أو إيصال التحويل.'
            : 'After sending, take a screenshot of the transfer confirmation.'}
        </li>
        <li>
          {ar
            ? 'اكتب رقم العملية وارفع الصورة هنا. هنراجع التحويل، وأول ما نأكده محلك يفتح.'
            : 'Enter the transaction number and upload the screenshot here. We check the transfer and your shop opens once it is confirmed.'}
        </li>
      </ol>
      <PaymentReceipt order={order} onSaved={onOrder} lang={lang} />
    </>
  );
}

export function CopyField({ value, lang }: { value: string; lang: Language }) {
  const ar = lang === 'ar';
  const [copied, setCopied] = useState(false);
  return (
    <span className="copy-field">
      <bdi dir="ltr">{value}</bdi>
      <button
        type="button"
        className="secondary small"
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(
            () => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2500);
            },
            () => setCopied(false),
          );
        }}
      >
        <Icon name={copied ? 'check' : 'copy'} size={16} />
        {copied ? (ar ? 'اتنسخ' : 'Copied') : ar ? 'انسخ' : 'Copy'}
      </button>
      <span className="sr-only" role="status">
        {copied ? (ar ? 'العنوان اتنسخ' : 'Address copied') : ''}
      </span>
    </span>
  );
}

function PublishStep({
  auto = false,
  lang,
  draft,
  order,
  plans,
  trialDays,
  onPublished,
  onRefresh,
}: {
  /** Activate on arrival: the receipt was just sent, so the shop goes live without another click. */
  auto?: boolean;
  lang: Language;
  draft: Draft;
  order: Order;
  plans: Plan[] | null;
  /** The shop goes live on a free trial of this many days (0: on the transfer just sent). */
  trialDays: number;
  onPublished: (publication: Publication) => void;
  onRefresh: () => void;
}) {
  const ar = lang === 'ar';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const setup = draft.details.setup;
  const started = useRef(false);
  // A paid shop opens once the transfer is confirmed; the page asks again by itself until then.
  const needsReview =
    !trialDays &&
    !order.confirmed_at &&
    (error == null || (error instanceof ApiError && error.code === 'ONBOARDING_REVIEW_REQUIRED'));
  useEffect(() => {
    if (!needsReview) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) onRefresh();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [needsReview]);
  useEffect(() => {
    if (order.confirmed_at && started.current) void publish();
  }, [order.confirmed_at]);
  useEffect(() => {
    if (!auto || started.current) return;
    started.current = true;
    void publish();
    // Run once on arrival only.
  }, []);

  async function publish() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ publication: Publication }>(
        endpoint + '/' + draft.id + '/publish',
        { method: 'POST', body: { revision: draft.revision } },
      );
      onPublished(result.publication);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <StepHeading
        id="publish"
        title={
          needsReview
            ? ar
              ? 'تحويلك تحت المراجعة'
              : 'Your transfer is being reviewed'
            : busy
              ? ar
                ? 'بنفعّل محلك…'
                : 'Activating your shop…'
              : ar
                ? 'كل حاجة جاهزة'
                : 'Everything is ready'
        }
      />
      {needsReview ? (
        <div className="notice onboarding-review-status" role="status">
          <p>
            {ar
              ? 'الإيصال وصلنا وبنراجعه. أول ما نأكد التحويل محلك هيفتح لوحده، وتقدر تقفل الصفحة وترجع في أي وقت.'
              : 'We have your receipt and are checking it. Your shop opens by itself once we confirm it; you can close this page and come back any time.'}
          </p>
          <button type="button" className="text-button" onClick={onRefresh}>
            {ar ? 'حدّث حالة الدفع' : 'Refresh payment status'}
          </button>
        </div>
      ) : trialDays ? (
        <p className="notice success" role="status">
          <Icon name="check" size={18} />{' '}
          {ar
            ? `تجربتك المجانية بتبدأ دلوقتي: ${arCount(trialDays, 'day')} من غير ما تدفع حاجة.`
            : `Your free trial starts now: ${trialDays} days with nothing to pay.`}
        </p>
      ) : order.confirmed_at ? (
        <p className="notice success" role="status">
          <Icon name="check" size={18} /> {ar ? 'التحويل اتأكد.' : 'Your payment is confirmed.'}
        </p>
      ) : null}
      <dl className="onboarding-summary">
        <dt>{ar ? 'المحل' : 'Shop'}</dt>
        <dd>
          <bdi>{draft.details.name}</bdi>
        </dd>
        {setup && (
          <>
            <dt>{ar ? 'الفرع' : 'Branch'}</dt>
            <dd>
              <bdi>{setup.branchName}</bdi> ·{' '}
              {setup.branchLocation
                ? ar
                  ? 'المكان متحدد على الخريطة'
                  : 'set on the map'
                : ar
                  ? 'المكان تحطه بعدين من صفحة الفروع'
                  : 'set its location later from Branches'}
            </dd>
            {setup.rewardTitle && draft.details.services !== 'menu' && (
              <>
                <dt>{ar ? 'المكافأة' : 'Reward'}</dt>
                <dd>
                  <bdi>{setup.rewardTitle}</bdi> ({ar ? 'بعد' : 'after'} {setup.threshold}{' '}
                  {ar ? 'أختام' : 'stamps'})
                </dd>
              </>
            )}
          </>
        )}
        <dt>{ar ? 'الباقة' : 'Plan'}</dt>
        <dd>
          <bdi>{planName(ar, plans, order.plan_key)}</bdi> · {money(ar, order.amount_minor)}{' '}
          {ar ? 'شهريًا' : 'a month'}
        </dd>
      </dl>
      {trialDays > 0 && !needsReview && (
        <p className="muted">
          {ar
            ? `بعد الـ${arCount(trialDays, 'day')}، الاشتراك ${money(ar, order.amount_minor)} في الشهر بـ InstaPay. تقدر تدفع من «باقتي» في لوحة المحل في أي وقت أثناء التجربة، والشهر المدفوع بيبدأ لما التجربة تخلص. لو التجربة خلصت من غير دفع، الأختام والطلبات الجديدة بتقف لحد ما تدفع، وكل بيانات المحل وكروت زباينك وأختامهم محفوظة.`
            : `After the ${trialDays} days the plan is ${money(ar, order.amount_minor)} a month by InstaPay. Pay from My plan in the dashboard any time during the trial; the paid month starts when the trial ends. If the trial ends unpaid, new stamps and orders stop until you pay. All shop data, customer cards and stamps are kept.`}
        </p>
      )}
      {error != null && !needsReview && (
        <p className="notice error" role="alert">
          {errorText(error, lang)}
        </p>
      )}
      {!needsReview && (
        <div className="form-actions">
          <button className="primary" type="button" disabled={busy} onClick={() => void publish()}>
            {busy
              ? ar
                ? 'بنفعّل المحل…'
                : 'Activating…'
              : ar
                ? 'فعّل محلك'
                : 'Activate your shop'}
          </button>
        </div>
      )}
    </>
  );
}

function Published({ draft, lang }: { draft: Draft; lang: Language }) {
  const ar = lang === 'ar';
  const { merchantId, placementId, code, menuCode } = draft.publication!;
  const services = draft.publication!.services ?? draft.details.services ?? 'loyalty';
  const hasCard = services !== 'menu' && !!code && !!placementId;
  const hasMenu = services !== 'loyalty';
  const menuLink = menuCode ? '/menu/' + menuCode : null;
  const menuQr = menuCode ? `/api/v1/public/menus/${menuCode}/qr` : null;
  const cardQr = hasCard
    ? `/api/v1/merchants/${merchantId}/placements/${placementId}/qr?__portal=merchant`
    : null;
  const joinLink = hasCard ? '/p/' + code : null;
  const both = hasCard && !!menuLink;
  const [pick, setPick] = useState<'qr' | 'open' | null>(null);
  const todo = [
    hasCard &&
      (ar
        ? 'نزّل QR الكارت واطبعه وحطّه جنب الكاشير.'
        : 'Download the card QR, print it and place it by the till.'),
    hasMenu &&
      (menuLink
        ? ar
          ? 'نزّل QR المنيو وحطّه على الترابيزات أو الكاونتر.'
          : 'Download the menu QR and put it on the tables or the counter.'
        : ar
          ? 'من «المنيو» في لوحة المحل ضيف أصنافك وانشر المنيو.'
          : 'In Menu in the dashboard, add your items and publish the menu.'),
    hasCard &&
      (ar
        ? 'جرّب لينك الانضمام بنفسك عشان تشوف اللي زبونك هيشوفه.'
        : 'Try the join link yourself to see what customers see.'),
    hasMenu &&
      menuLink &&
      (ar
        ? 'افتح المنيو من موبايلك وشوفه زي الزبون.'
        : 'Open the menu on your phone and see it as a customer does.'),
    ar
      ? hasCard
        ? 'من لوحة المحل ضيف الكاشير بتاعك عشان يبدأ يدّي أختام.'
        : 'من لوحة المحل ضيف صور الأصناف والأحجام والإضافات.'
      : hasCard
        ? 'In the dashboard, add your cashier so they can start stamping.'
        : 'In the dashboard, add item photos, sizes and extras.',
  ].filter((line): line is string => !!line);
  return (
    <main id="main" className="join-page onboarding-page">
      <section className="panel onboarding-published">
        {draft.logo_id && !draft.rejection_reason && (
          <img
            className="onboarding-published-logo"
            src={`/api/v1/public/merchants/${merchantId}/logos/${draft.logo_id}`}
            alt=""
          />
        )}
        {draft.rejection_reason ? (
          <>
            <h1>
              <bdi>{draft.details.name}</bdi>
            </h1>
            <p role="alert" className="notice error">
              {ar
                ? 'مقدرناش نأكد التحويل، فالمحل اتوقف مؤقتًا لحد ما بيانات التحويل تتصحّح. كروت زباينك وأختامهم محفوظة.'
                : 'We could not confirm the transfer, so the shop is paused until the transfer details are corrected. Customer cards and stamps are kept.'}
              <br />
              <strong>{ar ? 'السبب: ' : 'Reason: '}</strong>
              {draft.rejection_reason}
            </p>
            <PaymentCorrection draft={draft} lang={lang} />
          </>
        ) : (
          <>
            <h1>{ar ? 'محلك اتنشر!' : 'Your shop is live!'}</h1>
            <GuideSays line={ONBOARDING.publish} lang={lang} />
            <p className="muted">
              <bdi>{draft.details.name}</bdi>{' '}
              {ar
                ? 'جاهز يستقبل زباين. فاضل كام حاجة صغيرة:'
                : 'is ready for customers. A few small things left:'}
            </p>
            <ol className="transfer-steps">
              {todo.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
          </>
        )}
        <div className="form-actions">
          {!draft.rejection_reason && (hasCard || menuLink) && (
            <>
              {/* Card and menu: one button per action, which then asks which one. */}
              <button
                type="button"
                className="primary"
                aria-expanded={both ? pick === 'qr' : undefined}
                onClick={() =>
                  both ? setPick(pick === 'qr' ? null : 'qr') : location.assign(cardQr ?? menuQr!)
                }
              >
                <Icon name="download" size={18} />
                {ar ? 'نزّل الـQR' : 'Download QR'}
              </button>
              <button
                type="button"
                className="secondary"
                aria-expanded={both ? pick === 'open' : undefined}
                onClick={() =>
                  both
                    ? setPick(pick === 'open' ? null : 'open')
                    : location.assign(joinLink ?? menuLink!)
                }
              >
                {hasCard && !both
                  ? ar
                    ? 'افتح لينك الانضمام'
                    : 'Open join link'
                  : both
                    ? ar
                      ? 'جرّب زي الزبون'
                      : 'Try it as a customer'
                    : ar
                      ? 'افتح المنيو'
                      : 'Open the menu'}
              </button>
            </>
          )}
        </div>
        {both && pick && (
          <div className="form-actions onboarding-pick" role="group">
            <a className="secondary" href={pick === 'qr' ? cardQr! : joinLink!}>
              {pick === 'qr'
                ? ar
                  ? 'QR الكارت (جنب الكاشير)'
                  : 'Card QR (by the till)'
                : ar
                  ? 'لينك الانضمام للكارت'
                  : 'Card join link'}
            </a>
            <a
              className="secondary"
              href={pick === 'qr' ? menuQr! : menuLink!}
              download={pick === 'qr' ? true : undefined}
            >
              {pick === 'qr'
                ? ar
                  ? 'QR المنيو (على الترابيزات)'
                  : 'Menu QR (on the tables)'
                : ar
                  ? 'المنيو'
                  : 'The menu'}
            </a>
          </div>
        )}
        <div className="form-actions">
          <a className="secondary" href="/merchant">
            {ar ? 'ادخل لوحة المحل' : 'Open shop dashboard'}
          </a>
        </div>
      </section>
    </main>
  );
}

function PaymentCorrection({ draft, lang }: { draft: Draft; lang: Language }) {
  const ar = lang === 'ar';
  const [order, setOrder] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function start() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ order: Order }>(endpoint + '/' + draft.id + '/correction', {
        method: 'POST',
      });
      setOrder(result.order);
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={ar ? 'تصحيح التحويل' : 'Correct transfer'}>
      {error != null && (
        <p className="notice error" role="alert">
          {errorText(error, lang)}
        </p>
      )}
      {!order ? (
        <button className="primary" type="button" disabled={busy} onClick={() => void start()}>
          {busy
            ? ar
              ? 'بنحمّل…'
              : 'Loading…'
            : ar
              ? 'صحّح بيانات التحويل'
              : 'Correct transfer details'}
        </button>
      ) : (
        <>
          <ol className="transfer-steps">
            <li>
              <span>
                {ar ? 'حوّل ' : 'Send '}
                <strong>{money(ar, order.amount_minor)}</strong>
                {ar ? ' على رقم InstaPay ده:' : ' to this InstaPay number:'}
              </span>
              <CopyField value={order.recipient_account} lang={lang} />
            </li>
            <li>
              {ar
                ? 'اكتب رقم العملية الجديدة وارفع صورة الإيصال.'
                : 'Enter the new transaction number and upload the receipt.'}
            </li>
          </ol>
          <PaymentReceipt order={order} onSaved={setOrder} lang={lang} />
        </>
      )}
    </section>
  );
}

export function PaymentReceipt({
  order,
  onSaved,
  lang,
}: {
  order: Order;
  onSaved: (order: Order) => void;
  lang: Language;
}) {
  const ar = lang === 'ar';
  const [reference, setReference] = useState(order.submitted_reference ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPreview(String(reader.result));
    reader.readAsDataURL(file);
    return () => {
      if (reader.readyState === FileReader.LOADING) reader.abort();
    };
  }, [file]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const image = await prepareReceipt(file);
      const result = await api<{ order: Order }>(
        '/merchant-onboarding/order/' + order.id + '/receipt',
        { method: 'POST', body: { reference, image } },
      );
      onSaved({ ...order, ...result.order });
    } catch (failure) {
      setError(
        failure instanceof ImageProblem
          ? imageProblemText(failure.reason, ar)
          : errorText(failure, lang),
      );
    } finally {
      setBusy(false);
    }
  }

  if (order.confirmed_at)
    return <p role="status">{ar ? 'التحويل اتأكد.' : 'Payment confirmed.'}</p>;
  if (order.submitted_reference)
    return (
      <p role="status" className="notice">
        {ar
          ? 'الإيصال وصلنا وبنراجعه. هتلاقي النتيجة هنا أول ما نخلّص.'
          : 'Receipt received and under review. The result will show here.'}
      </p>
    );
  return (
    <form onSubmit={upload} aria-busy={busy} className="receipt-form">
      <label htmlFor="onboarding-transfer-reference">
        {ar ? 'رقم العملية' : 'Transaction number'}
      </label>
      <input
        id="onboarding-transfer-reference"
        dir="ltr"
        required
        minLength={3}
        maxLength={120}
        value={reference}
        disabled={busy}
        aria-describedby="onboarding-transfer-reference-hint"
        onChange={(e) => setReference(e.target.value)}
      />
      <small id="onboarding-transfer-reference-hint" className="field-hint">
        {ar
          ? 'هتلاقيه في رسالة InstaPay أو في تفاصيل العملية في الأبلكيشن.'
          : 'You will find it in the InstaPay message or in the transaction details in the app.'}
      </small>
      <label htmlFor="onboarding-receipt">{ar ? 'صورة الإيصال' : 'Receipt screenshot'}</label>
      <FileUpload
        id="onboarding-receipt"
        accept="image/*"
        required
        disabled={busy}
        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
      />
      {file && preview && (
        <img
          className="onboarding-upload-preview"
          src={preview}
          alt={ar ? 'معاينة الإيصال' : 'Receipt preview'}
        />
      )}
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button className="primary" disabled={busy || !file || reference.trim().length < 3}>
          {busy
            ? ar
              ? 'بنرفع الإيصال…'
              : 'Uploading receipt…'
            : ar
              ? 'ابعت الإيصال'
              : 'Submit receipt'}
        </button>
      </div>
    </form>
  );
}
