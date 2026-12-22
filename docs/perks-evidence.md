# سجل مراجعة Perks | 12–14 ديسمبر 2026

التوقيت المحلي للقاهرة. من 0525de3 إلى 17183e1. عمود المتابعة يصف المطلوب للتحقق أو الإكمال، ولا يعني أن الاختبار فشل.

|التاريخ والوقت|التغيير|المتابعة|
|---|---|---|
|12-12 13:27|589bb6d feat(menu): Seven new menu templates|اختبار القوالب العشرة ببيانات محل حقيقي|
|12-12 13:39|0c22cda fix(menu): Every template looks right with any kind of product photo|صور طولية وعرضية وشفافة وصور ناقصة|
|12-12 13:47|fe0ca8b fix(menu): Photos with a background fill plain squares|فحص القص على شاشات صغيرة|
|12-12 14:39|b227edd feat(menu): Redesigned menu: first page, ten templates, any photo, choices and order|اختبار صفحة البداية والتصنيفات والإضافات مع نشر فعلي|
|12-13 14:27|0446987 fix(ui): One exit button that asks to save; one QR download button; heading actions stay together|الخروج بتعديلات ثم إلغاء ثم رجوع|
|12-13 17:07|f7a8454 feat(landing): Sell the digital menu next to the loyalty card, with the real menu to try|مقارنة دخول التطوير بالإنتاج|
|12-13 19:38|a89a4ac feat(landing): The guide speaks on the menu station and for menu-only plans|الدليل مع الصوت مكتومًا|
|12-13 20:19|0166026 feat(guide): The mascot explains each shop's own services, the menu and the plan limits|مراجعة الشرح حسب الخدمة والحدود|
|12-13 20:23|aa41821 feat(guide): Point at the menu QR on the cashier screen|إخفاء إرشاد QR عند توقف المنيو|
|12-13 20:40|57def17 feat(billing): The digital menu is part of the plans|تخفيض الخطة مع طلبات مفتوحة|
|12-13 20:40|30bea6d feat(menu): Menu links from the card, menu numbers and the menu at a glance|تتبع الرابط من الكارت وقياس زيارة واحدة|
|12-13 20:40|b1b57cc feat(card): Illustrated card templates|مراجعة Wallet الفعلية بعد تغيير القالب|
|12-13 20:40|4be0955 feat(web): Each shop sees only its own services; app-wide polish|اختبار الروابط المباشرة للمدير|
|12-13 20:40|036a971 style(api): Format the API files with Prettier|تنسيق فقط، مراجعة فرق السلوك منفصلًا|
|12-13 20:40|662137b perf(web): woff2 fonts, fonts cached on first use, dependency patches|قياس التحميل البارد بعد مسح الكاش|
|12-13 20:41|712383f docs: Refresh the implementation evidence screenshots|إعادة تصوير الشاشات بعد إطلاق الطلبات|
|12-14 01:14|31c8a69 feat(onboarding): Self sign-up for the card, the menu or both|تسجيل كل تركيبات الخدمات واستكمال مسودة|
|12-14 15:38|2131504 chore: Add the menu concept, the pre-redesign demo and the tab repro script|معاملة النماذج كمرجع تصميم|
|12-14 15:42|31a3da0 Merge origin/master: onboarding voice fixes|إعادة تشغيل الدليل أثناء الرجوع|
|12-14 16:12|068d123 fix(landing): Show the menu demo inside the phone in production|تجربة الإطار على نطاق الإنتاج بعد النشر|
|12-14 16:23|88d6e35 feat(landing): The menu demo shows the illustrated menu again|تأكيد وضوح أن الطلب تجريبي|
|12-14 16:30|6deffc4 ci: Manual workflow to restart PostgreSQL and the app on the VPS|أُلغي بالتغيير التالي|
|12-14 16:31|a5a5bc0 ci: Remove the restart-database workflow|الاحتفاظ بإجراء استعادة الخدمة الصحيح|
|12-14 17:01|b133952 fix(auth): Sign in on /login while another portal's session is open|إعادة الدخول بجلسة بوابة أخرى على الإنتاج|
|12-14 17:07|8da9133 feat(menu): Customers send orders from the menu, the shop takes them live|أولوية قصوى للفرع والدفع والتكرار|
|12-14 17:18|4efe3dd feat(landing): Sell the menu with ordering as live, and show orders being sent|ضبط وعد التسويق مع حدود الخدمة الفعلية|
|12-14 17:55|36f640b fix(web): The Perks team signing in on shop sign-up goes to its workspace|حساب دعم وحساب أدمن وحساب مالك قديم|
|12-14 17:58|17183e1 fix(menu): Picking a template in the editor shows that template|تغيير القالب وحفظه ونشره ومقارنة الهاتف|

## فحص الزائر على Chrome

Vite محلي مع استجابة 401 مصطنعة لكل API. الرابط ثم الوجهة والنص الأول بعد انتظار قصير. لا يثبت محتوى الحساب ولا صحة رسالة الخادم. الأرقام بعد النص تمثل تجاوز عرض الصفحة بالبكسل ثم عدد أخطاء JavaScript غير المعالجة.

