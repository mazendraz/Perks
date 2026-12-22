import type { PublicPlanKey } from '../../../../packages/contracts/src/plan-catalog.js';
import {
  menuAddOn,
  menuOnlyMonthly,
  menuOrdersLive,
  menuSetupFee,
  menuExtraBranchPrice,
  type MenuKind,
} from '../../../../packages/contracts/src/menu-pricing.js';

/*
 * The digital menu on the landing page: the framed demo's template chips, and what the plans
 * section sells (loyalty card, menu, or both) with the menu's prices.
 */

export type Product = 'card' | 'menu' | 'both';
export const menuOffer: { product: Product; kind: MenuKind } = { product: 'both', kind: 'show' };

/** The menu's monthly add-on for a loyalty plan in the current choice; 0 for the card alone. */
export const planMenuAddOn = (plan: PublicPlanKey) =>
  menuOffer.product === 'both' ? menuAddOn[plan][menuOffer.kind] : 0;

const kindName = (kind: MenuKind) => (kind === 'show' ? 'منيو عرض' : 'منيو بالطلبات');

/** The line a loyalty plan card shows for the menu, or null when the card is sold alone. */
export function planMenuLine(plan: PublicPlanKey): string | null {
  if (menuOffer.product !== 'both') return null;
  const add = menuAddOn[plan][menuOffer.kind];
  return (
    '+ ' +
    kindName(menuOffer.kind) +
    (add ? ' بـ ' + add + ' في الشهر' : ' جوه الباقة') +
    (menuOffer.kind === 'order' && !menuOrdersLive ? ' (قريب)' : '')
  );
}

/** Words for a WhatsApp message about the current choice, e.g. " + منيو عرض". */
export const menuChatWords = () =>
  menuOffer.product === 'card' ? '' : ' + ' + kindName(menuOffer.kind);

/** Comparison-table rows for the menu on each loyalty plan. */
export const menuCompareRows: [string, (plan: PublicPlanKey) => string][] = [
  ['منيو عرض', (plan) => (menuAddOn[plan].show ? '+' + menuAddOn[plan].show + ' / شهر' : '✓')],
  [
    'منيو بالطلبات' + (menuOrdersLive ? '' : ' (قريب)'),
    (plan) => (menuAddOn[plan].order ? '+' + menuAddOn[plan].order + ' / شهر' : '✓'),
  ],
];

/** The fine print's menu sentence. */
export const menuFinePrint = () =>
  menuOffer.product === 'card'
    ? ' والمنيو الإلكتروني متاح لوحده أو مع أي باقة.'
    : ' تجهيز المنيو مرة واحدة: ' +
      menuSetupFee.show.toLocaleString('en-US') +
      ' جنيه للعرض و' +
      menuSetupFee.order.toLocaleString('en-US') +
      ' للطلبات، فوق رسوم تجهيز الكارت، وببلاش مع السنوي. ' +
      (menuOffer.product === 'menu'
        ? 'كل فرع زيادة في المنيو بـ ' + menuExtraBranchPrice + ' جنيه في الشهر. '
        : '') +
      'ومن غير عمولة على أي طلب.';

