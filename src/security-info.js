// Security details recorded with each survey response, to help spot fraudulent or automated
// answers: IP address, operating system, device, browser, location and VPN / proxy detection.
// They are shown only in the admin dashboard (and its exports), never on the survey page.
//
// Sources:
//  - IP address: the connection (behind Vercel, the address Vercel reports in X-Forwarded-For);
//  - operating system, browser and device: the User-Agent header, refined by the browser's
//    client hints (exact Windows / macOS / Android version, phone model) sent by the survey page;
//  - location: Vercel's geolocation headers (GEO_HEADERS), completed by the IP check below;
//  - VPN / proxy / Tor: proxycheck.io, which receives the IP address only (IP_CHECK, optional
//    PROXYCHECK_API_KEY), plus a comparison of the device's time zone with the IP's location.
import net from 'node:net';
import { config } from './config.js';

const DEVICE_TYPES = ['desktop', 'mobile', 'tablet', 'tv'];
const VPN_STATUS = ['yes', 'likely', 'no', 'unknown'];
const VPN_KINDS = ['vpn', 'proxy', 'tor', 'hosting'];
const CHECK_STATUS = ['ok', 'failed', 'skipped', 'off'];
const MAX_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // longer than any real visit

/** Plain text without control characters, trimmed and cut to `max` characters ('' when not text). */
const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
const text = (v, max = 80) => str(v, max) || null;
const bool = (v) => (typeof v === 'boolean' ? v : null);
const oneOf = (v, list) => (list.includes(v) ? v : null);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

function validTimeZone(tz) {
  const s = str(tz, 64);
  if (!s) return null;
  try {
    new Intl.DateTimeFormat('en', { timeZone: s });
    return s;
  } catch {
    return null;
  }
}

/** Minutes ahead of UTC in `timeZone` at `date`. */
function utcOffset(timeZone, date = new Date()) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName')?.value;
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name || '');
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

// ---------------------------------------------------------------------------
// IP address
// ---------------------------------------------------------------------------
export function normalizeIp(ip) {
  let s = str(ip, 64);
  if (s.startsWith('::ffff:') && net.isIPv4(s.slice(7))) s = s.slice(7);
  return net.isIP(s) ? s.toLowerCase() : '';
}

const NOT_PUBLIC = new net.BlockList();
for (const [base, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
]) {
  NOT_PUBLIC.addSubnet(base, bits, 'ipv4');
}
NOT_PUBLIC.addAddress('::', 'ipv6');
NOT_PUBLIC.addAddress('::1', 'ipv6');
NOT_PUBLIC.addSubnet('fc00::', 7, 'ipv6');
NOT_PUBLIC.addSubnet('fe80::', 10, 'ipv6');

/** False for local, private and link-local addresses (nothing to look up for those). */
export function isPublicIp(ip) {
  const type = net.isIP(ip);
  if (!type) return false;
  return !NOT_PUBLIC.check(ip, type === 4 ? 'ipv4' : 'ipv6');
}

// ---------------------------------------------------------------------------
// Operating system, browser and device (User-Agent + client hints)
// ---------------------------------------------------------------------------
/** "14.0.0" -> "14", "15.1.0" -> "15.1", "131.0.0.0" -> "131". */
const shortVersion = (v) => (v ? String(v).replace(/(\.0+)+$/, '') : null);