|الرابط|390 × 844|1366 × 844|
|---|---|---|
|/|/ · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/ · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/business/|/business/ · تخطّى للمحتوى بيشتغل إزاي شكل الكارت المنيو الباقات أس · 0 / 0|/business/ · تخطّى للمحتوى بيشتغل إزاي شكل الكارت المنيو الباقات أس · 0 / 0|
|/business/menu-demo.html|/business/menu-demo.html · قهوة ركن EN مشروبات لاتيه كراميل 72.50 ج.م إسبريسو 45  · 0 / 0|/business/menu-demo.html · قهوة ركن EN مشروبات لاتيه كراميل 72.50 ج.م إسبريسو 45  · 0 / 0|
|/login|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/app|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/portals|/portals · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/portals · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/privacy|/privacy · Perks · Your information This page is unavailable righ · 0 / 0|/privacy · Perks · Your information This page is unavailable righ · 0 / 0|
|/terms|/terms · Perks · Your information This page is unavailable righ · 0 / 0|/terms · Perks · Your information This page is unavailable righ · 0 / 0|
|/onboarding/signup|/onboarding/signup · Details Verify email Password أهلاً! في كام دقيقة تقدر · 0 / 0|/onboarding/signup · Details Verify email Password أهلاً! في كام دقيقة تقدر · 0 / 0|
|/onboarding|/onboarding · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/onboarding · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/merchant/onboarding|/merchant/onboarding · Skip to content Business owner العربية PERKS / LOYALTY · 0 / 0|/merchant/onboarding · Skip to content Business owner العربية PERKS / LOYALTY · 0 / 0|
|/merchant|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/merchant/account|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/cashier|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/cashier/account|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/cashier/spam|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/platform|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/platform/team|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/platform/operations|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/platform/onboarding-payments|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/platform/billing|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/platform/account|/login · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/login · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/customer|/customer · Your loyalty card Your card is not on this device Card · 0 / 0|/customer · Your loyalty card Your card is not on this device Card · 0 / 0|
|/customer/login|/customer/login · Your loyalty card Your card is not on this device Card · 0 / 0|/customer/login · Your loyalty card Your card is not on this device Card · 0 / 0|
|/customer/account|/customer/account · Your loyalty card Your card is not on this device Card · 0 / 0|/customer/account · Your loyalty card Your card is not on this device Card · 0 / 0|
|/customer/open|/customer/open · From your Wallet This link did not work Open your card · 0 / 0|/customer/open · From your Wallet This link did not work Open your card · 0 / 0|
|/customer/restore|/customer/restore · Your cards are safe Restore my cards From your Wallet  · 0 / 0|/customer/restore · Your cards are safe Restore my cards From your Wallet  · 0 / 0|
|/customer/restore/whatsapp|/customer/restore/whatsapp · Restore your cards Other ways to restore your cards Pe · 0 / 0|/customer/restore/whatsapp · Restore your cards Other ways to restore your cards Pe · 0 / 0|
|/customer/deleted|/customer/deleted · Your loyalty card Your card is not on this device Card · 0 / 0|/customer/deleted · Your loyalty card Your card is not on this device Card · 0 / 0|
|/join/test|/join/test · Open your card again from the shop code or your WhatsA · 0 / 0|/join/test · Open your card again from the shop code or your WhatsA · 0 / 0|
|/invite/test|/invite/test · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/invite/test · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/p/test|/p/test · Open your card again from the shop code or your WhatsA · 0 / 0|/p/test · Open your card again from the shop code or your WhatsA · 0 / 0|
|/r/test|/r/test · Restore your card Your card, always close This link no · 0 / 0|/r/test · Restore your card Your card, always close This link no · 0 / 0|
|/reset-password/test|/reset-password/test · Perks account A fresh password. New password At least  · 0 / 0|/reset-password/test · Perks account A fresh password. New password At least  · 0 / 0|
|/menu/invalid|/menu/invalid · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/menu/invalid · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|
|/menu/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|/menu/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa · تعذّر تحميل المنيو. حاول تاني · 0 / 0|/menu/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa · تعذّر تحميل المنيو. حاول تاني · 0 / 0|
|/missing|/missing · PERKS / LOYALTY A good visit.An even better return. Fr · 0 / 0|/missing · PERKS / LOYALTY GOOD VISITS. GREAT RELATIONSHIPS. A go · 0 / 0|

## معاينة القوالب

/business/menu-demo.html?style=… ببيانات العرض. تبديل اللغة داخل كل معاينة. الأرقام بالتتابع هي عدد الأزرار، تجاوز العرض، الصور المكتملة التالفة، أخطاء JavaScript. لا تقيس القص داخل العنصر ولا حفظ القالب.

|القالب|390 عربي|390 EN|1366 عربي|1366 EN|
|---|---|---|---|---|
|photo|8 / 0 / 0 / 0|8 / 0 / 0 / 0|8 / 0 / 0 / 0|8 / 0 / 0 / 0|
|price|8 / 0 / 0 / 0|8 / 0 / 0 / 0|8 / 0 / 0 / 0|8 / 0 / 0 / 0|
|picks|11 / 0 / 0 / 0|11 / 0 / 0 / 0|11 / 0 / 0 / 0|11 / 0 / 0 / 0|
|carousel|13 / 0 / 0 / 0|13 / 0 / 0 / 0|13 / 0 / 0 / 0|13 / 0 / 0 / 0|
|accordion|13 / 0 / 0 / 0|13 / 0 / 0 / 0|13 / 0 / 0 / 0|13 / 0 / 0 / 0|
|build|8 / 0 / 0 / 0|8 / 0 / 0 / 0|8 / 0 / 0 / 0|8 / 0 / 0 / 0|
|stories|14 / 0 / 0 / 0|14 / 0 / 0 / 0|14 / 0 / 0 / 0|14 / 0 / 0 / 0|
|sidebar|13 / 0 / 0 / 0|13 / 0 / 0 / 0|13 / 0 / 0 / 0|13 / 0 / 0 / 0|
|explore|17 / 0 / 0 / 0|17 / 0 / 0 / 0|17 / 0 / 0 / 0|17 / 0 / 0 / 0|
|swipe|8 / 0 / 0 / 0|8 / 0 / 0 / 0|8 / 0 / 0 / 0|8 / 0 / 0 / 0|
