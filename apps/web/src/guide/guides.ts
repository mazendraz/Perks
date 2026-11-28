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
    ar: 'أهلاً! أنا هشرحلك شاشة الكاشير في أقل من دقيقة. نبدأ؟',
    en: 'Hi! I can show you the cashier screen in under a minute. Shall we?',
  },
  merchant: {
    voice: 'merchant-welcome',
    mood: 'hello',
    ar: 'أهلاً بيك في لوحة محلك! تحب أفرّجك عليها في دقيقة؟',
    en: 'Welcome to your shop dashboard! Want a one-minute tour?',
  },
};

/** What the mascot says when "Ask Perks" opens. */
export const HELP_ASK: GuideLine = {
  voice: 'help-ask',
  mood: 'present',
  ar: 'عاوز تعمل إيه؟ اختار وأنا أمشّيك خطوة بخطوة.',
  en: 'What do you want to do? Pick one and I’ll walk you through it.',
};

/** Said when a task reaches its end. */
export const TASK_DONE: GuideLine = {
  voice: 'task-done',
  mood: 'thumbs',
  ar: 'تمام كده! ولو احتجتني تاني، أنا هنا تحت.',
  en: 'All set! If you need me again, I’m right down here.',
};

const askPerksStep = (): GuideStep => ({
  voice: 'tour-help',
  mood: 'cheer',
  target: 'ask-perks',
  ar: 'ولو نسيت أي حاجة، دوس عليّا هنا وأنا أشرحلك تاني.',
  en: 'Forgot something? Tap me here and I’ll explain it again.',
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
        ar: 'هنا بتوصلك طلبات الختم. العميل يمسح الـQR، وطلبه يظهر هنا على طول.',
        en: 'Stamp requests land here. The customer scans the QR and their request shows up instantly.',
      },
      {
        voice: 'cashier-tour-approve',
        mood: 'point-up',
        target: 'cashier-requests',
        ar: 'اتأكد إنه اشترى، اختار عدد الأختام، ودوس «اضف الختم». خلاص كده.',
        en: 'Check they bought something, pick the number of stamps and tap “Grant stamp”. That’s it.',
      },
      {
        voice: 'cashier-tour-redeem',
        mood: 'present',
        target: 'cashier-redeem',
        ar: 'لما عميل يكمّل الكارت ويطلب هديته، الطلب يظهر فوق في «طلبات استبدال». طابق الرقم معاه وسلّمه الهدية.',
        en: 'When a customer completes the card and asks for the reward, it appears at the top under “Redeem requests”. Match the number and hand it over.',
      },
      {
        voice: 'cashier-tour-restore',
        mood: 'point-up',
        target: 'cashier-restore',
        ar: 'عميل كارته ضاع أو غيّر موبايله؟ ترجّعله كارته من «رجّع كارت عميل».',
        en: 'Customer lost their card or changed phones? Bring it back from “Restore a customer card”.',
      },
      {
        voice: 'cashier-tour-recent',
        mood: 'point-up',
        target: 'cashier-recent',
        ar: 'وهنا آخر العمليات. لو ختم اتضاف غلط، دوس «تصحيح» والمدير يراجعه.',
        en: 'Here is your recent activity. If a stamp went in by mistake, tap “Correct” and a manager reviews it.',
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
        ar: 'خلّي العميل يمسح الـQR اللي على الكاشير بموبايله، وطلبه هيظهر هنا.',
        en: 'Have the customer scan the QR at the till with their phone. Their request appears here.',
      },
      {
        voice: 'cashier-stamp-2',
        mood: 'thumbs',
        target: 'cashier-requests',
        ar: 'اختار عدد الأختام ودوس «اضف الختم». الكارت بيتحدّث عنده في نفس اللحظة.',
        en: 'Pick the number of stamps and tap “Grant stamp”. Their card updates right away.',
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
        ar: 'العميل يطلب هديته من كارته، والطلب يظهرلك فوق في «طلبات استبدال».',
        en: 'The customer asks for the reward from their card and it appears at the top under “Redeem requests”.',
      },
      {
        voice: 'cashier-redeem-2',
        mood: 'thumbs',
        target: 'cashier-redeem',
        ar: 'طابق الرقم اللي على موبايله مع الرقم عندك، ودوس «تأكيد الاستبدال» وسلّمه هديته.',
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
        ar: 'العميل يفتح الرابط من موبايله ويديك الكود، وكارته يرجعله بكل أختامه.',
        en: 'The customer opens the link on their phone and gives you the code. Their card comes back with every stamp.',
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
        ar: 'افتح «آخر العمليات» ودوس «تصحيح» جنب العملية الغلط.',
        en: 'Open “Recent activity” and tap “Correct” next to the wrong one.',
      },
      {
        voice: 'cashier-mistake-2',
        mood: 'idle',
        target: 'cashier-recent',
        ar: 'اكتب السبب في سطر، والطلب يروح للمدير يراجعه ويلغيه.',
        en: 'Write the reason in a line; it goes to your manager to review and reverse.',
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
        ar: 'لو الطلب مش مظبوط، دوس «رفض وحظر». العميل ده مش هيقدر يطلب تاني.',
        en: 'If a request isn’t right, tap “Reject & Block”. That customer can’t ask again.',
      },
      {
        voice: 'cashier-abuse-2',
        mood: 'idle',
        target: 'cashier-spam',
        ar: 'والمحظورين كلهم تلاقيهم في «سبام»، وتقدر تفك الحظر من هناك.',
        en: 'Everyone blocked is under “Spam”, and you can unblock them there.',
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
        ar: 'دوس «قفل الوردية» قبل ما تسيب الجهاز، عشان محدش يدّي أختام باسمك.',
        en: 'Tap “Lock shift” before leaving the device so nobody stamps under your name.',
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
        ar: 'دي أقسام محلك. كل حاجة متقسّمة هنا في الزراير دي.',
        en: 'These are your shop’s sections. Everything lives behind these buttons.',
      },
      {
        voice: 'merchant-tour-overview',
        mood: 'point-up',
        target: 'section-overview',
        ar: 'الرئيسية بتقولك أخبار محلك: مين جه، مين غاب، ومين قرّب ياخد هديته.',
        en: 'Overview tells you how the shop is doing: who came, who’s been away, who’s close to a reward.',
      },
      {
        voice: 'merchant-tour-customers',
        mood: 'point-up',
        target: 'section-customers',
        ar: 'ومن «العملاء» تشوف زباينك وتكلّمهم على واتساب بضغطة.',
        en: 'In “Customers” you see your regulars and message them on WhatsApp in one tap.',
      },
      {
        voice: 'merchant-tour-loyalty',
        mood: 'point-up',
        target: 'section-loyalty',
        ar: 'ومن «كارت الولاء» تصمّم الكارت، وتحدد الهدية، وتطبع الـQR.',
        en: 'In “Loyalty card” you design the card, set the reward and print the QR.',
      },
      {
        voice: 'merchant-tour-business-owner',
        mood: 'point-up',
        target: 'section-business',
        roles: ['owner'],
        ar: 'ومن «إدارة المحل» تضيف فروع وكاشيرية، وتتابع باقتك.',
        en: 'In “Business” you add branches and cashiers and manage your plan.',
      },
      {
        voice: 'merchant-tour-business-manager',
        mood: 'point-up',
        target: 'section-business',
        roles: ['manager'],
        ar: 'ومن «إدارة المحل» تشوف الفروع وبياناتها.',
        en: 'In “Business” you see the branches and their details.',
      },
      {
        voice: 'merchant-tour-activity',
        mood: 'point-up',
        target: 'section-activity',
        ar: 'ومن «المتابعة» تشوف كل ختم وهدية اتعملت، مين عملها وإمتى.',
        en: 'In “Activity” you see every stamp and reward: who gave it and when.',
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
        ar: 'اطبع الـQR من هنا وحطّه جنب الكاشير، في مكان الزبون يشوفه.',
        en: 'Print the QR from here and put it by the till where customers can see it.',
      },
      {
        voice: 'merchant-first-2',
        mood: 'present',
        ar: 'الزبون يمسحه بموبايله، يكتب اسمه ورقمه، والكارت ينزل على موبايله.',
        en: 'The customer scans it, types their name and number, and the card lands on their phone.',
      },
      {
        voice: 'merchant-first-3',
        mood: 'thumbs',
        ar: 'وبعد كده كل ما يشتري، يمسح تاني والكاشير يوافق على الختم.',
        en: 'After that, every purchase is a scan and a tap from the cashier.',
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
        ar: 'دي برامج الولاء بتاعتك. دوس «عدّل البرنامج» عشان تغيّر الهدية أو عدد الأختام.',
        en: 'These are your loyalty programs. Tap “Edit program” to change the reward or the stamp count.',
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
        ar: 'ارفع لوجو محلك واختار ألوانك وشكل الكارت.',
        en: 'Upload your logo and pick your colours and card style.',
      },
      {
        voice: 'merchant-design-2',
        mood: 'thumbs',
        target: 'brand-save',
        ar: 'دوس «حفظ التغييرات»، والزباين هيشوفوا نفس الشكل في الـWallet.',
        en: 'Tap “Save changes” and customers see the same design in their Wallet.',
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
        ar: 'دوس «إضافة حساب موظف»، واكتب إيميل الكاشير واختار فرعه.',
        en: 'Tap “Add staff account”, type the cashier’s email and pick their branch.',
      },
      {
        voice: 'merchant-cashier-2',
        mood: 'thumbs',
        ar: 'هيوصله إيميل يدخل منه على شاشة الكاشير ويبدأ على طول.',
        en: 'They get an email to sign in to the cashier screen and can start right away.',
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
        ar: 'من هنا تضيف فرع جديد. كل فرع بيبقى له الـQR بتاعه وكاشيرية خاصين بيه.',
        en: 'Add a new branch here. Each branch gets its own QR and its own cashiers.',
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
        ar: 'هنا تشوف مين غاب ومين قرّب ياخد هديته.',
        en: 'See here who has been away and who is close to a reward.',
      },
      {
        voice: 'merchant-whatsapp-2',
        mood: 'thumbs',
        ar: 'اختار الزباين، والرسالة بتتجهّز لوحدها. راجعها وابعتها على واتساب.',
        en: 'Pick the customers and the message is drafted for you. Check it and send it on WhatsApp.',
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
        ar: 'اكتب رسالتك هنا، زي عرض أو منتج جديد، وهتوصل إشعار على كارت الزبون.',
        en: 'Write your message here, like an offer or a new item. It arrives as a notification on their card.',
      },
      {
        voice: 'merchant-wallet-2',
        mood: 'idle',
        ar: 'عدد الرسايل في الشهر حسب باقتك، والعداد ظاهر فوق.',
        en: 'Your plan sets how many messages a month you get; the count is shown at the top.',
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
        ar: 'هنا باقتك وإمتى بتتجدد. محتاج فروع أو رسايل أكتر؟ اختار باقة أكبر من هنا.',
        en: 'Here is your plan and its renewal date. Need more branches or messages? Pick a bigger plan here.',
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
        ar: 'افتح طلب دعم واكتب المشكلة في سطرين، وفريق Perks هيرد عليك.',
        en: 'Open a support ticket and describe the problem briefly. The Perks team will reply.',
      },
    ],
  },
];

