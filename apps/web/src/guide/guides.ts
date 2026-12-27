import type { MascotMood } from '../features/Mascot.js';

/**
 * Everything the Perks mascot explains in the staff app, in one place.
 * To change what he says, edit the text here. Each line has a `voice` id: once its recording
 * exists at /mascot/voice/<voice>.mp3, add the id to RECORDED_VOICE in guide/voice.ts and the
 * mascot speaks it (Arabic only). `npm run guide:script` writes every line to the recording script.
 */
export type GuidePortal = 'cashier' | 'merchant';
export type StaffRole = 'owner' | 'manager' | 'cashier';
/** What the shop has, as on the grant: the loyalty card, the digital menu, or both. */
export type ShopServices = 'both' | 'loyalty' | 'menu';
/** Which shops a guide or step is for: has the card, has the menu, only one of them, or both. */
export type ShopFit = 'card' | 'menu' | 'card-only' | 'menu-only' | 'both';
export function fitsShop(fit: ShopFit | undefined, services: ShopServices): boolean {
  if (!fit) return true;
  const card = services !== 'menu',
    menu = services !== 'loyalty';
  return fit === 'card'
    ? card
    : fit === 'menu'
      ? menu
      : fit === 'card-only'
        ? card && !menu
        : fit === 'menu-only'
          ? menu && !card
          : card && menu;
}

export interface GuideLine {
  /** Recording id: /mascot/voice/<voice>.mp3 */
  voice: string;
  mood: MascotMood;
  ar: string;
  en: string;
}
export interface GuideStep extends GuideLine {
  /** data-guide="…" of the element to light up. "tab-content" = the open tab's first block. */
  target?: string;
  /** Merchant dashboard tab to open before this step. */
  tab?: string;
  /** Only for these roles (default: everyone who can open the guide). */
  roles?: StaffRole[];
  /** Leave the step out when its target is not on the screen. */
  optional?: boolean;
  /** Only for these shops (default: every shop). */
  shop?: ShopFit;
}
export interface Guide {
  id: string;
  portal: GuidePortal;
  kind: 'tour' | 'task';
  roles?: StaffRole[];
  /** Only for these shops (default: every shop). */
  shop?: ShopFit;
  /** data-guide="…" of an element that must be on the page for this task to make sense. */
  needs?: string;
  /** Merchant tabs where this task is listed first in "Ask Perks". */
  tabs?: string[];
  icon: string;
  title: { ar: string; en: string };
  steps: GuideStep[];
}

/** The question asked before the first tour: the tour never starts by itself. */
export const WELCOME: Record<GuidePortal, GuideLine> = {
  cashier: {
    voice: 'cashier-welcome',
    mood: 'hello',
    ar: 'أهلاً! أفرّجك على شاشة الكاشير في أقل من دقيقة؟ يلا نبدأ.',
    en: 'Hi! Want a look at the cashier screen in under a minute? Let’s go.',
  },
  merchant: {
    voice: 'merchant-welcome',
    mood: 'hello',
    ar: 'أهلاً بيك في لوحة تحكم محلك! تحب تاخد جولة سريعة؟',
    en: 'Welcome to your shop dashboard! Fancy a quick tour?',
  },
};

/** What the mascot says when "Ask Perks" opens. */
export const HELP_ASK: GuideLine = {
  voice: 'help-ask',
  mood: 'present',
  ar: 'عاوز تعمل إيه؟ اختار، وأنا معاك خطوة بخطوة.',
  en: 'What do you want to do? Pick one and I’ll be with you step by step.',
};

/** Said when a task reaches its end. */
export const TASK_DONE: GuideLine = {
  voice: 'task-done',
  mood: 'thumbs',
  ar: 'تمام كده! ولو احتجتني تاني، هتلاقيني هنا.',
  en: 'All set! If you need me again, you’ll find me right here.',
};

const askPerksStep = (): GuideStep => ({
  voice: 'tour-help',
  mood: 'cheer',
  target: 'ask-perks',
  ar: 'ولو نسيت أي حاجة، دوس عليّا وأشرحلك تاني.',
  en: 'Forgot something? Tap me and I’ll explain it again.',
});

