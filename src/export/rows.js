import { t, fmtDate, LANGS } from '../../public/js/i18n.js';
import { MULTI_FIELDS, BETA_OPTIONS } from '../../public/js/schema.js';
import {
  hasSecurity,
  countryName,
  locationText,
  regionName,
  osText,
  browserText,
  deviceModel,
  deviceText,
  networkText,
  vpnText,
  timingText,
} from '../../public/js/security-format.js';

export const COLUMNS = [
  { key: 'index', label: 'col.index', width: 6 },
  { key: 'date', label: 'col.date', width: 20 },
  { key: 'name', label: 'col.name', width: 26 },
  { key: 'specialty', label: 'col.specialty', width: 18 },
  { key: 'subspecialty', label: 'col.subspecialty', width: 30 },
  { key: 'email', label: 'col.email', width: 30 },
  { key: 'phone', label: 'col.phone', width: 18 },
  { key: 'aiTools', label: 'col.aiTools', width: 36 },
  { key: 'devices', label: 'col.devices', width: 48 },
  { key: 'manufacturers', label: 'col.manufacturers', width: 36 },
  { key: 'currentNeeds', label: 'col.currentNeeds', width: 60 },
  { key: 'desiredFeatures', label: 'col.desiredFeatures', width: 60 },
  { key: 'betaTrial', label: 'col.betaTrial', width: 20 },
  { key: 'lang', label: 'col.lang', width: 14 },
  // Security details recorded when the response was sent (empty for older responses).
  { key: 'ip', label: 'sec.ip', width: 18 },
  { key: 'country', label: 'sec.country', width: 20 },
  { key: 'region', label: 'sec.region', width: 26 },
  { key: 'network', label: 'sec.network', width: 34 },
  { key: 'vpn', label: 'sec.vpn', width: 40 },
  { key: 'duration', label: 'sec.duration', width: 22 },
  { key: 'deviceType', label: 'sec.deviceType', width: 22 },
  { key: 'device', label: 'sec.device', width: 24 },
  { key: 'os', label: 'sec.os', width: 18 },
  { key: 'browser', label: 'sec.browser', width: 24 },
];

const MULTI = Object.fromEntries(MULTI_FIELDS.map((f) => [f.key, f]));

export function subspecialtyLabel(lang, r) {
  const base = t(lang, `sub.${r.subspecialty}`);
  return r.subspecialty === 'other' && r.subspecialtyOther ? `${base}: ${r.subspecialtyOther}` : base;
}

/** Labels of a multi-select answer, with "Other: <text>" for the free-text option. */
export function multiLabels(lang, r, field) {
  const { prefix } = MULTI[field];
  const other = r[`${field}Other`];
  return (r[field] || []).map((k) => (k === 'other' && other ? `${t(lang, `${prefix}.other`)}: ${other}` : t(lang, `${prefix}.${k}`)));
}

/** Turns stored records into display rows (strings) in the chosen language. */
export function buildRows(records, { lang, timeZone }) {
  return records.map((r, i) => {
    const row = {
      index: i + 1,
      createdAt: r.createdAt,
      date: fmtDate(lang, r.createdAt, true, timeZone),
      name: r.name,
      specialty: t(lang, 'f.specialty.value'),
      subspecialty: subspecialtyLabel(lang, r),
      email: r.email,
      phone: r.phone,
      currentNeeds: r.currentNeeds,
      desiredFeatures: r.desiredFeatures,
      // Empty for responses sent before the free-trial question existed.
      betaTrial: BETA_OPTIONS.includes(r.betaTrial) ? t(lang, `beta.${r.betaTrial}`) : '',
      lang: LANGS[r.lang]?.label || r.lang || '',
    };
    const s = r.security;
    Object.assign(row, {
      hasSecurity: hasSecurity(r),
      ip: s?.ip || '',
      country: s?.location?.country ? `${countryName(lang, s.location.country)} (${s.location.country})` : '',
      region: [regionName(s), s?.location?.city].filter(Boolean).join(' · '),
      location: hasSecurity(r) ? locationText(lang, s) : '',
      network: networkText(s),
      vpn: hasSecurity(r) ? vpnText(lang, s) : '',
      duration: timingText(lang, s),
      deviceType: s?.device?.type ? t(lang, `devtype.${s.device.type}`) : '',
      device: deviceModel(s),
      deviceFull: hasSecurity(r) ? deviceText(lang, s) : '',
      os: osText(s),
      browser: browserText(s),
    });
    // For each multi-select field: keys (for logos), labels, and one joined string (for CSV / Excel).
    // Responses sent before a question existed have no keys and an empty string.
    for (const field of Object.keys(MULTI)) {
      const list = multiLabels(lang, r, field);
      row[`${field}Keys`] = r[field] || [];
      row[`${field}List`] = list;
      row[field] = list.join('; ');
    }
    return row;
  });
}

export function headers(lang) {
  return COLUMNS.map((c) => t(lang, c.label));
}