interface MenuPlanView {
  branches: number;
  /** "فرعين", "3 فروع"… */
  branchesText: string;
  annual: boolean;
  unit: string;
  money: (n: number) => string;
  annualOf: (monthly: number) => number;
  chat: (text: string) => string;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The two menu-only cards (show, order), priced for the chosen branches and billing. */
export function renderMenuPlans(box: HTMLElement, view: MenuPlanView) {
  box.replaceChildren();
  for (const kind of ['show', 'order'] as MenuKind[]) {
    const soon = kind === 'order' && !menuOrdersLive;
    const picked = menuOffer.kind === kind;
    const monthly = menuOnlyMonthly(kind, view.branches);
    const card = el('article', 'plan' + (picked ? ' rec' : ''));
    if (picked) card.append(el('span', 'plan-badge', 'اختيارك'));
    else if (soon) card.append(el('span', 'plan-badge soon-badge', 'قريب'));
    const head = el('div', 'plan-head');
    head.append(el('strong', undefined, kindName(kind)), el('span', 'plan-tag', 'من غير كارت'));
    const price = el('div', 'plan-price');
    price.append(
      el('span', 'latin plan-amount', view.money(view.annual ? view.annualOf(monthly) : monthly)),
      document.createTextNode(' '),
      el('span', 'plan-per', view.unit + (view.annual ? ' / سنة' : ' / شهر')),
    );
    const sub = el(
      'p',
      'plan-sub',
      view.branches > 1
        ? menuOnlyMonthly(kind, 1) +
            ' للفرع الأول و' +
            menuExtraBranchPrice +
            ' لكل فرع زيادة' +
            (view.annual ? '، في الشهر' : '')
        : '',
    );
    const lines = el('ul', 'plan-lines');
    for (const line of kind === 'show'
      ? [
          'أصناف من غير حد، بالصور والأسعار',
          '10 قوالب، على ألوان محلك',
          'تغيّر الأسعار والأصناف بنفسك',
          'من غير عمولة',
        ]
      : [
          'كل اللي في منيو العرض',
          'الزبون يطلب من موبايله والطلب يوصلك على طول',
          'الطلب بيرن عند الكاشير برقمه، والزبون يتابعه لحد ما يجهز',
          'من غير عمولة على الطلبات',
        ])
      lines.append(el('li', undefined, line));
    const foot = el('div', 'plan-foot');
    // One branch, monthly: the owner signs up and builds the menu himself, with no setup fee.
    // More branches, annual billing or a menu we build for him is a chat.
    const selfServe = !soon && !view.annual && view.branches === 1;
    const detail = el(
      'p',
      'plan-detail',
      (selfServe ? 'ولو عايزنا نجهّزهولك: ' : 'تجهيز المنيو ') +
        view.money(menuSetupFee[kind]) +
        ' ' +
        view.unit +
        ' مرة واحدة' +
        (view.annual ? '، وببلاش في السنوي' : '، ببلاش في السنوي'),
    );
    detail.hidden = !picked;
    const cta = el(
      'a',
      'btn wide ' + (picked ? 'lime' : 'navy'),
      soon ? 'عرّفني أول ما ينزل' : selfServe ? 'جرّب 14 يوم مجانًا' : 'عايز المنيو',
    );
    if (selfServe) {
      cta.href =
        '/onboarding/signup?lang=ar&plan=' +
        (kind === 'order' ? 'menu_orders' : 'menu') +
        '&product=menu&menu=' +
        kind;
    } else {
      cta.href = view.chat(
        soon
          ? 'أهلًا Perks، عايز أعرف أول ما المنيو بالطلبات ينزل.'
          : 'أهلًا Perks، عايز ' +
              kindName(kind) +
              ' لوحده. عندي ' +
              view.branchesText +
              '، والدفع ' +
              (view.annual ? 'سنوي' : 'شهري') +
              '.',
      );
      cta.target = '_blank';
      cta.rel = 'noopener noreferrer';
    }
    foot.append(detail, cta);
    card.append(head, price, sub, lines, foot);
    box.append(card);
  }
}

/**
 * The framed menu arrives as srcdoc, fetched once the phone nears the screen. A srcdoc frame has no
 * response of its own, so the site-wide X-Frame-Options DENY and frame-ancestors 'none' (from the
 * proxy or the API) never apply to it; it keeps this page's origin and its CSP.
 */
function loadMenuFrame(frame: HTMLIFrameElement) {
  const src = frame.dataset.src;
  if (!src) return;
  const load = async () => {
    try {
      const response = await fetch(src, { credentials: 'same-origin' });
      if (!response.ok) return;
      // Its URL is about:srcdoc: the base lets the legacy loader (SystemJS) resolve /assets/.
      const base = '<base href="' + new URL(src, location.href).href + '">';
      frame.srcdoc = (await response.text()).replace(/<head>/i, '<head>' + base);
    } catch {
      // Offline: the phone stays empty.
    }
  };
  if (!('IntersectionObserver' in window)) return void load();
  const watch = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      watch.disconnect();
      void load();
    },
    { rootMargin: '600px 0px' },
  );
  watch.observe(frame);
}

/** Template chips beside the phone: the framed menu switches template in place. */
export function wireMenuDemo() {
  const frame = document.querySelector<HTMLIFrameElement>('[data-menu-frame]');
  if (frame) loadMenuFrame(frame);
  const chips = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-menu-template]'));
  if (!frame || !chips.length) return;
  for (const node of document.querySelectorAll<HTMLElement>(
    '[data-menu-templates], [data-menu-templates-label]',
  ))
    node.hidden = false;
  for (const chip of chips)
    chip.addEventListener('click', () => {
      for (const other of chips) other.setAttribute('aria-pressed', String(other === chip));
      frame.contentWindow?.postMessage({ menuStyle: chip.dataset.menuTemplate }, location.origin);
    });
}