export const GUIDES: Guide[] = [
  // ------------------------------------------------------------------ cashier screen
  {
    id: 'tour:cashier',
    portal: 'cashier',
    kind: 'tour',
    icon: 'spark',
    title: { ar: 'جولة على شاشة الكاشير', en: 'Tour of the cashier screen' },
    steps: [
      {
        voice: 'cashier-tour-requests',
        shop: 'card',
        mood: 'point-up',
        target: 'cashier-requests',
        ar: 'هنا بتوصلك طلبات الأختام. أول ما العميل يمسح الـQR، طلبه هيظهر عندك.',
        en: 'Stamp requests land here. As soon as the customer scans the QR, their request shows up for you.',
      },
      {
        voice: 'cashier-tour-approve',
        shop: 'card',
        mood: 'point-up',
        target: 'cashier-requests',
        ar: 'اتأكد إن العميل اشترى، اختار عدد الأختام، ودوس «اضف الختم».',
        en: 'Check the customer bought something, pick the number of stamps and tap “Grant stamp”.',
      },
      {
        voice: 'cashier-tour-redeem',
        shop: 'card',
        mood: 'present',
        target: 'cashier-redeem',
        ar: 'لما العميل يطلب هديته، هتلاقي الطلب فوق في «طلبات استبدال». طابق الرقم معاه، وأكّد الاستبدال، وسلّمه الهدية.',
        en: 'When a customer asks for their reward, the request appears at the top under “Redeem requests”. Match the number with them, confirm and hand over the reward.',
      },
      {
        voice: 'cashier-tour-restore',
        shop: 'card',
        mood: 'point-up',
        target: 'cashier-restore',
        ar: 'عميل ضيّع كارته أو غيّر موبايله؟ تقدر ترجّعهوله من «رجّع كارت عميل».',
        en: 'Customer lost their card or changed phones? Bring it back from “Restore a customer card”.',
      },
      {
        voice: 'cashier-tour-recent',
        shop: 'card',
        mood: 'point-up',
        target: 'cashier-recent',
        ar: 'هنا آخر العمليات. لو ضفت ختم بالغلط، دوس «تصحيح» عشان المدير يراجع الطلب.',
        en: 'Here is your recent activity. If you added a stamp by mistake, tap “Correct” so a manager reviews it.',
      },
      {
        voice: 'cashier-tour-auto',
        shop: 'card',
        mood: 'point-up',
        target: 'cashier-auto',
        optional: true,
        ar: 'هنا بتظهر الأختام اللي الزبون بياخدها لوحده من ستيكر الـNFC. لو فيه ختم غلط، تقدر تلغيه.',
        en: 'Stamps customers take on their own from the NFC sticker show up here. If one is wrong, you can revoke it.',
      },
      {
        voice: 'cashier-tour-menu',
        shop: 'both',
        mood: 'present',
        target: 'cashier-menu',
        optional: true,
        ar: 'وتحت هتلاقي QR المنيو. أي زبون عايز يشوف الأصناف، خلّيه يصوّره.',
        en: 'Further down is the menu QR. Any customer who wants to see the items can scan it.',
      },
      {
        voice: 'cashier-menu-1',
        shop: 'menu-only',
        mood: 'present',
        target: 'cashier-menu',
        ar: 'ده QR المنيو. أي زبون عايز يشوف الأصناف والأسعار، خلّيه يصوّره بموبايله.',
        en: 'This is the menu QR. Any customer who wants to see the items and prices can scan it with their phone.',
      },
      askPerksStep(),
    ],
  },
  {
    id: 'task:cashier-stamp',
    portal: 'cashier',
    shop: 'card',
    kind: 'task',
    icon: 'stamp',
    title: { ar: 'أدّي ختم لعميل', en: 'Give a customer a stamp' },
    steps: [
      {
        voice: 'cashier-stamp-1',
        mood: 'point-up',
        target: 'cashier-requests',
        ar: 'خلّي العميل يمسح الـQR اللي جنب الكاشير، وهتلاقي طلبه ظهر هنا.',
        en: 'Have the customer scan the QR by the till; their request appears here.',
      },
      {
        voice: 'cashier-stamp-2',
        mood: 'thumbs',
        target: 'cashier-requests',
        ar: 'اختار عدد الأختام ودوس «اضف الختم». كارت العميل هيتحدّث تلقائي.',
        en: 'Pick the number of stamps and tap “Grant stamp”. The customer’s card updates automatically.',
      },
    ],
  },
  {
    id: 'task:cashier-redeem',
    portal: 'cashier',
    shop: 'card',
    kind: 'task',
    icon: 'gift',
    title: { ar: 'العميل عاوز ياخد هديته', en: 'A customer wants their reward' },
    steps: [
      {
        voice: 'cashier-redeem-1',
        mood: 'present',
        target: 'cashier-redeem',
        ar: 'خلّي العميل يطلب هديته من الكارت، والطلب هيظهر عندك في «طلبات استبدال».',
        en: 'Have the customer ask for the reward from their card; the request appears under “Redeem requests”.',
      },
      {
        voice: 'cashier-redeem-2',
        mood: 'thumbs',
        target: 'cashier-redeem',
        ar: 'طابق الرقم اللي على موبايله مع الرقم عندك، ودوس «تأكيد الاستبدال»، وسلّمه الهدية.',
        en: 'Match the number on their phone with yours, tap “Confirm redeem” and hand over the reward.',
      },
    ],
  },
  {
    id: 'task:cashier-restore',
    portal: 'cashier',
    shop: 'card',
    kind: 'task',
    icon: 'refresh',
    title: { ar: 'عميل ضاع منه الكارت', en: 'A customer lost their card' },
    steps: [
      {
        voice: 'cashier-restore-1',
        mood: 'point-up',
        target: 'cashier-restore',
        ar: 'افتح «رجّع كارت عميل» واكتب رقم موبايله كامل.',
        en: 'Open “Restore a customer card” and type their full phone number.',
      },
      {
        voice: 'cashier-restore-2',
        mood: 'thumbs',
        target: 'cashier-restore',
        ar: 'دوس «ابعت الرابط على واتساب». العميل يفتحه ويديك الكود اللي ظهرله، وكارته يرجع بكل أختامه.',
        en: 'Tap “Send the link on WhatsApp”. The customer opens it and gives you the code they see; their card comes back with every stamp.',
      },
    ],
  },
  {
    id: 'task:cashier-mistake',
    portal: 'cashier',
    shop: 'card',
    kind: 'task',
    icon: 'refresh',
    title: { ar: 'ضفت ختم بالغلط', en: 'I added a stamp by mistake' },
    steps: [
      {
        voice: 'cashier-mistake-1',
        mood: 'point-up',
        target: 'cashier-recent',
        ar: 'افتح «آخر العمليات» ودوس «تصحيح» جنب العملية اللي حصلت بالغلط.',
        en: 'Open “Recent activity” and tap “Correct” next to the one done by mistake.',
      },
      {
        voice: 'cashier-mistake-2',
        mood: 'idle',
        target: 'cashier-recent',
        ar: 'اكتب سبب التصحيح، والطلب هيروح للمدير يراجعه.',
        en: 'Write the reason; the request goes to your manager to review.',
      },
    ],
  },
  {
    id: 'task:cashier-abuse',
    portal: 'cashier',
    shop: 'card',
    kind: 'task',
    icon: 'shield',
    title: { ar: 'حد بيطلب أختام من غير ما يشتري', en: 'Someone asks for stamps without buying' },
    steps: [
      {
        voice: 'cashier-abuse-1',
        mood: 'think',
        target: 'cashier-requests',
        ar: 'لو العميل بيطلب أختام من غير ما يشتري، تقدر تدوس «رفض وحظر» عشان تمنعه يطلب أختام تاني.',
        en: 'If a customer asks for stamps without buying, tap “Reject & Block” so they can’t ask again.',
      },
      {
        voice: 'cashier-abuse-3',
        mood: 'idle',
        target: 'cashier-spam',
        ar: 'هتلاقي العملاء المحظورين في «زباين موقوفين»، وتقدر تفك الحظر من هناك.',
        en: 'Blocked customers are under “Blocked customers”, and you can unblock them there.',
      },
    ],
  },
  {
    id: 'task:cashier-lock',
    portal: 'cashier',
    // The line is about stamps under the cashier's name.
    shop: 'card',
    kind: 'task',
    icon: 'lock',
    title: { ar: 'خلّصت ورديتي', en: 'My shift is over' },
    steps: [
      {
        voice: 'cashier-sign-out-1',
        mood: 'point-up',
        target: 'staff-sign-out',
        ar: 'قبل ما تسيب الجهاز، دوس «خروج» فوق، عشان محدش يضيف أختام باسمك.',
        en: 'Before leaving the device, tap “Sign out” at the top, so nobody adds stamps under your name.',
      },
    ],
  },
  {
    id: 'task:cashier-auto',
    portal: 'cashier',
    shop: 'card',
    kind: 'task',
    icon: 'stamp',
    title: { ar: 'ختم اتضاف لوحده', en: 'A stamp was added on its own' },
    steps: [
      {
        voice: 'cashier-auto-1',
        mood: 'think',
        target: 'cashier-auto',
        optional: true,
        ar: 'الختم ده الزبون خده من الستيكر. لو ماشتراش، دوس «إلغاء الختم» قبل ما وقته يخلص.',
        en: 'The customer took this stamp from the sticker. If they didn’t buy, tap “Revoke stamp” before its time runs out.',
      },
      {
        voice: 'cashier-auto-3',
        mood: 'idle',
        target: 'cashier-auto',
        optional: true,
        ar: 'ولو بيكررها، دوس «حظر العميل»، وهتلاقيه بعد كده في «زباين موقوفين».',
        en: 'If they keep doing it, tap “Block customer”; you’ll find them under “Blocked customers” afterwards.',
      },
    ],
  },
  {
    id: 'task:cashier-menu',
    portal: 'cashier',
    shop: 'menu',
    kind: 'task',
    icon: 'receipt',
    title: { ar: 'زبون عايز يشوف المنيو', en: 'A customer wants the menu' },
    steps: [
      {
        voice: 'cashier-menu-1',
        mood: 'present',
        target: 'cashier-menu',
        ar: 'ده QR المنيو. أي زبون عايز يشوف الأصناف والأسعار، خلّيه يصوّره بموبايله.',
        en: 'This is the menu QR. Any customer who wants to see the items and prices can scan it with their phone.',
      },
    ],
  },
  {
    id: 'task:cashier-menu-order',
    portal: 'cashier',
    // A menu that only shows items has no orders.
    needs: 'cashier-menu-orders',
    shop: 'menu',
    kind: 'task',
    icon: 'receipt',
    title: { ar: 'زبون جاي بطلب من المنيو', en: 'A customer brings an order from the menu' },
    steps: [
      {
        voice: 'cashier-menu-order-1',
        mood: 'thumbs',
        ar: 'طلب الزبون بيظهر عندك في «طلبات المنيو» ويرن. اقبله، ولما تاخد الفلوس دوس «استلمت»، وبعدها سلّمه.',
        en: 'The customer’s order shows under “Menu orders” and rings. Accept it, mark it paid when you take the money, then hand it over.',
      },
    ],
  },

  // ------------------------------------------------------------------ shop dashboard
  {
    id: 'tour:merchant',
    portal: 'merchant',
    kind: 'tour',
    icon: 'spark',
    title: { ar: 'جولة على لوحة المحل', en: 'Tour of the dashboard' },
    steps: [
      {
        voice: 'merchant-tour-sections',
        mood: 'point-up',
        tab: 'overview',
        target: 'owner-sections',
        ar: 'دي أقسام لوحة التحكم. من الزراير دي تقدر توصل لكل حاجة في محلك.',
        en: 'These are your dashboard sections. These buttons take you to everything in your shop.',
      },
      {
        voice: 'merchant-tour-checklist',
        mood: 'present',
        target: 'setup-checklist',
        roles: ['owner'],
        optional: true,
        ar: 'لسه بتجهّز محلك؟ كمّل الخطوات دي، وكل خطوة بتوديك لمكانها على طول.',
        en: 'Still setting up? Finish these steps; each one takes you straight to its place.',
      },
      {
        voice: 'merchant-tour-overview',
        shop: 'card',
        mood: 'point-up',
        target: 'section-overview',
        ar: 'من «الرئيسية» تعرف مين زارك، ومين غاب، ومين قرّب ياخد هدية.',
        en: 'In “Overview” you see who visited, who’s been away and who’s close to a reward.',
      },
      {
        voice: 'merchant-tour-overview-menu',
        shop: 'menu-only',
        mood: 'point-up',
        target: 'section-overview',
        ar: 'من «الرئيسية» تشوف المنيو شغّال ولا لأ، وكام واحد فتحه، وأكتر الأصناف اللي بتتشاف.',
        en: 'In “Overview” you see whether the menu is live, how many people opened it and the most viewed items.',
      },
      {
        voice: 'merchant-tour-customers',
        shop: 'card',
        mood: 'point-up',
        target: 'section-customers',
        ar: 'من «العملاء» تقدر تعرف زباينك أكتر وتتواصل معاهم على واتساب.',
        en: 'In “Customers” you get to know your regulars and reach them on WhatsApp.',
      },
      {
        voice: 'merchant-tour-loyalty',
        shop: 'card',
        mood: 'point-up',
        target: 'section-loyalty',
        ar: 'من «كارت الولاء» صمّم كارتك، وحدد هديتك، واطبع الـQR.',
        en: 'In “Loyalty card” you design your card, set your reward and print the QR.',
      },
      {
        voice: 'merchant-tour-menu',
        shop: 'menu',
        mood: 'point-up',
        target: 'section-menu',
        optional: true,
        ar: 'من «المنيو الرقمي» تضيف أصنافك بصورها وأسعارها، وتختار شكله، وتنزّل الـQR بتاعه.',
        en: 'In “Digital menu” you add your items with photos and prices, choose its look and download its QR.',
      },
      {
        voice: 'merchant-tour-business-owner',
        mood: 'point-up',
        target: 'section-business',
        roles: ['owner'],
        ar: 'من «إدارة المحل» تظبط هوية محلك، وتضيف فروع وموظفين، وتتابع باقتك.',
        en: 'In “Business” you set your shop identity, add branches and staff and keep an eye on your plan.',
      },
      {
        voice: 'merchant-tour-business-manager',
        mood: 'point-up',
        target: 'section-business',
        roles: ['manager'],
        ar: 'من «إدارة المحل» تقدر تشوف الفروع وبياناتها.',
        en: 'In “Business” you see the branches and their details.',
      },
      {
        voice: 'merchant-tour-activity',
        shop: 'card',
        mood: 'point-up',
        target: 'section-activity',
        ar: 'من «المتابعة» تعرف كل ختم وكل هدية، ومين عمل العملية وإمتى.',
        en: 'In “Activity” you see every stamp and reward, who did it and when.',
      },
      {
        voice: 'merchant-tour-support',
        shop: 'menu-only',
        mood: 'point-up',
        target: 'section-activity',
        roles: ['owner'],
        optional: true,
        ar: 'ولو احتجت مساعدة، من «المتابعة» تفتح طلب دعم وفريق Perks يرد عليك.',
        en: 'Need help? In “Activity” you open a support ticket and the Perks team replies.',
      },
      askPerksStep(),
    ],
  },
  {
    id: 'task:merchant-first-stamp',
    portal: 'merchant',
    shop: 'card',
    kind: 'task',
    tabs: ['overview', 'materials'],
    icon: 'qr',
    title: { ar: 'أجهّز المحل لأول زبون', en: 'Get ready for the first customer' },
    steps: [
      {
        voice: 'merchant-first-1',
        mood: 'point-up',
        tab: 'materials',
        target: 'tab-content',
        ar: 'اطبع الـQR بتاع فرعك وحطّه جنب الكاشير في مكان واضح للزباين.',
        en: 'Print your branch’s QR and put it by the till where customers can see it.',
      },
      {
        voice: 'merchant-first-2',
        mood: 'present',
        ar: 'الزبون يمسح الـQR، ويسجّل اسمه ورقم موبايله، ويقدر يضيف الكارت على موبايله.',
        en: 'The customer scans the QR, enters their name and phone number, and can add the card to their phone.',
      },
      {
        voice: 'merchant-first-3',
        mood: 'thumbs',
        ar: 'كل مرة الزبون يشتري، يمسح الـQR تاني والكاشير يأكّدله الختم.',
        en: 'Every purchase, the customer scans again and the cashier confirms the stamp.',
      },
    ],
  },
  {
    id: 'task:merchant-program',
    portal: 'merchant',
    shop: 'card',
    kind: 'task',
    roles: ['owner'],
    tabs: ['programs'],
    icon: 'gift',
    title: { ar: 'أغيّر الهدية أو عدد الأختام', en: 'Change the reward or stamp count' },
    steps: [
      {
        voice: 'merchant-program-1',
        mood: 'point-up',
        tab: 'programs',
        target: 'program-list',
        ar: 'دي برامج الولاء بتاعتك. دوس «عدّل البرنامج» عشان تغيّر الهدية أو عدد الأختام المطلوبة.',
        en: 'These are your loyalty programs. Tap “Edit program” to change the reward or the number of stamps.',
      },
    ],
  },
  {
    id: 'task:merchant-design',
    portal: 'merchant',
    shop: 'card',
    kind: 'task',
    roles: ['owner'],
    tabs: ['identity', 'brand'],
    icon: 'shop',
    title: { ar: 'أصمّم شكل الكارت', en: 'Design my card' },
    steps: [
      {
        voice: 'merchant-design-1',
        mood: 'point-up',
        tab: 'identity',
        target: 'tab-content',
        ar: 'ارفع لوجو محلك، واختار ألوانه وخطّه.',
        en: 'Upload your logo and choose its colours and font.',
      },
      {
        voice: 'merchant-design-3',
        mood: 'point-up',
        tab: 'brand',
        target: 'tab-content',
        ar: 'ومن «تصميم الكارت» اختار شكل الكارت والأختام، وشوف المعاينة.',
        en: 'In “Card design” choose the card and stamp style and check the preview.',
      },
      {
        voice: 'merchant-design-2',
        mood: 'thumbs',
        target: 'brand-save',
        ar: 'دوس «حفظ التغييرات» عشان زباينك يشوفوا شكل الكارت الجديد على موبايلاتهم.',
        en: 'Tap “Save changes” so customers see the new card design on their phones.',
      },
    ],
  },
  {
    id: 'task:merchant-cashier',
    portal: 'merchant',
    kind: 'task',
    roles: ['owner'],
    tabs: ['team'],
    icon: 'people',
    title: { ar: 'أضيف كاشير', en: 'Add a cashier' },
    steps: [
      {
        voice: 'merchant-cashier-1',
        mood: 'point-up',
        tab: 'team',
        target: 'team-add',
        ar: 'دوس «إضافة حساب موظف»، واكتب إيميل الكاشير، واختار الفرع بتاعه.',
        en: 'Tap “Add staff account”, enter the cashier’s email and pick their branch.',
      },
      {
        voice: 'merchant-cashier-2',
        mood: 'thumbs',
        ar: 'اكتب له باسورد واديهوله، ويقدر يدخل على شاشة الكاشير بالإيميل والباسورد ويبدأ شغله على طول.',
        en: 'Set a password and give it to them; they sign in to the cashier screen with email and password and start right away.',
      },
    ],
  },
  {
    id: 'task:merchant-branch',
    portal: 'merchant',
    kind: 'task',
    roles: ['owner'],
    tabs: ['branches'],
    icon: 'branch',
    title: { ar: 'أضيف فرع', en: 'Add a branch' },
    steps: [
      {
        voice: 'merchant-branch-1',
        mood: 'point-up',
        tab: 'branches',
        target: 'tab-content',
        ar: 'من هنا تقدر تضيف فرع جديد. كل فرع ليه الـQR وفريق العمل بتوعه.',
        en: 'Add a new branch here. Each branch has its own QR and its own team.',
      },
    ],
  },
  {
    id: 'task:merchant-whatsapp',
    portal: 'merchant',
    shop: 'card',
    kind: 'task',
    tabs: ['overview', 'customers', 'outreach'],
    icon: 'message',
    title: { ar: 'أرجّع الزباين اللي غابوا', en: 'Bring back customers who stopped coming' },
    steps: [
      {
        voice: 'merchant-whatsapp-1',
        mood: 'point-up',
        tab: 'outreach',
        target: 'tab-content',
        ar: 'هنا تعرف مين من زباينك غاب فترة، ومين فاضله شوية أختام وياخد هدية.',
        en: 'See which customers have been away for a while and who is a few stamps from a reward.',
      },
      {
        voice: 'merchant-whatsapp-2',
        mood: 'thumbs',
        ar: 'اختار الزباين اللي عاوز تكلّمهم، والرسالة هتتجهز. راجعها وابعتها على واتساب.',
        en: 'Pick who you want to message and the text is prepared. Check it and send it on WhatsApp.',
      },
    ],
  },
  {
    id: 'task:merchant-wallet-message',
    portal: 'merchant',
    shop: 'card',
    kind: 'task',
    roles: ['owner'],
    tabs: ['messages'],
    icon: 'message',
    title: { ar: 'أبعت رسالة على كارت الزباين', en: 'Send a message to customers’ cards' },
    steps: [
      {
        voice: 'merchant-wallet-1',
        mood: 'point-up',
        tab: 'messages',
        target: 'tab-content',
        ar: 'اكتب رسالتك هنا، سواء عرض أو منتج جديد، عشان تبعت إشعار على كارت الزبون.',
        en: 'Write your message here, an offer or a new item, to send a notification to customers’ cards.',
      },
      {
        voice: 'merchant-wallet-2',
        mood: 'idle',
        ar: 'عدد الرسايل المتاحة بيعتمد على باقتك، وتقدر تتابع العدد من هنا.',
        en: 'How many messages you get depends on your plan; you can track the count here.',
      },
    ],
  },
  {
    id: 'task:merchant-plan',
    portal: 'merchant',
    kind: 'task',
    roles: ['owner'],
    tabs: ['subscription'],
    icon: 'receipt',
    title: { ar: 'أغيّر باقتي', en: 'Change my plan' },
    steps: [
      {
        voice: 'merchant-plan-1',
        mood: 'present',
        tab: 'subscription',
        target: 'tab-content',
        ar: 'هنا تعرف تفاصيل باقتك وإمتى تجددها. ولو محتاج فروع أو رسايل أكتر، تقدر تختار باقة أكبر.',
        en: 'Here are your plan details and renewal date. Need more branches or messages? Choose a bigger plan.',
      },
    ],
  },
  {
    id: 'task:merchant-support',
    portal: 'merchant',
    kind: 'task',
    roles: ['owner'],
    tabs: ['support'],
    icon: 'support',
    title: { ar: 'عندي مشكلة وعاوز أكلّم الدعم', en: 'I have a problem and want support' },
    steps: [
      {
        voice: 'merchant-support-1',
        mood: 'point-up',
        tab: 'support',
        target: 'tab-content',
        ar: 'افتح طلب دعم واحكيلنا المشكلة باختصار، وفريق Perks هيرد عليك.',
        en: 'Open a support ticket, tell us the problem briefly and the Perks team will reply.',
      },
    ],
  },
  {
    id: 'task:merchant-menu',
    portal: 'merchant',
    shop: 'menu',
    kind: 'task',
    roles: ['owner'],
    tabs: ['overview', 'menu'],
    icon: 'receipt',
    title: { ar: 'أجهّز المنيو وأنشره', en: 'Set up and publish the menu' },
    steps: [
      {
        voice: 'merchant-menu-1',
        mood: 'point-up',
        tab: 'menu',
        target: 'tab-content',
        ar: 'ابدأ بالأقسام، وجوه كل قسم ضيف أصنافك بأسعارها وصورها. أي صورة تنفع.',
        en: 'Start with sections, and add your items with prices and photos inside each. Any photo works.',
      },
      {
        voice: 'merchant-menu-2',
        mood: 'present',
        ar: 'من «الشكل» اختار القالب والألوان، والمعاينة بتوريك الزبون هيشوف المنيو إزاي.',
        en: 'Under “Look” pick the template and colours; the preview shows what customers will see.',
      },
      {
        voice: 'merchant-menu-3',
        mood: 'thumbs',
        ar: 'لما تخلص دوس «انشر المنيو»، ونزّل الـQR وحطّه على الترابيزات وجنب الكاشير.',
        en: 'When you’re done tap “Publish the menu”, then download the QR and put it on the tables and by the till.',
      },
    ],
  },
  {
    id: 'task:merchant-menu-item',
    portal: 'merchant',
    shop: 'menu',
    kind: 'task',
    roles: ['owner'],
    tabs: ['menu'],
    icon: 'receipt',
    title: { ar: 'صنف خلص أو سعره اتغير', en: 'An item sold out or changed price' },
    steps: [
      {
        voice: 'merchant-menu-item-2',
        mood: 'point-up',
        tab: 'menu',
        target: 'tab-content',
        ar: 'دوس على الصنف وعدّل السعر، ولو خلص اقفل «متاح». وبعدها دوس «انشر التعديلات»، راجع اللي اتغيّر، وأكّد.',
        en: 'Tap the item and change the price, or switch “Available” off if it sold out. Then tap “Publish changes”, check the list and confirm.',
      },
    ],
  },
  {
    id: 'task:merchant-menu-choices',
    portal: 'merchant',
    shop: 'menu',
    kind: 'task',
    roles: ['owner'],
    tabs: ['menu'],
    icon: 'receipt',
    title: { ar: 'أضيف أحجام أو إضافات لصنف', en: 'Add sizes or extras to an item' },
    steps: [
      {
        voice: 'merchant-menu-choices-1',
        mood: 'point-up',
        tab: 'menu',
        target: 'tab-content',
        ar: 'افتح الصنف وضيف الأحجام بأسعارها، والإضافات زي نوع اللبن أو الصوص وبتزود كام. الزبون بيختار منها في المنيو.',
        en: 'Open the item and add sizes with their prices, and extras like milk or sauce with what they add. Customers choose them on the menu.',
      },
    ],
  },
  {
    id: 'task:merchant-menu-offer',
    portal: 'merchant',
    shop: 'menu',
    kind: 'task',
    roles: ['owner'],
    tabs: ['menu'],
    icon: 'gift',
    title: { ar: 'أعمل عرض في المنيو', en: 'Put an offer on the menu' },
    steps: [
      {
        voice: 'merchant-menu-offer-1',
        mood: 'point-up',
        tab: 'menu',
        target: 'tab-content',
        ar: 'دوس «ضيف عرض بصورة»، واختار الصنف بتاعه، وحدد يبدأ وينتهي إمتى.',
        en: 'Tap “Add an offer with a picture”, pick its item and set when it starts and ends.',
      },
    ],
  },
  {
    id: 'task:merchant-corrections',
    portal: 'merchant',
    shop: 'card',
    kind: 'task',
    roles: ['owner', 'manager'],
    tabs: ['overview', 'operations'],
    icon: 'refresh',
    title: { ar: 'كاشير طلب تصحيح', en: 'A cashier asked for a correction' },
    steps: [
      {
        voice: 'merchant-corrections-1',
        mood: 'think',
        tab: 'overview',
        ar: 'طلبات التصحيح بتظهرلك في «الرئيسية». اقرا السبب، ودوس «مراجعة واعتماد» لو مظبوط، أو «رفض».',
        en: 'Correction requests appear in “Overview”. Read the reason, then tap “Review and approve” if it’s right, or “Reject”.',
      },
    ],
  },
  {
    id: 'task:merchant-reminders',
    portal: 'merchant',
    shop: 'card',
    kind: 'task',
    roles: ['owner'],
    tabs: ['outreach', 'customers'],
    icon: 'message',
    title: { ar: 'أفكّر الزباين اللي غابوا لوحدهم', en: 'Remind away customers automatically' },
    steps: [
      {
        voice: 'merchant-reminders-1',
        mood: 'point-up',
        tab: 'outreach',
        target: 'tab-content',
        ar: 'من «تذكير العملاء الغايبين» حدد بعد كام يوم غياب يوصل للزبون تذكير على كارته، والباقي علينا.',
        en: 'In “Remind away customers” set after how many days away a reminder reaches their card; we do the rest.',
      },
    ],
  },
];

