import type { MascotMood } from '../features/Mascot.js';

/**
 * Everything the Perks mascot explains in the staff app, in one place.
 * To change what he says, edit the text here. Each line has a `voice` id: once its recording
 * exists at /mascot/voice/<voice>.mp3, add the id to RECORDED_VOICE in guide/voice.ts and the
 * mascot speaks it (Arabic only). `npm run guide:script` writes every line to the recording script.
 */
export type GuidePortal = 'cashier' | 'merchant';
export type StaffRole = 'owner' | 'manager' | 'cashier';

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
}
export interface Guide {
  id: string;
  portal: GuidePortal;
  kind: 'tour' | 'task';
  roles?: StaffRole[];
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
        mood: 'point-up',
        target: 'cashier-requests',
        ar: 'هنا بتوصلك طلبات الأختام. أول ما العميل يمسح الـQR، طلبه هيظهر عندك.',
        en: 'Stamp requests land here. As soon as the customer scans the QR, their request shows up for you.',
      },
      {
        voice: 'cashier-tour-approve',
        mood: 'point-up',
        target: 'cashier-requests',
        ar: 'اتأكد إن العميل اشترى، اختار عدد الأختام، ودوس «اضف الختم».',
        en: 'Check the customer bought something, pick the number of stamps and tap “Grant stamp”.',
      },
      {
        voice: 'cashier-tour-redeem',
        mood: 'present',
        target: 'cashier-redeem',
        ar: 'لما العميل يطلب هديته، هتلاقي الطلب فوق في «طلبات استبدال». طابق الرقم معاه، وأكّد الاستبدال، وسلّمه الهدية.',
        en: 'When a customer asks for their reward, the request appears at the top under “Redeem requests”. Match the number with them, confirm and hand over the reward.',
      },
      {
        voice: 'cashier-tour-restore',
        mood: 'point-up',
        target: 'cashier-restore',
        ar: 'عميل ضيّع كارته أو غيّر موبايله؟ تقدر ترجّعهوله من «رجّع كارت عميل».',
        en: 'Customer lost their card or changed phones? Bring it back from “Restore a customer card”.',
      },
      {
        voice: 'cashier-tour-recent',
        mood: 'point-up',
        target: 'cashier-recent',
        ar: 'هنا آخر العمليات. لو ضفت ختم بالغلط، دوس «تصحيح» عشان المدير يراجع الطلب.',
        en: 'Here is your recent activity. If you added a stamp by mistake, tap “Correct” so a manager reviews it.',
      },
      askPerksStep(),
    ],
  },
  {
    id: 'task:cashier-stamp',
    portal: 'cashier',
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
        ar: 'خلّي العميل يفتح الرابط من موبايله ويديك الكود، كده يرجعله كارته بكل أختامه.',
        en: 'The customer opens the link on their phone and gives you the code; their card comes back with every stamp.',
      },
    ],
  },
  {
    id: 'task:cashier-mistake',
    portal: 'cashier',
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
        voice: 'cashier-abuse-2',
        mood: 'idle',
        target: 'cashier-spam',
        ar: 'هتلاقي العملاء المحظورين في «سبام»، وتقدر تفك الحظر من هناك.',
        en: 'Blocked customers are under “Spam”, and you can unblock them there.',
      },
    ],
  },
  {
    id: 'task:cashier-lock',
    portal: 'cashier',
    kind: 'task',
    icon: 'lock',
    title: { ar: 'خلّصت ورديتي', en: 'My shift is over' },
    steps: [
      {
        voice: 'cashier-lock-1',
        mood: 'point-up',
        target: 'cashier-lock',
        ar: 'قبل ما تسيب الجهاز، دوس «قفل الوردية» عشان محدش يضيف أختام باسمك.',
        en: 'Before leaving the device, tap “Lock shift” so nobody adds stamps under your name.',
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
        ar: 'لسه بتجهّز محلك؟ كمّل الخطوات دي عشان كارت الولاء يبقى جاهز لزباينك.',
        en: 'Still setting up? Finish these steps so your loyalty card is ready for customers.',
      },
      {
        voice: 'merchant-tour-overview',
        mood: 'point-up',
        target: 'section-overview',
        ar: 'من «الرئيسية» تعرف مين زارك، ومين غاب، ومين قرّب ياخد هدية.',
        en: 'In “Overview” you see who visited, who’s been away and who’s close to a reward.',
      },
      {
        voice: 'merchant-tour-customers',
        mood: 'point-up',
        target: 'section-customers',
        ar: 'من «العملاء» تقدر تعرف زباينك أكتر وتتواصل معاهم على واتساب.',
        en: 'In “Customers” you get to know your regulars and reach them on WhatsApp.',
      },
      {
        voice: 'merchant-tour-loyalty',
        mood: 'point-up',
        target: 'section-loyalty',
        ar: 'من «كارت الولاء» صمّم كارتك، وحدد هديتك، واطبع الـQR.',
        en: 'In “Loyalty card” you design your card, set your reward and print the QR.',
      },
      {
        voice: 'merchant-tour-business-owner',
        mood: 'point-up',
        target: 'section-business',
        roles: ['owner'],
        ar: 'من «إدارة المحل» تقدر تضيف فروع وموظفين، وتتابع باقتك.',
        en: 'In “Business” you add branches and staff and keep an eye on your plan.',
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
        mood: 'point-up',
        target: 'section-activity',
        ar: 'من «المتابعة» تعرف كل ختم وكل هدية، ومين عمل العملية وإمتى.',
        en: 'In “Activity” you see every stamp and reward, who did it and when.',
      },
      askPerksStep(),
    ],
  },
  {
    id: 'task:merchant-first-stamp',
    portal: 'merchant',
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
    kind: 'task',
    roles: ['owner'],
    tabs: ['brand'],
    icon: 'shop',
    title: { ar: 'أصمّم شكل الكارت', en: 'Design my card' },
    steps: [
      {
        voice: 'merchant-design-1',
        mood: 'point-up',
        tab: 'brand',
        target: 'tab-content',
        ar: 'ارفع لوجو محلك، واختار الألوان وشكل الكارت اللي يناسب البراند بتاعك.',
        en: 'Upload your logo and choose the colours and card style that fit your brand.',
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
];

/** One line the first time each dashboard tab is opened. */
export const TAB_HINTS: Record<string, GuideLine> = {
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
  'signup' | 'code' | 'password' | 'name' | 'card' | 'payment' | 'trial' | 'publish' | 'checklist',
  GuideLine
> = {
  signup: {
    voice: 'onboarding-signup',
    mood: 'hello',
    ar: 'أهلاً! في كام دقيقة تقدر تجهّز كارت ولاء لمحلك. يلا نبدأ بإيميلك.',
    en: 'Hi! In a few minutes you can set up a loyalty card for your shop. Let’s start with your email.',
  },
  code: {
    voice: 'onboarding-code',
    mood: 'point',
    ar: 'افتح إيميلك واكتب كود التأكيد اللي وصلك. الكود ست أرقام.',
    en: 'Open your email and enter the six-digit verification code.',
  },
  password: {
    voice: 'onboarding-password',
    mood: 'thumbs',
    ar: 'تمام، إيميلك اتأكد. اختار باسورد من عشر حروف على الأقل، واكتبه تاني للتأكيد.',
    en: 'Your email is verified. Choose a password with at least ten characters and enter it again to confirm.',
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
    ar: 'فاضل شوية خطوات وكارتك يبقى جاهز لزباينك. يلا نبدأ بأول خطوة.',
    en: 'A few steps left and your card is ready for customers. Let’s start with the first one.',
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
  for (const i of Object.values(INSTALL)) add('إضافة التطبيق للشاشة الرئيسية', i);
  return out;
}
