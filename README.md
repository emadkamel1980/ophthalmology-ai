# Ophthalmology AI — Physician Survey

A survey site for ophthalmologists and eye surgeons, built to collect input for an AI model specialised in ophthalmology, plus a password-protected admin dashboard.

**Live site:** https://ophthalmology-ai.vercel.app (survey) · https://ophthalmology-ai.vercel.app/admin (dashboard). Deployed on Vercel from this repository; every push to `main` deploys automatically.

- **Survey page** (`/`): name, specialty (fixed: Ophthalmology), subspecialty (17 options incl. "Other"), email, personal phone, AI tools used (multi-select, grouped, with each product's official logo), the examination and pre-operative devices used in their clinic or hospital (multi-select, device names in English, grouped into clinical examination, imaging and electrophysiology (ERG, VEP, EOG), with "Other"), the companies that make those devices (multi-select, with each company's logo, including the makers of electrophysiology systems (Diagnosys, LKC Technologies, Metrovision, Roland Consult), "Not sure" and "Other"), what doctors look for in AI today, missing features they want, and whether they agree to use the first trial version free of charge and send suggestions (agree / do not agree). Before submitting, a privacy statement explains that the data is confidential, not used for marketing or commercial purposes, and collected only for research, and that for transparency, security and fraud prevention technical data such as the IP address, device type, browser and approximate location is recorded with each survey; then a consent checkbox.
- **Admin dashboard** (`/admin`): sign-in, statistics, charts, search, filtering (subspecialty, AI tool, device, manufacturer, free-trial answer, date range), sorting, paging, response details, delete, password change, and export to **CSV, Excel (XLSX) and PDF** (the PDF shows each AI tool and manufacturer with its logo). Exports contain the filtered rows in the current order and use the dashboard's current language.
- **Security details** (shown in the dashboard only; the survey's privacy statement tells doctors that technical data is recorded): with every response the server records the IP address, the country, region and city, the internet provider, whether a VPN, proxy or Tor was used (with the VPN's name when known), the operating system and its version, the device type (computer, phone, tablet) and model where the browser reveals it, the browser and its version, the device's time zone, languages and screen size, and the time from opening the survey to sending it. Very fast answers, automated browsers and several responses from one IP address are flagged. The details are in the response window, in a column of the table, in the search and in the CSV, Excel and PDF exports.
- **Visitors tab** (dashboard): everyone who opened the survey page without sending it, with the same security details, the time spent on the page, how far they got (as a percentage; what they type is never sent), the number of page views and where they came from. Statistics, charts (countries, device types, systems, browsers), filters, a CSV export, and deletion of one or all visitor records. Visits that end with a response are marked as registered.
- **Database storage panel** (dashboard): the total space set aside for the data, the space used and the space available, with a usage bar, the number of responses, their average size and about how many more fit.
- **Backup & transfer** (dashboard): **Export data** downloads every response as one JSON file; **Import data** loads such a file into this or any other copy of the site (Vercel + Redis or a normal server), either adding only new responses or replacing all current data. See [Moving the data to another server](#moving-the-data-to-another-server).
- **Footer:** the developer's contact details (call, text message, WhatsApp, e-mail), links to the developer's Facebook, Instagram, Threads, X and LinkedIn pages with each network's official logo, the location (Egypt, Cairo, Heliopolis), the weekday, date and time (Cairo time) of the last update, and the version and build number. The date and time are those of the latest commit, and the build number is the number of commits since the project began, so both change by themselves with every update; on Vercel they are recorded during each deploy by `scripts/build-info.js` (the `buildCommand` in `vercel.json`). See [Versions](#versions).
- **Three languages:** English (default), Arabic (full right-to-left layout) and French. Each has its own address — `/` (English), `/ar` and `/fr` — rendered on the server in that language; old `?lang=` links redirect there.
- **Three appearance modes:** Dark (default), Light and System. Colour contrast is checked in both themes.
- **Responsive** on phones, tablets and desktops.

## Requirements

- [Node.js](https://nodejs.org) 20.12 or newer (22 LTS recommended).

## Run it

```powershell
npm install
npm start
```

Then open:

- Survey: <http://localhost:3000/>
- Admin: <http://localhost:3000/admin>

On the **first start**, if `ADMIN_PASSWORD` is not set, a strong admin password is generated and **printed once in the console**. Save it, or set your own:

```powershell
npm run set-password
```

You can also change the password from the dashboard (key icon in the top bar).

## Configuration

Copy `.env.example` to `.env` and adjust as needed:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `DATA_DIR` | `data` | Where `responses.json` and `admin.json` are stored |
| `ADMIN_PASSWORD` | (generated) | Admin password used on first start only (min. 10 characters) |
| `ADMIN_PATH` | `/admin` | URL path of the dashboard. A less obvious path adds a little protection |
| `SESSION_TTL_MINUTES` | `120` | Admin sessions expire after this much inactivity (12 h maximum) |
| `SECURE_COOKIES` | `false` | Set to `true` in production behind HTTPS |
| `TRUST_PROXY` | (off) | Set to `1` behind a reverse proxy so rate limits use the real client IP |
| `SUBMIT_LIMIT_PER_HOUR` | `20` | Survey submissions allowed per IP per hour |
| `SITE_URL` | `https://ophthalmology-ai.vercel.app` | Public address used in canonical links, hreflang, the sitemap and link previews |
| `GOOGLE_SITE_VERIFICATION` | (none) | The `content` value of Google Search Console's HTML-tag ownership check |
| `BING_SITE_VERIFICATION` | (none) | The `content` value of Bing Webmaster Tools' `msvalidate.01` tag |
| `PROXYCHECK_API_KEY` | (none) | Free [proxycheck.io](https://proxycheck.io) key for the VPN / proxy check: 1,000 checks a day instead of 100. Only the visitor's IP address is sent, and each address is checked at most once a day |
| `IP_CHECK` | `on` | `off` turns the VPN / proxy check off (VPN status then comes only from the time-zone comparison) |
| `IP_CHECK_TIMEOUT_MS` | `2500` | Longest wait for the VPN / proxy check before the response is saved without it |
| `GEO_HEADERS` | `vercel` on Vercel, else `none` | Where the country and city come from: Vercel's or Cloudflare's (`cloudflare`) location headers. Leave `none` on a server reached directly, where these headers could be faked |
| `VISIT_TRACKING` | `on` | `off` stops recording visits for the Visitors tab |
| `VISITS_MAX` | `3000` | Visits kept; older ones are deleted automatically |
| `VISIT_LIMIT_PER_HOUR` | `60` | New visits recorded per IP address per hour |
| `STORAGE_LIMIT_MB` | (none) | Total space shown in the dashboard's storage panel. Without it: 250 MB with Upstash Redis (its free plan), or the data files plus the free disk space on a normal server. Set it after upgrading the Upstash plan |

## Security measures

- The admin password is stored only as a salted **scrypt** hash and compared in constant time.
- Admin sessions use random tokens in `HttpOnly`, `SameSite=Strict` cookies (plus `Secure` over HTTPS), with idle and absolute expiry. Changing the password signs out all other sessions.
- **Brute-force protection:** 5 wrong passwords from one IP lock sign-in for 15 minutes.
- Cross-site requests are rejected: JSON-only APIs plus an Origin check.
- A strict Content-Security-Policy (no inline scripts), `X-Frame-Options: DENY`, `nosniff`, and HSTS over HTTPS.
- The admin page is not linked from the survey and carries `noindex`.
- Survey spam protection: per-IP rate limit, a hidden honeypot field, duplicate-email detection, and validation of every field on the server.
- CSV exports neutralise spreadsheet formula injection.
- **Fraud signals** for each response and visit (dashboard only): IP address, VPN / proxy / Tor detection, data-centre networks, a device time zone that differs from the IP's location, automated (headless) browsers, unusually fast answers and repeated IP addresses. Everything the browser sends is checked and trimmed on the server, and search-engine crawlers are not recorded as visitors.

## Deploying

### On Vercel

Vercel's disk is temporary, so on Vercel the app keeps responses, the admin password, sessions and rate limits in **Upstash Redis** (free tier available) instead of `data/`.

1. Import the GitHub repository in Vercel (**Add New → Project**). No build settings are needed: Vercel detects Express, runs `server.js` as a function and serves `public/` from its CDN (`vercel.json` adds security headers to those files; the pages in `views/` are served by the function). The function cannot read files in `public/`, so before each deploy the build command in `vercel.json` copies the AI tool and manufacturer logos that the PDF export draws to `assets/pdf-logos/` (`scripts/pdf-assets.js`); it also records the version and build number (`scripts/build-info.js`).
2. In the project, open **Storage → Upstash (Redis) → Create/Connect** and connect the database to the project. This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. In **Settings → Environment Variables**, add `ADMIN_PASSWORD` (at least 10 characters). It is used the first time someone signs in; change the password later from the dashboard.
4. **Redeploy** (Deployments → ⋯ → Redeploy) so the new variables are used. Every push to `main` then deploys automatically.

Until Redis is connected the survey shows an error when sending and the API answers `503`. If the admin password is lost, run `npm run set-password` locally with `KV_REST_API_URL` and `KV_REST_API_TOKEN` copied from the Vercel project; it signs everyone out. Vercel limits a response to 4.5 MB, so for a very large PDF export, export filtered parts.

### On your own server

1. Run behind **HTTPS** (for example Nginx/Caddy, or a platform such as Render, Railway or Fly.io). Set `SECURE_COOKIES=true` and `TRUST_PROXY=1`.
2. Keep `DATA_DIR` on a **persistent disk** and **back it up**. It holds the doctors' personal data.
3. Set `ADMIN_PASSWORD` (or run `npm run set-password` once on the server).

### Moving the data to another server

1. On the old site, open the dashboard and click **Export data** (Backup & transfer panel). The file `ophthalmology-ai-backup-YYYY-MM-DD.json` holds every response.
2. Deploy the site on the new server (Vercel or your own) and sign in to its dashboard. The admin password is not part of the backup; each server has its own.
3. Click **Import data**, choose the file and pick a mode:
   - **Add new responses only** keeps what is there and skips responses whose id or email already exists.
   - **Replace all current data** makes the site match the file: responses in the file are written over, and, once every part has been imported, responses that are not in the file are deleted. Nothing is deleted if any record in the file is invalid.

Every record is checked with the same rules as a new survey answer; invalid ones are counted and skipped. Large files are sent in parts of up to 500 responses, so an interrupted import can simply be run again. The import also accepts a plain list of responses, such as `data/responses.json` from a normal server. The file contains personal data: store and share it with care.

Backup file format (version 1):

```json
{
  "format": "ophthalmology-ai-survey-backup",
  "version": 1,
  "exportedAt": "2026-12-09T08:00:00.000Z",
  "source": "ophthalmology-ai.vercel.app",
  "count": 1,
  "responses": [{ "id": "…", "createdAt": "…", "lang": "en", "name": "…", "email": "…", "…": "…" }]
}
```

## Versions

The footer shows the version and build number of the running site, for example "Version: 1.7.0 · Build 13".

- **Version** is `version` in `package.json`. Raise it with each release (the last number for fixes, the middle one for new features) and add a line to [CHANGELOG.md](CHANGELOG.md).
- **Build number** is the number of commits since the project began, counted at each deploy, so it needs no editing. Vercel checks out only the latest commits, so `scripts/build-info.js` first fetches the full history and, failing that, asks GitHub for the count. If neither works the build number is left out and the version is shown alone.

## Project structure

```
server.js              Express server, API routes, security headers
src/config.js          Settings (.env)
src/seo.js             Per-language page rendering, title/description, hreflang, link previews, JSON-LD, robots.txt, sitemap.xml
src/store.js           Atomic JSON storage (local server)
src/backup.js          Backup file format and the checks applied to imported records
src/security-info.js   Security details: IP, operating system / browser / device, location, VPN check (proxycheck.io)
src/visits.js          Visits of the survey page for the Visitors tab (local file or Redis) and the IP-check cache
src/build-info.js      Version, build number and last update shown in the footer (from git; scripts/build-info.js stores them at deploy time)
src/auth.js            Password hashing, sessions, rate limiting
src/backend.js         Chooses local files or Redis
src/redis.js           Upstash Redis REST client; src/redis-store.js: the Redis versions of the above (Vercel)
vercel.json            Build command run before each deploy, and security headers for files served by Vercel's CDN
src/export/            CSV, XLSX (built-in writer) and PDF (Arabic shaping & bidi, AI and manufacturer logos)
views/index.html       Survey page
views/admin.html       Admin dashboard
public/js/i18n.js      All texts in English, Arabic and French
public/js/admin-visitors.js, admin-security.js, security-format.js   Visitors tab and the security details in the dashboard
public/js/schema.js    Subspecialties, AI tools, devices, manufacturers, validation (shared by browser and server)
public/js/tool-logos.js Which logo file belongs to each AI tool and manufacturer
public/css/            Styles (dark/light themes, RTL, responsive)
public/img/ai/         AI product logos (trademarks of their owners; sources in NOTICE.txt)
public/img/makers/     Device manufacturer logos (trademarks of their owners; sources in NOTICE.txt)
assets/fonts/          IBM Plex Sans Arabic (SIL Open Font License), used for PDF export
scripts/pdf-assets.js  Copies the logos the PDF export draws out of public/ at each Vercel deploy
public/og-image.jpg    Link-preview image (1200×630) shown by WhatsApp, Messenger, Telegram, LinkedIn, X…
public/favicon.ico, apple-touch-icon.png, site.webmanifest, img/icon-*.png   Browser and phone icons
```

Search engines and link previews: `src/seo.js` writes the page title (`seo.title` in `public/js/i18n.js`), description (`hero.subtitle`), canonical link, `hreflang` alternates, `og:`/`twitter:` tags and schema.org JSON-LD for each language, and serves `/robots.txt` and `/sitemap.xml`. Full addresses come from `SITE_URL`, so set it if the site moves to another domain. The admin page is never indexed. Messaging apps cache previews, so an already-shared link may keep its old preview for a while.

To add or rename a subspecialty, AI tool, device or manufacturer: add its key in `public/js/schema.js` and its label in `public/js/i18n.js` (in all three languages; device and manufacturer names are written once, in English, and shown in English in every language). To give an AI tool or a manufacturer a logo, save it in `public/img/ai/` or `public/img/makers/` (manufacturers: PNG with a transparent background, about 96 px high) and add the key and file name to `AI_TOOL_LOGOS` or `MAKER_LOGOS` in `public/js/tool-logos.js`. Choices without a logo show a neutral icon.

---

## ملخص بالعربية

صفحة استطلاع رأي لأطباء طب وجراحة العيون، تخدم مشروع تطوير نموذج ذكاء اصطناعي متخصص في هذا المجال، ومعها لوحة إدارة محمية بكلمة مرور.

- **التشغيل:** ثبّت Node.js ثم نفّذ `npm install` ثم `npm start`، وافتح `http://localhost:3000` للاستطلاع و`http://localhost:3000/admin` للوحة الإدارة.
- **كلمة مرور الإدارة:** تظهر مرة واحدة في نافذة الأوامر عند أول تشغيل، ويمكن تغييرها بالأمر `npm run set-password` أو من داخل اللوحة.
- **اللغات:** الإنجليزية (الافتراضية) والعربية والفرنسية، ولكل لغة عنوانها: `/` و`/ar` و`/fr`.
- **محركات البحث (SEO):** عنوان ووصف وروابط hreflang وبيانات منظمة لكل لغة، مع `robots.txt` و`sitemap.xml`. للتحقق من ملكية الموقع في Google Search Console أضف المتغير `GOOGLE_SITE_VERIFICATION` في Vercel ثم أعد النشر.
- **المظهر:** داكن (افتراضي) أو فاتح أو حسب النظام.
- **الأسئلة:** تشمل أدوات الذكاء الاصطناعي المستخدمة، وأجهزة الفحص والتحضير في العيادة أو المستشفى (بأسمائها الإنجليزية، ومنها أجهزة رسم الشبكية والفحوصات الكهربية ERG وVEP وEOG)، والشركات المصنّعة لها مع شعار كل شركة (ومنها شركات أجهزة الفحوصات الكهربية: Diagnosys وLKC Technologies وMetrovision وRoland Consult). كل هذه الأسئلة تقبل أكثر من اختيار.
- **قبل الإرسال:** سؤال عن الموافقة على استخدام أول نسخة تجريبية مجاناً وتقديم المقترحات (موافق / غير موافق)، ثم بيان الخصوصية (البيانات سرية، ولا تُستخدم لأغراض تسويقية أو تجارية، وغرضها بحثي وعلمي بحت، وتُسجَّل بيانات تقنية مع كل استبيان مثل عنوان الـ IP ونوع الجهاز والمتصفح والموقع التقريبي للشفافية ولأغراض الأمان ومنع الاحتيال)، ثم مربع الموافقة.
- **التصدير:** CSV وExcel وPDF، مع دعم كامل للنص العربي، ويشمل التصدير النتائج المفلترة بالترتيب الحالي.
- **أسفل الصفحة:** وسائل الاتصال بالمطور، وروابط صفحاته على Facebook وInstagram وThreads وX وLinkedIn بالشعار الرسمي لكل منصة، والموقع الجغرافي (مصر، القاهرة، مصر الجديدة)، واليوم والتاريخ والوقت (بتوقيت القاهرة) لآخر تحديث، ورقم الإصدار ورقم البناء. يُحسب تاريخ آخر تحديث ووقته ورقم البناء (عدد التعديلات منذ بداية المشروع) تلقائياً عند كل نشر. أما رقم الإصدار فيُرفع مع كل إصدار جديد في `package.json`، ويُسجَّل التعديل في [CHANGELOG.md](CHANGELOG.md).
- **بيانات الأمان (في لوحة الإدارة فقط):** مع كل إجابة يُسجَّل عنوان IP، والدولة والإقليم والمدينة، ومزوّد الإنترنت، وهل استُخدم VPN أو بروكسي أو Tor (مع اسم الـ VPN إن عُرف)، ونظام التشغيل وإصداره، ونوع الجهاز (كمبيوتر أو هاتف أو جهاز لوحي) وطرازه إن أتاحه المتصفح، والمتصفح وإصداره، والمدة من فتح الاستبيان حتى إرساله. تُعرض هذه البيانات في لوحة الإدارة فقط، ويذكر بيان الخصوصية في الاستبيان أنها تُسجَّل. لزيادة عدد فحوص VPN اليومية من ١٠٠ إلى ١٠٠٠ أضف المتغير `PROXYCHECK_API_KEY` (مفتاح مجاني من proxycheck.io) في Vercel.
- **تبويب الزوار (غير المسجلين):** كل من فتح صفحة الاستبيان دون إرساله، بنفس بيانات الأمان، ومدة بقائه على الصفحة، ونسبة ما أكمله (لا يُرسَل ما يكتبه)، مع إحصاءات ورسوم بيانية وفلاتر وتصدير CSV وحذف سجل واحد أو كل السجلات. تُحفظ آخر ٣٠٠٠ زيارة فقط.
- **مساحة قاعدة البيانات:** لوحة في صفحة الإدارة تعرض المساحة الإجمالية المخصّصة والمساحة المستهلكة والمتاحة. على Vercel الإجمالي ٢٥٠ ميغابايت (الخطة المجانية لـ Upstash)؛ وعند ترقية الخطة اضبط المتغير `STORAGE_LIMIT_MB` على السعة الجديدة.
- **النسخ الاحتياطي ونقل البيانات:** زر «تصدير البيانات» ينزّل كل الإجابات في ملف JSON واحد، وزر «استيراد البيانات» يحمّل هذا الملف في هذا الموقع أو في أي نسخة أخرى منه (على Vercel أو على خادم عادي)، إما بإضافة الإجابات الجديدة فقط أو باستبدال كل البيانات الحالية. كلمة مرور المشرف ليست ضمن الملف.
- **الحماية:** تشفير كلمة المرور، وقفل الدخول بعد ٥ محاولات خاطئة، وجلسات آمنة، وحماية من الطلبات الخارجية والرسائل المزعجة.
- **عند النشر:** استخدم HTTPS، واحتفظ بنسخة احتياطية من مجلد `data` لأنه يحتوي على بيانات الأطباء.
- **على Vercel:** تُحفظ البيانات في قاعدة Upstash Redis بدلاً من مجلد `data`. اربط القاعدة من تبويب Storage في مشروع Vercel، وأضف المتغير `ADMIN_PASSWORD` (١٠ أحرف على الأقل) ثم أعد النشر. التفاصيل في قسم Deploying أعلاه.