/** One line the first time each dashboard tab is opened. */
export const TAB_HINTS: Record<string, GuideLine> = {
  identity: {
    voice: 'hint-identity',
    mood: 'present',
    ar: 'دي هوية محلك: اللوجو والألوان والخط. اللي تحطه هنا بيطلع على كل حاجة زباينك بيشوفوها.',
    en: 'This is your shop identity: logo, colours and font. What you set here appears on everything customers see.',
  },
  menu: {
    voice: 'hint-menu',
    mood: 'present',
    ar: 'ده المنيو الرقمي. ضيف أصنافك، واختار شكله، وانشره، وبعدين نزّل الـQR.',
    en: 'This is your digital menu. Add your items, choose its look, publish it, then download the QR.',
  },
  customers: {
    voice: 'hint-customers',
    mood: 'present',
    ar: 'دي قايمة زباينك. دوس على أي عميل عشان تشوف زياراته وأختامه.',
    en: 'This is your customer list. Tap anyone to see their visits and stamps.',
  },
  outreach: {
    voice: 'hint-outreach',
    mood: 'present',
    ar: 'هنا تقدر توصل للزباين اللي غابوا، أو اللي قرّبوا ياخدوا هديتهم.',
    en: 'Reach customers who’ve been away, or who are close to their reward.',
  },
  messages: {
    voice: 'hint-messages',
    mood: 'present',
    ar: 'من هنا تقدر تبعت رسالة على كارت الزبون في الـWallet.',
    en: 'From here you can send a message to the customer’s Wallet card.',
  },
  materials: {
    voice: 'hint-materials',
    mood: 'present',
    ar: 'هنا مواد كل فرع. اطبع الـQR وجهّز استيكر الـNFC، وحطّهم جنب الكاشير.',
    en: 'Each branch’s materials are here. Print the QR, prepare the NFC sticker and put them by the till.',
  },
  programs: {
    voice: 'hint-programs',
    mood: 'present',
    ar: 'هنا بتحدد الهدية اللي الزبون هياخدها، وبعد كام ختم.',
    en: 'Here you set the reward and how many stamps it takes.',
  },
  brand: {
    voice: 'hint-brand',
    mood: 'present',
    ar: 'ده شكل كارت الولاء. التصميم اللي تختاره هو اللي زباينك هيشوفوه على موبايلاتهم.',
    en: 'This is your loyalty card. The design you pick is what customers see on their phones.',
  },
  branches: {
    voice: 'hint-branches',
    mood: 'present',
    ar: 'دي فروعك. كل فرع ليه الـQR والكاشيرية بتوعه.',
    en: 'These are your branches. Each has its own QR and cashiers.',
  },
  team: {
    voice: 'hint-team',
    mood: 'present',
    ar: 'هنا تقدر تضيف كاشير، وتحدد فرعه وأقصى عدد أختام مسموحله يضيفه.',
    en: 'Add a cashier here and set their branch and the most stamps they may give.',
  },
  subscription: {
    voice: 'hint-subscription',
    mood: 'present',
    ar: 'هنا تفاصيل باقتك، والمميزات اللي فيها، وإمتى تجددها.',
    en: 'Your plan, what it includes and when it renews.',
  },
  operations: {
    voice: 'hint-operations',
    mood: 'present',
    ar: 'هنا تتابع كل عملية حصلت في محلك، ومين عملها، وإمتى، وفي أنهي فرع.',
    en: 'Every transaction in your shop: who did it, when and at which branch.',
  },
  support: {
    voice: 'hint-support',
    mood: 'present',
    ar: 'عندك مشكلة؟ افتح طلب دعم من هنا وفريق Perks هيساعدك.',
    en: 'Got a problem? Open a support ticket here and the Perks team will help.',
  },
};