/** One line the first time each dashboard tab is opened. */
export const TAB_HINTS: Record<string, GuideLine> = {
  customers: {
    voice: 'hint-customers',
    mood: 'present',
    ar: 'دي قايمة زباينك. دوس على أي حد تشوف زياراته وأختامه.',
    en: 'This is your customer list. Tap anyone to see their visits and stamps.',
  },
  outreach: {
    voice: 'hint-outreach',
    mood: 'present',
    ar: 'هنا الزباين اللي يستاهلوا رسالة: اللي غابوا واللي قرّبوا ياخدوا هديتهم.',
    en: 'Here are the customers worth a message: those who’ve been away and those close to a reward.',
  },
  messages: {
    voice: 'hint-messages',
    mood: 'present',
    ar: 'من هنا تبعت رسالة توصل على كارت الزبون في الـWallet.',
    en: 'From here you send a message that lands on the customer’s Wallet card.',
  },
  materials: {
    voice: 'hint-materials',
    mood: 'present',
    ar: 'هنا الـQR والـNFC بتوع كل فرع. اطبعهم وحطّهم جنب الكاشير.',
    en: 'Here are each branch’s QR and NFC codes. Print them and put them by the till.',
  },
  programs: {
    voice: 'hint-programs',
    mood: 'present',
    ar: 'هنا بتحدد الهدية، والزبون ياخدها بعد كام ختم.',
    en: 'Here you set the reward and how many stamps it takes.',
  },
  brand: {
    voice: 'hint-brand',
    mood: 'present',
    ar: 'هنا شكل الكارت. اللي تختاره هنا هو اللي الزبون هيشوفه على موبايله.',
    en: 'This is your card’s look. What you choose here is what customers see on their phones.',
  },
  branches: {
    voice: 'hint-branches',
    mood: 'present',
    ar: 'دي فروعك. كل فرع له الـQR والكاشيرية بتوعه.',
    en: 'These are your branches. Each has its own QR and cashiers.',
  },
  team: {
    voice: 'hint-team',
    mood: 'present',
    ar: 'هنا فريقك. ضيف كاشير، وحدد فرعه وأقصى عدد أختام يدّيه.',
    en: 'This is your team. Add a cashier and set their branch and stamp limit.',
  },
  subscription: {
    voice: 'hint-subscription',
    mood: 'present',
    ar: 'هنا باقتك، وإيه اللي فيها، وإمتى بتتجدد.',
    en: 'Here is your plan, what it includes and when it renews.',
  },
  operations: {
    voice: 'hint-operations',
    mood: 'present',
    ar: 'هنا كل عملية حصلت في محلك: مين عملها، إمتى، وفي أنهي فرع.',
    en: 'Every transaction in your shop: who, when and at which branch.',
  },
  support: {
    voice: 'hint-support',
    mood: 'present',
    ar: 'عندك مشكلة؟ افتح طلب هنا وفريق Perks هيرد عليك.',
    en: 'Got a problem? Open a ticket here and the Perks team will reply.',
  },
};

