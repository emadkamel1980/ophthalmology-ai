// Search-engine and link-preview markup for the survey page.
// Each language has its own address (/ for English, /ar, /fr) and is rendered on the server, so search engines
// and link-preview bots (which run no JavaScript) see the page's real text, title and description in that language.
import { LANGS, t, fmtDayDate } from '../public/js/i18n.js';

/** Public address of the site; set SITE_URL if it moves to another domain. */
export const SITE_URL = (process.env.SITE_URL || 'https://ophthalmology-ai.vercel.app').replace(/\/+$/, '');
export const PAGE_LANGS = Object.keys(LANGS); // en, ar, fr
export const langPath = (lang) => (lang === 'en' ? '/' : `/${lang}`);
const pageUrl = (lang) => SITE_URL + langPath(lang);

const OG_LOCALE = { en: 'en_US', ar: 'ar_AR', fr: 'fr_FR' };

// The developer's public profiles (also linked in the page footer) and the site's location.
const DEVELOPER_PROFILES = [
  'https://www.facebook.com/eng.emadkamel/',
  'https://www.instagram.com/eng.emadkamel/',
  'https://www.threads.com/@eng.emadkamel',
  'https://x.com/3omdasystems',
  'https://www.linkedin.com/in/emadkamel1980/',
];
const ADDRESS = { '@type': 'PostalAddress', addressLocality: 'Heliopolis', addressRegion: 'Cairo', addressCountry: 'EG' };
const OG_IMAGE = `${SITE_URL}/og-image.jpg`;

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function structuredData(lang, build = {}) {
  const { updatedAt, version } = build;
  const url = pageUrl(lang);
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        url: `${SITE_URL}/`,
        name: 'Ophthalmology AI',
        alternateName: PAGE_LANGS.map((l) => t(l, 'app.docTitle')),
        inLanguage: PAGE_LANGS,
      },
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: t(lang, 'seo.title'),
        headline: t(lang, 'hero.title'),
        description: t(lang, 'hero.subtitle'),
        inLanguage: lang,
        isPartOf: { '@id': `${SITE_URL}/#website` },
        mainEntity: { '@id': `${SITE_URL}/#project` },
        primaryImageOfPage: { '@type': 'ImageObject', url: OG_IMAGE, width: 1200, height: 630 },
        audience: { '@type': 'MedicalAudience', audienceType: 'Clinician', name: t(lang, 'seo.audience') },
        about: [
          { '@type': 'Thing', name: 'Ophthalmology', sameAs: 'https://en.wikipedia.org/wiki/Ophthalmology' },
          { '@type': 'Thing', name: 'Eye surgery', sameAs: 'https://en.wikipedia.org/wiki/Eye_surgery' },
          {
            '@type': 'Thing',
            name: 'Artificial intelligence in healthcare',
            sameAs: 'https://en.wikipedia.org/wiki/Artificial_intelligence_in_healthcare',
          },
        ],
        creator: { '@id': `${SITE_URL}/#developer` },
        ...(updatedAt ? { dateModified: updatedAt } : {}),
        ...(version ? { version } : {}),
      },
      {
        '@type': 'Person',
        '@id': `${SITE_URL}/#developer`,
        name: t(lang, 'footer.devName'),
        sameAs: DEVELOPER_PROFILES,
        address: ADDRESS,
      },
      {
        '@type': 'ResearchProject',
        '@id': `${SITE_URL}/#project`,
        name: t(lang, 'app.name'),
        description: t(lang, 'hero.subtitle'),
        url: `${SITE_URL}/`,
        address: ADDRESS,
      },
    ],
  };
  // "<" is escaped so the JSON can never close the script element early.
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

/** The <head> tags that describe the page to search engines and link previews. */
export function headTags(lang, build = {}) {
  const url = pageUrl(lang);
  const title = t(lang, 'seo.title');
  const ogTitle = t(lang, 'hero.title');
  const desc = t(lang, 'hero.subtitle');
  const imageAlt = `${ogTitle} — Ophthalmology AI`;
  const tags = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}" />`,
    `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />`,
    `<link rel="canonical" href="${url}" />`,
    ...PAGE_LANGS.map((l) => `<link rel="alternate" hreflang="${l}" href="${pageUrl(l)}" />`),
    `<link rel="alternate" hreflang="x-default" href="${pageUrl('en')}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(t(lang, 'app.docTitle'))}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:title" content="${esc(ogTitle)}" />`,
    `<meta property="og:description" content="${esc(desc)}" />`,
    `<meta property="og:image" content="${OG_IMAGE}" />`,
    `<meta property="og:image:secure_url" content="${OG_IMAGE}" />`,
    `<meta property="og:image:type" content="image/jpeg" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(imageAlt)}" />`,
    `<meta property="og:locale" content="${OG_LOCALE[lang]}" />`,
    ...PAGE_LANGS.filter((l) => l !== lang).map((l) => `<meta property="og:locale:alternate" content="${OG_LOCALE[l]}" />`),
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(ogTitle)}" />`,
    `<meta name="twitter:description" content="${esc(desc)}" />`,
    `<meta name="twitter:image" content="${OG_IMAGE}" />`,
    `<meta name="twitter:image:alt" content="${esc(imageAlt)}" />`,
    `<meta name="geo.region" content="EG-C" />`,
    `<meta name="geo.placename" content="Heliopolis, Cairo, Egypt" />`,
  ];
  // Ownership checks for Google Search Console and Bing Webmaster Tools, set from the hosting dashboard.
  if (process.env.GOOGLE_SITE_VERIFICATION) {
    tags.push(`<meta name="google-site-verification" content="${esc(process.env.GOOGLE_SITE_VERIFICATION.trim())}" />`);
  }
  if (process.env.BING_SITE_VERIFICATION) {
    tags.push(`<meta name="msvalidate.01" content="${esc(process.env.BING_SITE_VERIFICATION.trim())}" />`);
  }
  // The Arabic page needs the Arabic font subset at once; the Latin one is preloaded by the template.
  if (lang === 'ar') {
    tags.push('<link rel="preload" href="/fonts/ibm-plex-sans-arabic-arabic-400-normal.woff2" as="font" type="font/woff2" crossorigin />');
  }
  tags.push(`<script type="application/ld+json">${structuredData(lang, build)}</script>`);
  return tags.join('\n    ');
}