/** The mascot on the new-shop sign-up and setup screens. */
export const ONBOARDING: Record<
  | 'signup'
  | 'name'
  | 'nameMenu'
  | 'card'
  | 'branch'
  | 'menu'
  | 'payment'
  | 'trial'
  | 'publish'
  | 'checklist',
  GuideLine
> = {
  signup: {
    voice: 'onboarding-signup',
    mood: 'hello',
    ar: 'أهلاً! في كام دقيقة تقدر تجهّز كارت ولاء لمحلك. يلا نبدأ بإيميلك.',
    en: 'Hi! In a few minutes you can set up a loyalty card for your shop. Let’s start with your email.',
  },
  name: {
    voice: 'onboarding-name',
    mood: 'present',
    ar: 'اكتب اسم محلك زي ما زباينك عارفينه. الاسم ده هو اللي هيظهر على الكارت.',
    en: 'Type your shop’s name as customers know it. That’s the name on the card.',
  },
  card: {
    voice: 'onboarding-card',
    mood: 'think',
    ar: 'حدد فرعك، واختار الهدية اللي الزبون هياخدها، وبعد كام ختم.',
    en: 'Set your branch, choose the reward and how many stamps it takes.',
  },
  // The name step of a shop that takes the menu only: no card to name.
  nameMenu: {
    voice: 'onboarding-name-menu',
    mood: 'present',
    ar: 'اكتب اسم محلك زي ما زباينك عارفينه، وقولّي محلك بيبيع إيه عشان أقترح عليك.',
    en: 'Type your shop’s name as customers know it, and tell me what you sell so I can suggest a start.',
  },
  // The branch step of a menu-only shop.
  branch: {
    voice: 'onboarding-branch',
    mood: 'think',
    ar: 'حدد فرعك وارفع اللوجو واختار ألوانك. نفس الألوان دي هتظهر في المنيو.',
    en: 'Set your branch, add your logo and pick your colours. The menu uses the same colours.',
  },
  menu: {
    voice: 'onboarding-menu',
    mood: 'present',
    ar: 'اختار شكل المنيو وضيف أول أصنافك بالسعر. الصور والإضافات تقدر تكمّلها بعدين.',
    en: 'Pick the menu style and add your first items with prices. Photos and extras can come later.',
  },
  payment: {
    voice: 'onboarding-payment',
    mood: 'present',
    ar: 'اختار الباقة المناسبة ليك، وحوّل على InstaPay، وارفع صورة الإيصال.',
    en: 'Pick the plan that suits you, transfer with InstaPay and upload the receipt.',
  },
  // The plan step of an owner's first shop, which starts on a free trial (no transfer yet).
  trial: {
    voice: 'onboarding-trial',
    mood: 'present',
    ar: 'اختار الباقة المناسبة ليك. أول 14 يوم مجانًا، وبعدها تدفع على InstaPay.',
    en: 'Pick the plan that suits you. The first 14 days are free; after that you pay by InstaPay.',
  },
  publish: {
    voice: 'onboarding-publish',
    mood: 'cheer',
    ar: 'مبروك، محلك بقى جاهز! يلا نطبع الـQR ونستقبل أول زبون.',
    en: 'Congrats, your shop is ready! Let’s print the QR and welcome the first customer.',
  },
  checklist: {
    voice: 'onboarding-checklist',
    mood: 'present',
    ar: 'فاضل شوية خطوات ومحلك يبقى جاهز لزباينك. يلا نبدأ بأول خطوة.',
    en: 'A few steps left and your shop is ready for customers. Let’s start with the first one.',
  },
};

