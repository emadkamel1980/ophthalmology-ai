// Security details in the admin dashboard (IP address, device, browser, location, VPN, time
// taken), shared by the Responses and Visitors tabs. `s` is a record's `security` object.
import { t, getLang, h, icon } from './ui.js';
import { fmtNum } from './i18n.js';
import {
  countryName,
  locationText,
  osText,
  browserText,
  deviceModel,
  networkText,
  vpnDetails,
  clientText,
  durationText,
  timingText,
  isFast,
  FAST_MS,
} from './security-format.js';

export const DEVICE_ICONS = { desktop: 'monitor', mobile: 'smartphone', tablet: 'tablet', tv: 'tv' };

export function copyButton(value) {
  const btn = h('button', { type: 'button', class: 'btn btn-ghost' }, icon('copy'), h('span', { text: t('detail.copy') }));
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = h('textarea', { class: 'sr-only' });
      ta.value = value;
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    btn.lastChild.textContent = t('detail.copied');
    setTimeout(() => (btn.lastChild.textContent = t('detail.copy')), 1500);
  });
  return btn;
}

/** Words the search boxes find (IP, country, system, browser, VPN…). */
export function securityWords(s) {
  if (!s) return [];
  const lang = getLang();
  const v = s.vpn || {};
  return [
    s.ip,
    s.location?.country,
    locationText(lang, s),
    osText(s),
    browserText(s),
    deviceModel(s),
    s.device?.type ? t(`devtype.${s.device.type}`) : '',
    networkText(s),
    v.status === 'yes' || v.status === 'likely' ? ['VPN', v.kind ? t(`vpn.kind.${v.kind}`) : '', v.provider].join(' ') : '',
    s.automated ? t('sec.automated') : '',
  ];
}

/** True when a VPN, proxy or Tor was found or is likely. */
export const vpnSuspected = (s) => s?.vpn?.status === 'yes' || s?.vpn?.status === 'likely';

export const badge = (cls, iconName, text, title) =>
  h('span', { class: `sec-badge ${cls}`, title }, iconName ? icon(iconName) : null, h('span', { text }));

/** In tables: "VPN · Mullvad", "Possible VPN" or "No VPN". In details: Yes / Likely / No / Unknown. */
export function vpnBadge(s, compact = false) {
  const v = s.vpn || {};
  if (v.status === 'yes') {
    const kind = v.kind ? t(`vpn.kind.${v.kind}`) : 'VPN';
    return badge('is-bad', 'alert', compact ? [kind, v.provider].filter(Boolean).join(' · ') : t('vpn.yes'));
  }
  if (v.status === 'likely') return badge('is-warn', 'alert', compact ? t('vpn.badgeLikely') : t('vpn.likely'));
  if (v.status === 'no') return badge('is-ok', null, compact ? t('vpn.none') : t('vpn.no'));
  return compact ? null : badge('', null, t('vpn.unknown'));
}

export function durationBadge(s) {
  const ms = s.timing?.durationMs;
  if (!Number.isFinite(ms)) return null;
  const lang = getLang();
  return isFast(s)
    ? badge('is-warn', 'clock', durationText(lang, ms), t('sec.fast', { d: durationText(lang, FAST_MS) }))
    : badge('', 'clock', durationText(lang, ms), t('sec.duration'));
}

const deviceIcon = (type) =>
  h('span', { class: 'sec-ico', role: 'img', title: t(`devtype.${type}`), 'aria-label': t(`devtype.${type}`) }, icon(DEVICE_ICONS[type]));