// Phone makers recognised from the model code Android reports.
const VENDORS = [
  [/^(SM-|GT-|SAMSUNG|Galaxy)/i, 'Samsung'],
  [/^Pixel/i, 'Google'],
  [/^(Redmi|POCO|Xiaomi|Mi |MI |M2\d{3})/, 'Xiaomi'],
  [/^2\d{4}[0-9A-Z]{3,6}$/, 'Xiaomi'], // e.g. 23021RAAEG, 2201117TG (Xiaomi, Redmi, POCO)
  [/^CPH\d/, 'OPPO'],
  [/^RMX\d/, 'realme'],
  [/^(vivo|V2\d{3})/i, 'vivo'],
  [/^HUAWEI/i, 'Huawei'],
  [/^HONOR/i, 'Honor'],
  [/^ONEPLUS/i, 'OnePlus'],
  [/^(moto|motorola|XT\d{4})/i, 'Motorola'],
  [/^Nokia/i, 'Nokia'],
  [/^TECNO/i, 'TECNO'],
  [/^Infinix/i, 'Infinix'],
  [/^itel/i, 'itel'],
  [/^Lenovo/i, 'Lenovo'],
  [/^(Xperia|SO-\d)/i, 'Sony'],
  [/^(LM-|LG-)/i, 'LG'],
];