/** When an action hits the plan (features/LimitSheet.tsx). */
export const LIMIT: Record<'owner' | 'staff' | 'segments', GuideLine> = {
  owner: {
    voice: 'limit-owner',
    mood: 'think',
    ar: 'كده وصلت لحد باقتك. تقدر تزوّد اللي محتاجه بس، أو تطلّع باقة أكبر.',
    en: 'You’ve reached your plan’s limit. Add just what you need, or move to a bigger plan.',
  },
  staff: {
    voice: 'limit-staff',
    mood: 'shrug',
    ar: 'الحاجة دي محتاجة باقة أكبر. كلّم صاحب المحل.',
    en: 'This needs a bigger plan. Ask the shop owner.',
  },
  // Customer segments are the one part Starter does not have.
  segments: {
    voice: 'locked-segments',
    mood: 'think',
    ar: 'تقسيم الزباين لشرايح مش في Starter. في Growth هتعرف مين الدايم ومين بطّل ييجي.',
    en: 'Customer segments aren’t in Starter. With Growth you see who’s a regular and who stopped coming.',
  },
};

/** The other Perks service, offered on the overview of a shop that has only one. */
export const MORE: Record<'menu' | 'card', GuideLine> = {
  menu: {
    voice: 'more-menu',
    mood: 'present',
    ar: 'عايز منيو بصور أصنافك وألوان محلك؟ دوس «شوف السعر واطلبها».',
    en: 'Want a menu with your product photos and colours? Tap “See the price and ask”.',
  },
  card: {
    voice: 'more-card',
    mood: 'present',
    ar: 'عايز زباين المنيو يرجعولك؟ ضيف كارت الولاء، ودوس «شوف السعر واطلبها».',
    en: 'Want menu visitors to come back? Add the loyalty card: tap “See the price and ask”.',
  },
};

