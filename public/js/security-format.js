// Text for the security details recorded with each response (see src/security-info.js).
// Used by the admin dashboard and by the CSV / Excel / PDF exports; never by the survey page.
import { t, LANGS, normalizeLang } from './i18n.js';

export const hasSecurity = (r) => Boolean(r && r.security && typeof r.security === 'object');

const join = (...parts) => parts.filter(Boolean).join(' ');

/** Country name in the dashboard language, e.g. "Egypt" / "مصر" / "Égypte". */
export function countryName(lang, code) {
  if (!code) return '';
  try {
    return new Intl.DisplayNames([LANGS[normalizeLang(lang)].locale], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
}

/** "Egypt (EG) · Cairo Governorate · Heliopolis" */
export function locationText(lang, s) {
  const l = s?.location || {};
  const country = l.country ? `${countryName(lang, l.country)} (${l.country})` : '';
  return [country, regionName(s), l.city].filter(Boolean).join(' · ');
}

/** Region name; a bare region code from the hosting platform (e.g. "C") is left out when the city is known. */
export function regionName(s) {
  const l = s?.location || {};
  return l.region && !(l.city && /^[A-Z0-9]{1,3}$/.test(l.region)) ? l.region : '';
}

export const osText = (s) => join(s?.os?.name, s?.os?.version);
export const browserText = (s) => join(s?.browser?.name, s?.browser?.version);

/** Model name, or a general name for computers ("Windows PC", "Mac", "Chromebook"). */
export function deviceModel(s) {
  const d = s?.device || {};
  if (d.model) {
    const sameVendor = d.vendor && d.model.toLowerCase().startsWith(d.vendor.toLowerCase());
    return sameVendor ? d.model : join(d.vendor, d.model);
  }
  const os = s?.os?.name;
  if (d.type === 'desktop' && os === 'Windows') return 'Windows PC';
  if (d.type === 'desktop' && os === 'Linux') return 'Linux PC';
  return d.vendor || '';
}

/** "Mobile phone · Samsung SM-S918B" */
export function deviceText(lang, s) {
  const type = s?.device?.type;
  return [type ? t(lang, `devtype.${type}`) : '', deviceModel(s)].filter(Boolean).join(' · ');
}

/** "Hosting · Keminet SHPK (KeminetDataCenter) · AS197706" */
export function networkText(s) {
  const n = s?.network;
  if (!n) return '';
  const org = n.organisation && n.organisation !== n.provider ? ` (${n.organisation})` : '';
  return [n.provider ? `${n.provider}${org}` : '', n.asn, n.type].filter(Boolean).join(' · ');
}

/** The verdict word only: Yes / Likely / No / Unknown. */
export const vpnStatusText = (lang, s) => t(lang, `vpn.${s?.vpn?.status || 'unknown'}`);

/** Reasons behind the verdict: "VPN · Mullvad · risk 50/100", "device time zone differs…". */
export function vpnDetails(lang, s) {
  const v = s?.vpn || {};
  const parts = [];
  if (v.kind) parts.push(t(lang, `vpn.kind.${v.kind}`));
  if (v.provider) parts.push(t(lang, 'vpn.provider', { name: v.provider }));
  if (v.risk !== null && v.risk !== undefined) parts.push(t(lang, 'vpn.risk', { n: v.risk }));
  if (v.tzMismatch) parts.push(t(lang, 'vpn.tzMismatch'));
  if (v.check === 'failed') parts.push(t(lang, 'vpn.checkFailed'));
  if (v.check === 'off') parts.push(t(lang, 'vpn.checkOff'));
  if (v.check === 'skipped') parts.push(t(lang, 'vpn.checkSkipped'));
  return parts;
}

/** "Yes — VPN · Provider: Mullvad · Risk: 50/100" (one line, for exports). */
export function vpnText(lang, s) {
  const details = vpnDetails(lang, s);
  return details.length ? `${vpnStatusText(lang, s)} — ${details.join(' · ')}` : vpnStatusText(lang, s);
}

/** Answers sent faster than this are flagged: the survey cannot really be read and filled in so quickly. */
export const FAST_MS = 60 * 1000;

function unit(lang, n, name) {
  const l = normalizeLang(lang);
  try {
    // Long names in Arabic give the right plural ("٣ دقائق"); short ones elsewhere ("3 min").
    return new Intl.NumberFormat(LANGS[l].locale, { style: 'unit', unit: name, unitDisplay: l === 'ar' ? 'long' : 'short' }).format(n);
  } catch {
    return `${n} ${name}`;
  }
}

/** "4 min 12 s" / "٤ دقائق ١٢ ثانية" ('' when unknown). */
export function durationText(lang, ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const total = Math.round(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const parts = [];
  if (hours) parts.push(unit(lang, hours, 'hour'));
  if (minutes) parts.push(unit(lang, minutes, 'minute'));
  if (!hours && (seconds || !parts.length)) parts.push(unit(lang, seconds, 'second'));
  return parts.join(' ');
}

export const isFast = (s) => Number.isFinite(s?.timing?.durationMs) && s.timing.durationMs < FAST_MS;

/** "4 min 12 s (on screen: 3 min 40 s)" — the on-screen part only when it differs noticeably. */
export function timingText(lang, s) {
  const tm = s?.timing;
  if (!tm || !Number.isFinite(tm.durationMs)) return '';
  const total = durationText(lang, tm.durationMs);
  const showActive = Number.isFinite(tm.activeMs) && tm.durationMs - tm.activeMs >= 5000;
  return showActive ? `${total} (${t(lang, 'sec.durationActive', { d: durationText(lang, tm.activeMs) })})` : total;
}

/** "Africa/Cairo · ar-EG, en · 1920x1080" */
export function clientText(s) {
  const c = s?.client || {};
  return [c.timezone, (c.languages || []).join(', '), c.screen].filter(Boolean).join(' · ');
}