// In-app browsers first (they run inside another browser engine), then browsers built on
// Chrome before Chrome itself, and Safari last.
const BROWSERS = [
  ['Facebook app', /\bFB(?:AN|AV)\b/, /FBAV\/([\d.]+)/],
  ['Instagram app', /Instagram/, /Instagram ([\d.]+)/],
  ['LinkedIn app', /LinkedInApp/, /LinkedInApp\/([\d.]+)/],
  ['TikTok app', /musical_ly|TikTok|BytedanceWebview/, /(?:musical_ly|TikTok)[_/ ]([\d.]+)/],
  ['Snapchat app', /Snapchat/, /Snapchat\/([\d.]+)/],
  ['Microsoft Edge', /Edg(?:e|A|iOS)?\//, /Edg(?:e|A|iOS)?\/([\d.]+)/],
  ['Opera', /(?:OPR|OPiOS|OPT)\//, /(?:OPR|OPiOS|OPT)\/([\d.]+)/],
  ['Samsung Internet', /SamsungBrowser\//, /SamsungBrowser\/([\d.]+)/],
  ['Yandex Browser', /YaBrowser\//, /YaBrowser\/([\d.]+)/],
  ['UC Browser', /UCBrowser\//, /UCBrowser\/([\d.]+)/],
  ['Firefox', /(?:Firefox|FxiOS)\//, /(?:Firefox|FxiOS)\/([\d.]+)/],
  ['Headless Chrome', /HeadlessChrome\//, /HeadlessChrome\/([\d.]+)/],
  ['Chrome', /CriOS\//, /CriOS\/([\d.]+)/],
  ['Android WebView', /; wv\)/, /Chrome\/([\d.]+)/],
  ['Chrome', /Chrome\//, /Chrome\/([\d.]+)/],
  ['Safari', /Version\/[\d.]+.*Safari/, /Version\/([\d.]+)/],
];
const BRAND_NAMES = { 'Google Chrome': 'Chrome', HeadlessChrome: 'Headless Chrome' };
// Browsers driven by a program (test and scraping tools) rather than a person.
const AUTOMATION_UA = /HeadlessChrome|PhantomJS|Puppeteer|Playwright|Selenium|Cypress/i;

/** Browser name from the client hints brand list ("Brave", "Microsoft Edge", "Opera", …). */
function brandFromHints(brands) {
  const real = (brands || []).filter((b) => b.brand && !/not.?a.?brand|chromium/i.test(b.brand));
  const pick = real.find((b) => b.brand !== 'Google Chrome') || real[0];
  return pick ? { name: BRAND_NAMES[pick.brand] || pick.brand, version: pick.version || null } : null;
}

/**
 * Operating system, browser and device from a User-Agent string and the browser's client hints
 * ({ platform, platformVersion, model, mobile, brands, touch }).
 */
export function parseAgent(uaRaw, hints = {}) {
  const ua = str(uaRaw, 512);
  const pv = /^[\d.]+$/.test(hints.platformVersion || '') ? hints.platformVersion : '';
  const pvMajor = pv ? Number(pv.split('.')[0]) : NaN;
  const touch = Number(hints.touch) > 1;
  let m;

  // Operating system
  let os = { name: null, version: null };
  if ((m = /Windows NT (\d+\.\d+)/.exec(ua))) {
    const old = { '6.3': '8.1', '6.2': '8', '6.1': '7', '6.0': 'Vista', '5.1': 'XP' };
    // Windows 10 and 11 both report "NT 10.0"; the platform version tells them apart (13+ = 11).
    const v10 = pv ? (pvMajor >= 13 ? '11' : '10') : '10 / 11';
    os = { name: 'Windows', version: m[1] === '10.0' ? v10 : old[m[1]] || m[1] };
  } else if ((m = /(iPhone|iPad|iPod)[^)]*? OS (\d+(?:_\d+)*)/.exec(ua))) {
    let version = m[2].replace(/_/g, '.');
    // Since Safari 26 the system version in the User-Agent stays at 18.x; Safari's own version follows iOS.
    const safari = /Version\/(\d+(?:\.\d+)*)/.exec(ua);
    if (safari && Number(safari[1].split('.')[0]) >= 26 && Number(version.split('.')[0]) < 26) version = safari[1];
    os = { name: m[1] === 'iPad' ? 'iPadOS' : 'iOS', version };
  } else if (/Android/.test(ua) || hints.platform === 'Android') {
    m = /Android (\d+(?:\.\d+)*)/.exec(ua);
    // Chrome reports "Android 10; K" for every phone; the client hints carry the real version.
    const frozen = /Android 10; K\)/.test(ua);
    os = { name: 'Android', version: pv ? shortVersion(pv) : frozen ? null : m?.[1] || null };
  } else if (/CrOS/.test(ua)) {
    os = { name: 'ChromeOS', version: pv ? shortVersion(pv) : null };
  } else if (/Macintosh|Mac OS X/.test(ua)) {
    m = /Mac OS X (\d+(?:[_.]\d+)*)/.exec(ua);
    let version = m ? m[1].replace(/_/g, '.') : null;
    if (version && /^10\.15(\.7)?$/.test(version)) version = null; // the same in every recent browser
    if (pv) version = shortVersion(pv);
    if (touch) {
      // An iPad asking for the desktop version of the site.
      const safari = /Version\/(\d+(?:\.\d+)*)/.exec(ua);
      os = { name: 'iPadOS', version: safari ? safari[1] : null };
    } else os = { name: 'macOS', version };
  } else if (/Linux/.test(ua)) {
    os = { name: 'Linux', version: null };
  } else if (hints.platform) {
    os = { name: str(hints.platform, 32), version: pv ? shortVersion(pv) : null };
  }

  // Browser
  let browser = { name: null, version: null };
  const inApp = BROWSERS.slice(0, 5).find(([, test]) => test.test(ua));
  const hinted = brandFromHints(hints.brands);
  if (inApp) {
    browser = { name: inApp[0], version: inApp[2].exec(ua)?.[1] || null };
  } else if (hinted && !/; wv\)/.test(ua)) {
    browser = hinted;
  } else {
    const found = BROWSERS.find(([, test]) => test.test(ua));
    if (found) browser = { name: found[0], version: shortVersion(found[2].exec(ua)?.[1]) };
  }

  // Device
  let type = null;
  if (hints.mobile === true) type = 'mobile';
  else if (/iPad/.test(ua) || os.name === 'iPadOS') type = 'tablet';
  else if (/iPhone|iPod/.test(ua)) type = 'mobile';
  else if (/SmartTV|SMART-TV|Tizen.*TV|Web0S|webOS.*TV|AppleTV|CrKey|\bAFT\w+/.test(ua)) type = 'tv';
  else if (/Android/.test(ua)) type = /Mobile/.test(ua) ? 'mobile' : 'tablet';
  else if (/Mobi|Windows Phone|KAIOS/i.test(ua)) type = 'mobile';
  else if (/Tablet|PlayBook|Silk/.test(ua)) type = 'tablet';
  else if (os.name || browser.name) type = 'desktop'; // not set for unknown programs (scripts, bots)

  let vendor = null;
  let model = null;
  // Facebook and Instagram add the exact Apple model id (e.g. "iPhone15,3") to their User-Agent.
  const appleId = /\b((?:iPhone|iPad)\d+,\d+)\b/.exec(ua)?.[1];
  if (/iPhone|iPod/.test(ua)) [vendor, model] = ['Apple', appleId || (/iPod/.test(ua) ? 'iPod' : 'iPhone')];
  else if (os.name === 'iPadOS') [vendor, model] = ['Apple', appleId || 'iPad'];
  else if (os.name === 'macOS') [vendor, model] = ['Apple', 'Mac'];
  else if (os.name === 'Android') {
    m = /Android [\d.]+; (?:[a-z]{2}[-_][a-z]{2}; )?([^;)]+?)(?: Build\/[^;)]*)?(?:;|\))/i.exec(ua);
    const fromUa = m && !/^(K|Mobile|Tablet|wv|U)$/i.test(m[1].trim()) ? m[1].trim() : '';
    model = str(hints.model, 64) || fromUa || null;
    if (model) vendor = VENDORS.find(([re]) => re.test(model))?.[1] || null;
  } else if (os.name === 'ChromeOS') model = 'Chromebook';

  return { os, browser, device: { type, vendor, model } };
}

// ---------------------------------------------------------------------------
// Details sent by the survey page (time zone, languages, screen, client hints)
// ---------------------------------------------------------------------------
export function sanitizeClient(raw) {
  const c = obj(raw);
  const h = obj(c.hints);
  const languages = (Array.isArray(c.languages) ? c.languages : [])
    .map((l) => str(l, 35))
    .filter((l) => /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(l))
    .slice(0, 5);
  const screen = str(c.screen, 16);
  const touch = typeof c.touch === 'number' ? c.touch : NaN;
  return {
    automated: bool(c.automated),
    timezone: validTimeZone(c.timezone),
    languages,
    screen: /^\d{2,5}x\d{2,5}$/.test(screen) ? screen : null,
    touch: Number.isInteger(touch) && touch >= 0 && touch <= 32 ? touch : null,
    hints: {
      platform: text(h.platform, 32),
      platformVersion: /^[\d.]{1,20}$/.test(str(h.platformVersion, 20)) ? h.platformVersion : null,
      model: text(h.model, 64),
      mobile: bool(h.mobile),
      brands: (Array.isArray(h.brands) ? h.brands : [])
        .slice(0, 8)
        .map((b) => ({ brand: str(obj(b).brand, 48), version: str(obj(b).version, 32) }))
        .filter((b) => b.brand && /^[\d.]*$/.test(b.version)),
    },
  };
}

/**
 * Time from opening the survey page to sending it (durationMs) and the part of it with the page
 * on screen (activeMs), as measured by the survey page. Very short times suggest automated answers.
 */
export function sanitizeTiming(raw) {
  const t = obj(raw);
  const ms = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
  const durationMs = ms(t.durationMs, MAX_DURATION_MS);
  let activeMs = ms(t.activeMs, MAX_DURATION_MS);
  if (durationMs !== null && activeMs !== null) activeMs = Math.min(activeMs, durationMs);
  return durationMs === null && activeMs === null ? null : { durationMs, activeMs };
}

// ---------------------------------------------------------------------------
// Location from the hosting platform's headers
// ---------------------------------------------------------------------------
function headerGeo(req) {
  const get = (name) => str(req.get(name) || '', 120);
  const decode = (v) => {
    try {
      return decodeURIComponent(v);
    } catch {
      return v;
    }
  };
  if (config.geoHeaders === 'vercel') {
    return {
      country: get('x-vercel-ip-country'),
      region: get('x-vercel-ip-country-region'),
      city: decode(get('x-vercel-ip-city')),
      timezone: validTimeZone(get('x-vercel-ip-timezone')),
    };
  }
  if (config.geoHeaders === 'cloudflare') {
    return { country: get('cf-ipcountry'), region: get('cf-region'), city: get('cf-ipcity'), timezone: validTimeZone(get('cf-timezone')) };
  }
  return {};
}

// ---------------------------------------------------------------------------
// VPN / proxy / Tor check (proxycheck.io, v3 API)
// ---------------------------------------------------------------------------
/**
 * Looks the IP address up on proxycheck.io. Only the address is sent. Resolves to
 * { status: 'ok', network, location, detections, operator } or { status: 'failed' | 'skipped' | 'off' }.
 */
export async function checkIp(ip, cache = null) {
  if (!config.ipCheck) return { status: 'off' };
  if (!isPublicIp(ip)) return { status: 'skipped' };
  if (cache) {
    const cached = await cache.get(ip).catch(() => null);
    if (cached?.status === 'ok') return cached;
  }
  const result = await lookupIp(ip);
  if (cache && result.status === 'ok') await cache.set(ip, result).catch(() => {});
  return result;
}

async function lookupIp(ip) {
  const url = new URL(`https://proxycheck.io/v3/${encodeURIComponent(ip)}`);
  if (config.proxycheckKey) url.searchParams.set('key', config.proxycheckKey);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(config.ipCheckTimeoutMs) });
    const data = await res.json();
    if (!['ok', 'warning'].includes(data?.status)) {
      console.warn(`IP check: proxycheck.io answered "${str(data?.status, 20)}" ${str(data?.message, 160)}`);
      return { status: 'failed' };
    }
    const entry = data[ip] || Object.values(data).find((v) => v && typeof v === 'object' && v.detections);
    if (!entry) return { status: 'failed' };
    const d = obj(entry.detections);
    const n = obj(entry.network);
    const l = obj(entry.location);
    return {
      status: 'ok',
      network: { provider: text(n.provider), organisation: text(n.organisation), asn: text(n.asn, 16), type: text(n.type, 24) },
      location: { country: text(l.country_code, 2), region: text(l.region_name), city: text(l.city_name), timezone: validTimeZone(l.timezone) },
      detections: {
        vpn: d.vpn === true,
        proxy: d.proxy === true,
        tor: d.tor === true,
        hosting: d.hosting === true,
        anonymous: d.anonymous === true,
        risk: Number.isFinite(d.risk) ? d.risk : null,
      },
      operator: text(obj(entry.operator).name, 64),
    };
  } catch (err) {
    console.warn(`IP check: proxycheck.io could not be reached (${err.name === 'TimeoutError' ? 'timed out' : err.message})`);
    return { status: 'failed' };
  }
}