/** Table cell: country + IP, device type + system + browser, VPN / automation / time badges. */
export function securityCell(s) {
  if (!s) return h('span', { class: 'muted', text: '—' });
  const lang = getLang();
  const type = s.device?.type;
  const country = s.location?.country;
  const system = [osText(s), s.browser?.name].filter(Boolean).join(' · ');
  return h(
    'div',
    { class: 'sec-cell' },
    country || s.ip
      ? h(
          'div',
          { class: 'sec-line' },
          country ? h('span', { class: 'cc-pill', title: countryName(lang, country), text: country }) : null,
          s.ip ? h('bdi', { class: 'sec-ip', dir: 'ltr', text: s.ip }) : null,
        )
      : null,
    type || system
      ? h('div', { class: 'sec-line muted' }, type ? deviceIcon(type) : null, h('span', { text: system || t(`devtype.${type}`) }))
      : null,
    h('div', { class: 'sec-line' }, s.automated ? badge('is-bad', 'alert', t('sec.automated')) : null, vpnBadge(s, true), durationBadge(s)),
  );
}

/** A warning line with an optional button, e.g. "Other responses from this IP address: 2  [Show them]". */
export function warnLine(text, buttonText = null, onClick = null) {
  const btn = buttonText ? h('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: buttonText }) : null;
  if (btn) btn.addEventListener('click', onClick);
  return h('div', { class: 'sec-warn' }, icon('alert'), h('span', { text }), btn);
}

/**
 * "Security & device information" section of a details window.
 * `ipNotes`: extra lines under the IP address (same-IP warnings); `note` and `durationLabel`
 * adapt the wording for visits.
 */
export function securitySection(s, { ipNotes = [], note = 'sec.note', durationLabel = 'sec.duration' } = {}) {
  const lang = getLang();
  const head = h('div', { class: 'detail-section-head' }, icon('shield'), h('h3', { text: t('sec.title') }));
  if (!s) return h('section', { class: 'detail-section' }, head, h('p', { class: 'muted small', text: t('sec.none') }));
  const row = (label, ...value) => [h('dt', { text: t(label) }), h('dd', {}, ...value)];
  const dash = (v) => v || '—';
  const type = s.device?.type;
  const details = vpnDetails(lang, s);
  const timing = timingText(lang, s);

  return h(
    'section',
    { class: 'detail-section' },
    head,
    h('p', { class: 'muted small', text: t(note) }),
    s.automated ? warnLine(t('sec.automatedNote')) : null,
    h(
      'dl',
      { class: 'detail-grid' },
      row(
        'sec.ip',
        s.ip
          ? h('div', { class: 'contact-line' }, h('span', { dir: 'ltr', class: 'ltr', text: s.ip }), h('span', { class: 'actions' }, copyButton(s.ip)))
          : '—',
        ...ipNotes,
      ),
      row('sec.location', dash(locationText(lang, s))),
      row('sec.network', h('bdi', { text: dash(networkText(s)) })),
      row('sec.vpn', h('div', { class: 'sec-flex' }, vpnBadge(s), details.length ? h('span', { class: 'muted', text: details.join(' · ') }) : null)),
      row(
        durationLabel,
        timing
          ? h(
              'div',
              { class: 'sec-flex' },
              h('span', { text: timing }),
              isFast(s) ? badge('is-warn', 'alert', t('sec.fast', { d: durationText(lang, FAST_MS) })) : null,
            )
          : '—',
      ),
      row('sec.deviceType', type ? h('div', { class: 'sec-flex' }, icon(DEVICE_ICONS[type]), h('span', { text: t(`devtype.${type}`) })) : '—'),
      row('sec.device', h('bdi', { text: dash(deviceModel(s)) })),
      row('sec.os', h('bdi', { text: dash(osText(s)) })),
      row('sec.browser', h('bdi', { text: dash(browserText(s)) })),
      row('sec.client', h('span', { dir: 'ltr', class: 'ltr', text: dash(clientText(s)) })),
      row('sec.ua', s.userAgent ? h('code', { class: 'sec-ua', dir: 'ltr', text: s.userAgent }) : '—'),
    ),
  );
}

/** Middle value (robust against a few very long visits); null for an empty list. */
export function median(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export const num = (v) => fmtNum(getLang(), v);