function setAttr(tag, name, value) {
  const re = new RegExp(`(\\s${name}=")[^"]*(")`);
  if (re.test(tag)) return tag.replace(re, `$1${esc(value)}$2`);
  return tag.replace(/\s*\/?>$/, (end) => ` ${name}="${esc(value)}"${end}`);
}

/** Translates the static markup the same way the browser does (see applyI18n in public/js/ui.js). */
function translateMarkup(html, lang) {
  return html
    .replace(
      /<([a-zA-Z][\w-]*)(\s(?:[^>]*?\s)?data-i18n="([^"]+)"[^>]*)>([^<]*)<\/\1>/g,
      (m, tag, attrs, key) => `<${tag}${attrs}>${esc(t(lang, key))}</${tag}>`,
    )
    .replace(/<[a-zA-Z][^>]*\sdata-i18n-(?:placeholder|aria|title)="[^"]*"[^>]*>/g, (tag) => {
      const key = (attr) => (tag.match(new RegExp(`\\sdata-i18n-${attr}="([^"]+)"`)) || [])[1];
      let out = tag;
      if (key('placeholder')) out = setAttr(out, 'placeholder', t(lang, key('placeholder')));
      if (key('aria')) out = setAttr(out, 'aria-label', t(lang, key('aria')));
      if (key('title')) {
        out = setAttr(out, 'title', t(lang, key('title')));
        if (!key('aria')) out = setAttr(out, 'aria-label', t(lang, key('title')));
      }
      return out;
    });
}

const hide = (html, id) => html.replace(`id="${id}"`, `id="${id}" hidden`);

/**
 * The footer's build details: date and time of the last update, version and build number.
 * A part whose value is unknown is hidden.
 */
function fillBuildInfo(html, lang, { updatedAt, version, build, commit } = {}) {
  if (updatedAt) {
    html = html.replace(
      '<time class="dev-updated" datetime="" data-last-updated></time>',
      `<time class="dev-updated" datetime="${updatedAt}" data-last-updated>${esc(fmtDayDate(lang, updatedAt, true))}</time>`,
    );
  } else html = hide(html, 'last-updated-row');
  if (!version) return hide(html, 'build-row');
  html = html.replace(
    '<strong class="dev-version" dir="ltr" data-build-version></strong>',
    `<strong class="dev-version" dir="ltr" data-build-version${commit ? ` title="commit ${commit.slice(0, 7)}"` : ''}>${esc(version)}</strong>`,
  );
  if (!build) return hide(html, 'build-number');
  return html.replace('<strong dir="ltr" data-build-number></strong>', `<strong dir="ltr" data-build-number>${build}</strong>`);
}

/**
 * The full survey page for one language, from the views/index.html template.
 * `build`: { version, build, commit, updatedAt } from src/build-info.js.
 */
export function renderSurveyPage(template, lang, { build = {} } = {}) {
  let html = template.replace('<!-- seo -->', headTags(lang, build));
  html = html.replace(/<html lang="[^"]*" dir="[^"]*"/, `<html lang="${lang}" dir="${LANGS[lang].dir}"`);
  html = fillBuildInfo(html, lang, build);
  return lang === 'en' ? html : translateMarkup(html, lang);
}

export function robotsTxt() {
  return ['User-agent: *', 'Allow: /', 'Disallow: /api/', '', `Sitemap: ${SITE_URL}/sitemap.xml`, ''].join('\n');
}

export function sitemapXml(updatedAt = null) {
  const alternates = [
    ...PAGE_LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${pageUrl(l)}"/>`),
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${pageUrl('en')}"/>`,
  ].join('\n');
  const lastmod = updatedAt ? `\n    <lastmod>${updatedAt.slice(0, 10)}</lastmod>` : '';
  const urls = PAGE_LANGS.map(
    (l) => `  <url>\n    <loc>${pageUrl(l)}</loc>${lastmod}\n${alternates}\n    <changefreq>monthly</changefreq>\n    <priority>${l === 'en' ? '1.0' : '0.9'}</priority>\n  </url>`,
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls}
</urlset>
`;
}