/**
 * yes: the IP check found a VPN, proxy or Tor exit;
 * likely: a data-center network, an anonymising network, or a device time zone that differs from the IP's location;
 * no: the IP check found nothing and the time zones agree; unknown: no way to tell.
 */
function vpnVerdict(check, ipTimeZone, deviceTimeZone, tor) {
  const now = new Date();
  const tzMismatch = ipTimeZone && deviceTimeZone ? utcOffset(ipTimeZone, now) !== utcOffset(deviceTimeZone, now) : null;
  if (check.status === 'ok') {
    const d = check.detections;
    const kind = d.tor ? 'tor' : d.vpn ? 'vpn' : d.proxy ? 'proxy' : d.hosting ? 'hosting' : null;
    const status = d.tor || d.vpn || d.proxy ? 'yes' : d.hosting || d.anonymous || tzMismatch ? 'likely' : 'no';
    return { status, kind, provider: check.operator, risk: d.risk, tzMismatch, check: 'ok' };
  }
  if (tor) return { status: 'yes', kind: 'tor', provider: null, risk: null, tzMismatch, check: check.status };
  return { status: tzMismatch ? 'likely' : 'unknown', kind: null, provider: null, risk: null, tzMismatch, check: check.status };
}

/** Keeps only well-formed values (also used for records read from a backup file). */
export function sanitizeSecurity(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const os = obj(raw.os);
  const browser = obj(raw.browser);
  const device = obj(raw.device);
  const loc = obj(raw.location);
  const net_ = raw.network && typeof raw.network === 'object' ? raw.network : null;
  const vpn = obj(raw.vpn);
  const country = str(loc.country, 8).toUpperCase();
  const asn = str(net_?.asn, 16);
  const risk = vpn.risk === null || vpn.risk === undefined || vpn.risk === '' ? NaN : Number(vpn.risk);
  const checkedAt = new Date(raw.checkedAt);
  return {
    ip: normalizeIp(raw.ip) || null,
    automated: bool(raw.automated),
    userAgent: text(raw.userAgent, 512),
    os: { name: text(os.name, 40), version: text(os.version, 40) },
    browser: { name: text(browser.name, 48), version: text(browser.version, 40) },
    device: { type: oneOf(device.type, DEVICE_TYPES), vendor: text(device.vendor, 40), model: text(device.model, 64) },
    location: {
      country: /^[A-Z]{2}$/.test(country) ? country : null,
      region: text(loc.region),
      city: text(loc.city),
      timezone: validTimeZone(loc.timezone),
    },
    network: net_
      ? { provider: text(net_.provider), organisation: text(net_.organisation), asn: /^AS\d+$/i.test(asn) ? asn.toUpperCase() : null, type: text(net_.type, 24) }
      : null,
    vpn: {
      status: oneOf(vpn.status, VPN_STATUS) || 'unknown',
      kind: oneOf(vpn.kind, VPN_KINDS),
      provider: text(vpn.provider, 64),
      risk: Number.isInteger(risk) && risk >= 0 && risk <= 100 ? risk : null,
      tzMismatch: bool(vpn.tzMismatch),
      check: oneOf(vpn.check, CHECK_STATUS),
    },
    client: sanitizeClient(raw.client),
    timing: sanitizeTiming(raw.timing),
    checkedAt: Number.isNaN(checkedAt.getTime()) ? null : checkedAt.toISOString(),
  };
}