/** The mascot on the new-shop sign-up and setup screens. */
export const ONBOARDING: Record<
  'signup' | 'name' | 'card' | 'payment' | 'publish' | 'checklist',
  GuideLine
> = {
  signup: {
    voice: 'onboarding-signup',
    mood: 'hello',
    ar: 'أهلاً! في دقايق هيبقى عندك كارت ولاء لمحلك. نبدأ بإيميلك.',
    en: 'Hi! In a few minutes your shop will have its own loyalty card. Let’s start with your email.',
  },
  name: {
    voice: 'onboarding-name',
    mood: 'present',
    ar: 'اكتب اسم المحل زي ما الزباين عارفينه، ده اللي هيظهر على الكارت.',
    en: 'Type your shop’s name as customers know it. It’s what appears on the card.',
  },
  card: {
    voice: 'onboarding-card',
    mood: 'think',
    ar: 'حدد فرعك والهدية: الزبون ياخد إيه، وبعد كام ختم؟',
    en: 'Set your branch and the reward: what does the customer get, and after how many stamps?',
  },
  payment: {
    voice: 'onboarding-payment',
    mood: 'present',
    ar: 'اختار الباقة اللي تناسبك، حوّل على InstaPay، وارفع صورة الإيصال.',
    en: 'Pick the plan that fits, transfer with InstaPay and upload the receipt.',
  },
  publish: {
    voice: 'onboarding-publish',
    mood: 'cheer',
    ar: 'مبروك، محلك بقى شغّال! يلا نطبع الـQR ونستقبل أول زبون.',
    en: 'Congrats, your shop is live! Let’s print the QR and welcome the first customer.',
  },
  checklist: {
    voice: 'onboarding-checklist',
    mood: 'present',
    ar: 'خلّص الخطوات دي وكارتك يبقى جاهز للزباين. ابدأ بأول واحدة.',
    en: 'Finish these steps and your card is ready for customers. Start with the first one.',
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
  return out;
}