/**
 * The mascot's "add to home screen" guide (features/InstallCard.tsx). Always Arabic, like
 * everything he says. {browser} is replaced with Safari or Chrome.
 */
export const INSTALL: Record<
  | 'ios-share'
  | 'ios-share-other'
  | 'ios-add'
  | 'inapp-ios'
  | 'inapp-android'
  | 'menu'
  | 'done'
  | 'desktop-chrome'
  | 'desktop-edge'
  | 'desktop-safari'
  | 'desktop-other',
  GuideLine
> = {
  'ios-share': {
    voice: 'ios-share',
    mood: 'share',
    ar: 'دوس على زرار المشاركة اللي تحت. لو مش باين، دوس على التلات نقط «•••» الأول.',
    en: 'Tap the Share button below. Not there? Tap “•••” first.',
  },
  'ios-share-other': {
    voice: 'ios-share-other',
    mood: 'share',
    ar: 'دوس على زرار المشاركة في المتصفح.',
    en: 'Tap the Share button in your browser.',
  },
  'ios-add': {
    voice: 'ios-add',
    mood: 'add',
    ar: 'انزل شوية واختار «إضافة إلى الشاشة الرئيسية»، وبعدين «إضافة». خلاص كده!',
    en: 'Scroll down, pick “Add to Home Screen”, then “Add”. That’s it!',
  },
  'inapp-ios': {
    voice: 'inapp-ios',
    mood: 'inapp',
    ar: 'إنت فاتح الصفحة من جوه تطبيق تاني، ومنه مينفعش تضيفها. انسخ اللينك وافتحه في Safari.',
    en: 'You opened this inside another app, which can’t add it. Copy the link and open it in Safari.',
  },
  'inapp-android': {
    voice: 'inapp-android',
    mood: 'inapp',
    ar: 'إنت فاتح الصفحة من جوه تطبيق تاني، ومنه مينفعش تضيفها. انسخ اللينك وافتحه في Chrome.',
    en: 'You opened this inside another app, which can’t add it. Copy the link and open it in Chrome.',
  },
  menu: {
    voice: 'menu',
    mood: 'menu',
    ar: 'افتح قايمة المتصفح من التلات نقط «⋮»، واختار «تثبيت التطبيق».',
    en: 'Open the browser menu “⋮” and choose “Install app”.',
  },
  done: {
    voice: 'done',
    mood: 'done',
    ar: 'تمام! هتلاقي التطبيق على الشاشة الرئيسية.',
    en: 'Done! You’ll find the app on your home screen.',
  },
  'desktop-chrome': {
    voice: 'desktop-chrome',
    mood: 'point-up',
    ar: 'دوس على علامة التثبيت اللي في آخر شريط العنوان فوق. مش باينة؟ افتح التلات نقط «⋮» واختار «تثبيت».',
    en: 'Click the install icon at the end of the address bar. Not there? Open “⋮” and choose “Install”.',
  },
  'desktop-edge': {
    voice: 'desktop-edge',
    mood: 'point-up',
    ar: 'افتح التلات نقط «…» فوق، واختار «التطبيقات»، وبعدين «تثبيت الموقع ده كتطبيق».',
    en: 'Open “…” at the top, choose “Apps”, then “Install this site as an app”.',
  },
  'desktop-safari': {
    voice: 'desktop-safari',
    mood: 'point-up',
    ar: 'من قايمة «ملف» فوق، اختار «إضافة إلى Dock»، وهيبقى عندك زي أي برنامج.',
    en: 'From the “File” menu at the top, choose “Add to Dock”. It then opens like any app.',
  },
  'desktop-other': {
    voice: 'desktop-other',
    mood: 'shrug',
    ar: 'المتصفح ده مبيضيفش مواقع كتطبيق. انسخ اللينك وافتحه في Chrome أو Edge، وضيفه من هناك.',
    en: 'This browser can’t add sites as apps. Copy the link, open it in Chrome or Edge and add it there.',
  },
};

/** Every recordable line, grouped for the recording script. */
export function allLines(): { group: string; line: GuideLine }[] {
  const out: { group: string; line: GuideLine }[] = [];
  const seen = new Set<string>();
  const add = (group: string, line: GuideLine) => {
    if (seen.has(line.voice)) return;
    seen.add(line.voice);
    out.push({ group, line });
  };
  add('عام', HELP_ASK);
  add('عام', TASK_DONE);
  add('الترحيب (قبل الجولة)', WELCOME.cashier);
  add('الترحيب (قبل الجولة)', WELCOME.merchant);
  for (const g of GUIDES) for (const s of g.steps) add(g.title.ar, s);
  for (const h of Object.values(TAB_HINTS)) add('تلميح أول مرة تفتح صفحة', h);
  for (const o of Object.values(ONBOARDING)) add('تجهيز محل جديد', o);
  for (const l of Object.values(LIMIT)) add('حدود الباقة', l);
  for (const m of Object.values(MORE)) add('خدمة تانية من Perks', m);
  for (const i of Object.values(INSTALL)) add('إضافة التطبيق للشاشة الرئيسية', i);
  return out;
}
