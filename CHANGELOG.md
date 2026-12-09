# Changelog

Every release has a **version** and a **build number**. Both are shown at the bottom of the survey page, next to the date and time of the last update.

- **Version:** `version` in `package.json`, raised with each release: the last number for fixes and small changes, the middle number for new features.
- **Build number:** the number of commits since the project began. It is counted automatically at each deploy, so it needs no editing.

Times are Cairo time.

| Version | Build | Date | Changes |
|---|---|---|---|
| 1.8.3 | 17 | 2026-12-09 | PDF export on the live site, second part: PDFKit loads its built-in Helvetica font for every new document from its own folder at run time, which Vercel leaves out of the server; the font is now imported directly, and the Arabic fonts are read in a way Vercel recognises. If an export fails, the dashboard now shows the technical reason under the error message. |
| 1.8.2 | 16 | 2026-12-09 | PDF export works on the live site: Vercel leaves `public/` out of the server, so the AI tool and manufacturer logos the PDF draws are now copied to `assets/pdf-logos/` at each deploy, and a logo that cannot be read is drawn as a neutral icon instead of stopping the export. Headings that start a new PDF page keep their colour. |
| 1.8.1 | 15 | 2026-12-09 | Privacy statement on the survey: a second paragraph saying that, for transparency, security and fraud prevention, technical data (IP address, device type, browser, approximate location) is recorded with each survey and is not meant to breach privacy or used for commercial purposes. |
| 1.8.0 | 14 | 2026-12-09 | Dashboard security details for every response: IP address, country and region, internet provider, VPN / proxy / Tor detection with the VPN's name (proxycheck.io), operating system and version, device type and model, browser and version, and the time from opening the survey to sending it. New **Visitors (not registered)** tab: everyone who opened the survey without sending it, with the same details, how far they got, statistics, filters, CSV export and deletion. None of this is shown on the survey page. |
| 1.7.0 | 13 | 2026-12-09 | Footer: the time of the last update next to its date, the version and the build number. This changelog. |
| 1.6.0 | 12 | 2026-12-09 11:26 | Electrophysiology devices (ERG, VEP, EOG) in the devices question, and the makers of these systems (Diagnosys, LKC Technologies, Metrovision, Roland Consult) with their logos. |
| 1.5.0 | 11 | 2026-12-09 10:42 | Footer: the developer's social media links with each network's official logo, the location (Egypt, Cairo, Heliopolis) and the date of the last update. |
| 1.4.0 | 10 | 2026-12-09 10:15 | Dashboard: database storage panel (total, used and available space) and backup export and import for moving the data to another server. |
| 1.3.2 | 9 | 2026-12-09 01:18 | Redeploy to apply the Bing Webmaster ownership tag. |
| 1.3.1 | 8 | 2026-12-09 01:11 | Web manifest id, language and direction; redeploy for the Google Search Console verification tag. |
| 1.3.0 | 7 | 2026-12-09 01:04 | Search engines: separate pages per language (`/`, `/ar`, `/fr`), hreflang links, sitemap and structured data. |
| 1.2.0 | 6 | 2026-12-08 19:10 | Link-preview image and description, and favicons. |
| 1.1.0 | 5 | 2026-12-08 18:45 | Footer: developer credit and contact links (call, text message, WhatsApp, e-mail). |
| 1.0.3 | 4 | 2026-12-08 18:18 | The survey page is served from `views/` so Vercel includes it in the server. |
| 1.0.2 | 3 | 2026-12-08 18:13 | The survey page at `/` is served on Vercel. |
| 1.0.1 | 2 | 2026-12-08 18:06 | Live site link in the README. |
| 1.0.0 | 1 | 2026-12-08 17:22 | First release: the physician survey (Arabic, English and French; dark and light themes) and the password-protected admin dashboard with charts, filters and CSV, Excel and PDF exports. |

## سجل التعديلات

لكل إصدار **رقم إصدار** و**رقم بناء**، ويظهران أسفل صفحة الاستبيان بجوار تاريخ آخر تحديث ووقته.

- **رقم الإصدار:** قيمة `version` في ملف `package.json`، ويُرفع مع كل إصدار جديد: الرقم الأخير للإصلاحات والتعديلات الصغيرة، والرقم الأوسط للخصائص الجديدة.
- **رقم البناء:** عدد التعديلات المسجلة (commits) منذ بداية المشروع. يُحسب تلقائياً عند كل نشر، فلا يحتاج إلى تعديل يدوي.

الأوقات بتوقيت القاهرة.