/** Everything recorded for one survey submission. `rawClient` is what the survey page sent. */
export async function collectSecurity(req, rawClient, { cache = null } = {}) {
  const ip = normalizeIp(req.ip || req.socket?.remoteAddress);
  const userAgent = str(req.get('user-agent') || '', 512);
  const client = sanitizeClient(rawClient);
  // Hints every Chromium browser sends by itself, for when the page could not read the full set.
  if (!client.hints.platform) client.hints.platform = text((req.get('sec-ch-ua-platform') || '').replace(/"/g, ''), 32);
  if (client.hints.mobile === null && req.get('sec-ch-ua-mobile')) client.hints.mobile = req.get('sec-ch-ua-mobile') === '?1';

  const agent = parseAgent(userAgent, { ...client.hints, touch: client.touch });
  const head = headerGeo(req);
  const check = await checkIp(ip, cache);
  const found = check.location || {};
  const headCountry = /^[A-Z]{2}$/i.test(head.country || '') ? head.country.toUpperCase() : null;
  // One source per record: the platform's headers when present; the IP check fills the gaps only
  // when both place the address in the same country (its region is a name, Vercel's a code).
  const same = !headCountry || !found.country || found.country === headCountry;
  const location = headCountry
    ? {
        country: headCountry,
        region: (same && found.region) || head.region || null,
        city: head.city || (same && found.city) || null,
        timezone: head.timezone || (same && found.timezone) || null,
      }
    : { country: found.country || null, region: found.region || null, city: found.city || null, timezone: found.timezone || null };
  // Cloudflare marks Tor exits with the country code "T1".
  const tor = head.country === 'T1';
  const automated = client.automated === true || AUTOMATION_UA.test(userAgent) ? true : client.automated;
  return sanitizeSecurity({
    ip,
    automated,
    userAgent,
    ...agent,
    location,
    network: check.network || null,
    vpn: vpnVerdict(check, location.timezone, client.timezone, tor),
    client,
    timing: obj(rawClient),
    checkedAt: new Date().toISOString(),
  });
}
