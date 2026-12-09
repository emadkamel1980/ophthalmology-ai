// Shared UI helpers: language, theme, translations of static markup.
import { LANGS, t as translate, normalizeLang, fmtDayDate } from './i18n.js';
import { ICONS } from './icons.js';

const LANG_KEY = 'oai.lang';
const THEME_KEY = 'oai.theme';
const THEME_COLORS = { dark: '#060B16', light: '#F3F6FA' };

const root = document.documentElement;
let lang = normalizeLang(root.lang);
const listeners = new Set();
const media = window.matchMedia('(prefers-color-scheme: light)');

const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  },
};

export const getLang = () => lang;
export const t = (key, vars) => translate(lang, key, vars);
export const isRtl = () => LANGS[lang].dir === 'rtl';
export function onLangChange(fn) {
  listeners.add(fn);
}

export function applyI18n(scope = document) {
  scope.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  scope.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder));
  });
  scope.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  });
  scope.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const v = t(el.dataset.i18nTitle);
    el.setAttribute('title', v);
    if (!el.hasAttribute('data-i18n-aria')) el.setAttribute('aria-label', v);
  });
  scope.querySelectorAll('time[data-last-updated]').forEach((el) => {
    if (el.dateTime) el.textContent = fmtDayDate(lang, el.dateTime, true);
  });
  if (scope === document && root.dataset.docTitle) document.title = t(root.dataset.docTitle);
}

function syncSegments() {
  document.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  const pref = root.getAttribute('data-theme-pref') || 'dark';
  document.querySelectorAll('[data-theme-pref]').forEach((b) => {
    if (b === root) return;
    b.setAttribute('aria-pressed', String(b.dataset.themePref === pref));
  });
}

// The survey's address for each language (see src/seo.js). The admin page keeps its own address.
const SURVEY_PATHS = { en: '/', ar: '/ar', fr: '/fr' };
const currentPath = () => window.location.pathname.replace(/(.)\/+$/, '$1');
const surveyPathLang = () => Object.keys(SURVEY_PATHS).find((l) => SURVEY_PATHS[l] === currentPath());

/** Keeps the address bar on the shown language's own address, so a copied link opens in that language. */
function syncUrl() {
  if (!surveyPathLang()) return;
  const params = new URLSearchParams(window.location.search);
  params.delete('lang');
  const query = params.toString();
  const url = SURVEY_PATHS[lang] + (query ? `?${query}` : '') + window.location.hash;
  if (url !== window.location.pathname + window.location.search + window.location.hash) {
    history.replaceState(history.state, '', url);
  }
}

export function setLang(next) {
  lang = normalizeLang(next);
  store.set(LANG_KEY, lang);
  root.lang = lang;
  root.dir = LANGS[lang].dir;
  applyI18n();
  syncSegments();
  syncUrl();
  listeners.forEach((fn) => fn(lang));
}

function resolveTheme(pref) {
  return pref === 'system' ? (media.matches ? 'light' : 'dark') : pref;
}

function paintTheme() {
  const pref = root.getAttribute('data-theme-pref') || 'dark';
  const resolved = resolveTheme(pref);
  root.setAttribute('data-theme', resolved);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[resolved]);
}

export function setThemePref(pref) {
  const p = ['dark', 'light', 'system'].includes(pref) ? pref : 'dark';
  store.set(THEME_KEY, p);
  root.setAttribute('data-theme-pref', p);
  paintTheme();
  syncSegments();
}

export function initPrefs() {
  const fromUrl = new URLSearchParams(window.location.search).get('lang');
  if (fromUrl && LANGS[fromUrl]) store.set(LANG_KEY, fromUrl);
  const fromPath = surveyPathLang();
  if (fromPath && fromPath !== 'en') store.set(LANG_KEY, fromPath);
  syncUrl();

  document.querySelectorAll('button[data-lang]').forEach((b) => b.addEventListener('click', () => setLang(b.dataset.lang)));
  document
    .querySelectorAll('button[data-theme-pref]')
    .forEach((b) => b.addEventListener('click', () => setThemePref(b.dataset.themePref)));
  media.addEventListener('change', () => {
    if (root.getAttribute('data-theme-pref') === 'system') paintTheme();
  });

  paintTheme();
  applyI18n();
  syncSegments();
}

/** Small helper to build elements without innerHTML. */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function icon(name, cls = 'icon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of ICONS[name] || []) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