| الإصدار | البناء | التاريخ | التعديلات |
|---|---|---|---|
| 1.8.3 | 17 | 2026-12-09 | تصدير PDF على الموقع المنشور، الجزء الثاني: مكتبة PDFKit تحمّل خطها المدمج Helvetica لكل ملف جديد من مجلدها أثناء التشغيل، وهذا المجلد لا يضمّه Vercel إلى الخادم؛ صار الخط يُستورد مباشرة، وتُقرأ الخطوط العربية بطريقة يتعرّف عليها Vercel. وإذا فشل التصدير تعرض لوحة الإدارة الآن السبب التقني تحت رسالة الخطأ. |
| 1.8.2 | 16 | 2026-12-09 | إصلاح تصدير PDF على الموقع المنشور: لا يضم Vercel مجلد `public/` إلى الخادم، فصارت شعارات أدوات الذكاء الاصطناعي والشركات المصنّعة التي يرسمها ملف PDF تُنسخ إلى `assets/pdf-logos/` عند كل نشر، والشعار الذي تتعذّر قراءته يُرسم مكانه رمز محايد بدلاً من إيقاف التصدير. العناوين التي تبدأ بها صفحة جديدة في ملف PDF تحتفظ بلونها. |
| 1.8.1 | 15 | 2026-12-09 | بيان الخصوصية في الاستبيان: فقرة ثانية تذكر أنه للشفافية ولأغراض الأمان ومنع الاحتيال تُسجَّل بيانات تقنية مع كل استبيان (عنوان الـ IP ونوع الجهاز والمتصفح والموقع التقريبي)، ولا تهدف إلى خرق الخصوصية ولا تُجمع لأغراض تجارية. |
| 1.8.0 | 14 | 2026-12-09 | بيانات أمان لكل إجابة في لوحة الإدارة: عنوان IP، والدولة والإقليم، ومزوّد الإنترنت، وكشف استخدام VPN أو بروكسي أو Tor مع اسم الـ VPN (proxycheck.io)، ونظام التشغيل وإصداره، ونوع الجهاز وطرازه، والمتصفح وإصداره، والمدة من فتح الاستبيان حتى إرساله. تبويب جديد **الزوار (غير المسجلين)**: كل من فتح الاستبيان دون إرساله بنفس البيانات، ونسبة ما أكمله، مع إحصاءات وفلاتر وتصدير CSV وحذف. لا يظهر شيء من ذلك في صفحة الاستبيان. |
| 1.7.0 | 13 | 2026-12-09 | أسفل الصفحة: وقت آخر تحديث بجوار تاريخه، ورقم الإصدار، ورقم البناء. إضافة سجل التعديلات هذا. |
| 1.6.0 | 12 | 2026-12-09 11:26 | أجهزة رسم الشبكية والفحوصات الكهربية (ERG وVEP وEOG) في سؤال الأجهزة، والشركات المصنّعة لها (Diagnosys وLKC Technologies وMetrovision وRoland Consult) بشعاراتها. |
| 1.5.0 | 11 | 2026-12-09 10:42 | أسفل الصفحة: روابط وسائل التواصل الاجتماعي للمطور بالشعارات الرسمية، والموقع الجغرافي (مصر، القاهرة، مصر الجديدة)، وتاريخ آخر تحديث. |
| 1.4.0 | 10 | 2026-12-09 10:15 | لوحة الإدارة: مساحة قاعدة البيانات (الإجمالية والمستهلكة والمتاحة)، وتصدير البيانات واستيرادها لنقلها إلى خادم آخر. |
| 1.3.2 | 9 | 2026-12-09 01:18 | إعادة نشر لتفعيل وسم إثبات الملكية في Bing Webmaster. |
| 1.3.1 | 8 | 2026-12-09 01:11 | معرّف ملف التطبيق (web manifest) ولغته واتجاهه، وإعادة نشر لتفعيل وسم التحقق من Google Search Console. |
| 1.3.0 | 7 | 2026-12-09 01:04 | محركات البحث: صفحة مستقلة لكل لغة (`/` و`/ar` و`/fr`)، وروابط hreflang، وخريطة الموقع، والبيانات المنظمة. |
| 1.2.0 | 6 | 2026-12-08 19:10 | صورة ووصف معاينة الروابط، وأيقونات الموقع. |
| 1.1.0 | 5 | 2026-12-08 18:45 | أسفل الصفحة: اسم المطور ووسائل الاتصال (اتصال، رسالة نصية، واتساب، بريد إلكتروني). |
| 1.0.3 | 4 | 2026-12-08 18:18 | تقديم صفحة الاستبيان من مجلد `views/` ليضمها Vercel إلى الخادم. |
| 1.0.2 | 3 | 2026-12-08 18:13 | تقديم صفحة الاستبيان على العنوان `/` في Vercel. |
| 1.0.1 | 2 | 2026-12-08 18:06 | رابط الموقع المنشور في ملف README. |
| 1.0.0 | 1 | 2026-12-08 17:22 | الإصدار الأول: استبيان الأطباء (بالعربية والإنجليزية والفرنسية، بالوضعين الداكن والفاتح)، ولوحة الإدارة المحمية بكلمة مرور، مع الرسوم البيانية والتصفية والتصدير إلى CSV وExcel وPDF. |
