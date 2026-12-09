import { SUBSPECIALTIES, MULTI_FIELDS, BETA_OPTIONS } from './schema.js';
import { fmtDate, fmtNum, fmtPct, fmtBytes, LANGS } from './i18n.js';
import { initPrefs, onLangChange, t, getLang, h, icon } from './ui.js';
import { toolLogo, makerLogo } from './logos.js';
import { securityWords, securityCell, securitySection, copyButton, warnLine } from './admin-security.js';
import { initVisitors } from './admin-visitors.js';

const $ = (id) => document.getElementById(id);
const DAY = 24 * 60 * 60 * 1000;

// Multi-select answers: filter id, the "All" option text, and the mark drawn next to each label.
const MULTI = {
  aiTools: { filter: 'ai', allKey: 'filter.aiAll', mark: (k) => toolLogo(k, 'inline'), chartMark: (k) => toolLogo(k, 'tile-sm') },
  devices: { filter: 'dev', allKey: 'filter.devAll', mark: null, chartMark: null },
  manufacturers: { filter: 'mfr', allKey: 'filter.mfrAll', mark: (k) => makerLogo(k, 'inline'), chartMark: (k) => makerLogo(k, 'plate-sm') },
};
for (const f of MULTI_FIELDS) Object.assign(MULTI[f.key], f);

function emptyFilters() {
  return { q: '', sub: '', ai: '', dev: '', mfr: '', beta: '', from: '', to: '' };
}

const state = {
  rows: [],
  filtered: [],
  page: 1,
  pageSize: 25,
  sort: { key: 'date', dir: 'desc' },
  filters: emptyFilters(),
  current: null,
  loginMessage: null,
  storage: null,
  storageError: false,
  importing: null, // { name, size, records, exportedAt, source } of the chosen backup file
  importBusy: false,
  importResult: null,
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
class Unauthorized extends Error {}

async function api(path, { method = 'GET', body, raw = false } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) throw new Unauthorized();
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function handleError(err) {
  if (err instanceof Unauthorized) {
    showLogin('login.expired');
    return true;
  }
  console.error(err);
  return false;
}

let toastTimer;
function toast(message, { detail = '', ms = 3200 } = {}) {
  const host = $('toast');
  const box = h('div', { class: 'toast-msg', text: message });
  if (detail) box.append(h('small', { class: 'toast-detail', dir: 'ltr', text: detail }));
  host.replaceChildren(box);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => host.replaceChildren(), ms);
}

const n = (v) => fmtNum(getLang(), v);
const pctOf = (part, whole) => (whole ? fmtPct(getLang(), part / whole) : '');
const subLabel = (r) => (r.subspecialty === 'other' && r.subspecialtyOther ? `${t('sub.other')}: ${r.subspecialtyOther}` : t(`sub.${r.subspecialty}`));
/** Answer to the free-trial question as a coloured pill ("—" for responses sent before the question existed). */
const betaPill = (r) =>
  BETA_OPTIONS.includes(r.betaTrial)
    ? h('span', { class: `beta-pill is-${r.betaTrial}`, text: t(`beta.${r.betaTrial}`) })
    : h('span', { class: 'muted', text: '—' });

/** Label of one option of a multi-select answer ("Other: <text>" for the free-text option). */
const optLabel = (field, k) => t(`${MULTI[field].prefix}.${k}`);
const multiLabel = (r, field, k) => {
  const other = r[`${field}Other`];
  return k === 'other' && other ? `${optLabel(field, k)}: ${other}` : optLabel(field, k);
};
const multiText = (r, field) => (r[field] || []).map((k) => multiLabel(r, field, k)).join(' ');
/** Tags for a multi-select answer; responses sent before a question existed show a dash. */
const multiTags = (r, field) => {
  const keys = r[field] || [];
  if (!keys.length) return h('span', { class: 'muted', text: '—' });
  const { mark, exclusive } = MULTI[field];
  return h(
    'div',
    { class: 'tags' },
    keys.map((k) =>
      h(
        'span',
        { class: `tag${k === exclusive ? ' muted-tag' : ''}` },
        mark ? mark(k) : null,
        h('span', { text: multiLabel(r, field, k) }),
      ),
    ),
  );
};

function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

function localDay(iso) {
  const d = new Date(iso);
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------
function showLogin(messageKey = null) {
  state.loginMessage = messageKey;
  $('dash-view').hidden = true;
  $('session-actions').hidden = true;
  $('login-view').hidden = false;
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  renderLoginMessage();
  setTimeout(() => $('login-password').focus(), 50);
}

function renderLoginMessage() {
  const el = $('login-error');
  if (!state.loginMessage) {
    el.hidden = true;
    return;
  }
  const { key, vars } = typeof state.loginMessage === 'string' ? { key: state.loginMessage } : state.loginMessage;
  el.className = key === 'login.expired' ? 'alert alert-info' : 'alert alert-error';
  el.textContent = t(key, vars);
  el.hidden = false;
}

async function showDashboard() {
  $('login-view').hidden = true;
  $('dash-view').hidden = false;
  $('session-actions').hidden = false;
  showTab(location.hash === '#visitors' ? 'visitors' : 'responses', { keepHash: true });
  await Promise.all([load(), loadStorage(), visitorsTab.load()]);
}

// ---------------------------------------------------------------------------
// Tabs: Responses | Visitors (not registered)
// ---------------------------------------------------------------------------
const TABS = ['responses', 'visitors'];

function showTab(name, { keepHash = false, focus = false } = {}) {
  for (const tab of TABS) {
    const active = tab === name;
    const btn = $(`tab-${tab}`);
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
    $(`panel-${tab}`).hidden = !active;
    if (active && focus) btn.focus();
  }
  // The export buttons are for the responses; the Visitors tab has its own.
  document.querySelector('.dash-head .export').hidden = name !== 'responses';
  if (!keepHash) history.replaceState(null, '', name === 'visitors' ? '#visitors' : location.pathname + location.search);
}

function bindTabs() {
  for (const tab of TABS) $(`tab-${tab}`).addEventListener('click', () => showTab(tab));
  // Arrow keys move between tabs (left / right follow the reading direction).
  $('tab-responses').parentElement.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const current = TABS.findIndex((tab) => $(`tab-${tab}`).getAttribute('aria-selected') === 'true');
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (current + 1) % TABS.length;
    e.preventDefault();
    showTab(TABS[next], { focus: true });
  });
}

async function load() {
  try {
    const data = await api('/api/admin/responses');
    state.rows = Array.isArray(data.responses) ? data.responses : [];
    apply();
  } catch (err) {
    if (!handleError(err)) toast(t('err.server'));
  }
}

// ---------------------------------------------------------------------------
// Filtering & sorting
// ---------------------------------------------------------------------------
const SORTERS = {
  date: (a, b) => a.createdAt.localeCompare(b.createdAt),
  name: (a, b) => a.name.localeCompare(b.name, LANGS[getLang()].locale, { sensitivity: 'base' }),
  subspecialty: (a, b) => subLabel(a).localeCompare(subLabel(b), LANGS[getLang()].locale, { sensitivity: 'base' }),
  email: (a, b) => a.email.localeCompare(b.email),
};

const SORT_PRESETS = {
  newest: { key: 'date', dir: 'desc' },
  oldest: { key: 'date', dir: 'asc' },
  nameAsc: { key: 'name', dir: 'asc' },
  nameDesc: { key: 'name', dir: 'desc' },
  sub: { key: 'subspecialty', dir: 'asc' },
};

function apply({ keepPage = false } = {}) {
  const f = state.filters;
  const q = normalize(f.q);
  let rows = state.rows.filter((r) => {
    if (f.sub && r.subspecialty !== f.sub) return false;
    for (const [field, { filter }] of Object.entries(MULTI)) {
      if (f[filter] && !(r[field] || []).includes(f[filter])) return false;
    }
    if (f.beta && r.betaTrial !== f.beta) return false;
    const day = localDay(r.createdAt);
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
    if (q) {
      const hay = normalize(
        [
          r.name,
          r.email,
          r.phone,
          r.phone.replace(/\D/g, ''),
          subLabel(r),
          ...Object.keys(MULTI).map((field) => multiText(r, field)),
          r.currentNeeds,
          r.desiredFeatures,
          ...securityWords(r.security),
        ].join(' '),
      );
      if (!q.split(' ').every((part) => hay.includes(part))) return false;
    }
    return true;
  });
  const cmp = SORTERS[state.sort.key] || SORTERS.date;
  rows = rows.sort((a, b) => (state.sort.dir === 'asc' ? cmp(a, b) : -cmp(a, b)));
  state.filtered = rows;
  $('tab-count-responses').textContent = n(state.rows.length);

  const pages = Math.max(1, Math.ceil(rows.length / state.pageSize));
  if (!keepPage) state.page = 1;
  state.page = Math.min(state.page, pages);

  renderStats();
  renderCharts();
  renderTable();
  renderPager();
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function renderFilterOptions() {
  const sub = $('flt-sub');
  sub.replaceChildren(
    h('option', { value: '', text: t('filter.subAll') }),
    ...SUBSPECIALTIES.map((k) => h('option', { value: k, text: t(`sub.${k}`) })),
  );
  sub.value = state.filters.sub;

  for (const [field, { filter, allKey, options }] of Object.entries(MULTI)) {
    const sel = $(`flt-${filter}`);
    sel.replaceChildren(h('option', { value: '', text: t(allKey) }), ...options.map((k) => h('option', { value: k, text: optLabel(field, k) })));
    sel.value = state.filters[filter];
  }

  const beta = $('flt-beta');
  beta.replaceChildren(h('option', { value: '', text: t('filter.betaAll') }), ...BETA_OPTIONS.map((k) => h('option', { value: k, text: t(`beta.${k}`) })));
  beta.value = state.filters.beta;

  const sort = $('flt-sort');
  sort.replaceChildren(
    ...Object.keys(SORT_PRESETS).map((k) => h('option', { value: k, text: `${t('sort.label')}: ${t(`sort.${k}`)}` })),
  );
  syncSortSelect();
}

function syncSortSelect() {
  const match = Object.entries(SORT_PRESETS).find(([, s]) => s.key === state.sort.key && s.dir === state.sort.dir);
  const sel = $('flt-sort');
  if (match) sel.value = match[0];
  else sel.selectedIndex = -1;
}

function stat(label, value, sub, isText = false, mark = null) {
  return h(
    'div',
    { class: 'card stat' },
    h('span', { class: 'stat-label', text: label }),
    mark
      ? h('span', { class: 'stat-value text has-logo' }, mark, h('span', { text: value }))
      : h('span', { class: `stat-value${isText ? ' text' : ''}`, text: value }),
    sub ? h('span', { class: 'stat-sub', text: sub }) : null,
  );
}

function counts(rows, pick) {
  const m = new Map();
  for (const r of rows) for (const k of pick(r)) m.set(k, (m.get(k) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function renderStats() {
  const rows = state.filtered;
  const now = Date.now();
  const week = rows.filter((r) => now - new Date(r.createdAt).getTime() <= 7 * DAY).length;
  const subs = counts(rows, (r) => [r.subspecialty]);
  const tools = counts(rows, (r) => (r.aiTools || []).filter((x) => x !== 'none' && x !== 'other'));
  const pct = (c) => pctOf(c, rows.length);
  const betaAnswered = rows.filter((r) => BETA_OPTIONS.includes(r.betaTrial)).length;
  const betaYes = rows.filter((r) => r.betaTrial === 'yes').length;
  const totalSub = rows.length !== state.rows.length ? `${t('table.results', { shown: n(rows.length), total: n(state.rows.length) })}` : null;

  $('stats').replaceChildren(
    stat(t('stats.total'), n(rows.length), totalSub),
    stat(t('stats.week'), n(week)),
    stat(t('stats.topSub'), subs[0] ? t(`sub.${subs[0][0]}`) : '—', subs[0] ? `${n(subs[0][1])} · ${pct(subs[0][1])}` : null, true),
    stat(
      t('stats.topAi'),
      tools[0] ? t(`ai.${tools[0][0]}`) : '—',
      tools[0] ? `${n(tools[0][1])} · ${pct(tools[0][1])}` : null,
      true,
      tools[0] ? toolLogo(tools[0][0]) : null,
    ),
    stat(
      t('stats.beta'),
      n(betaYes),
      betaAnswered ? `${pctOf(betaYes, betaAnswered)} · ${t('table.results', { shown: n(betaYes), total: n(betaAnswered) })}` : null,
    ),
  );
}

function bars(host, entries, total, labelFor, markFor = null) {
  if (!entries.length) {
    host.replaceChildren(h('p', { class: 'none', text: '—' }));
    return;
  }
  const max = entries[0][1];
  host.replaceChildren(
    ...entries.map(([key, count]) => {
      const fill = h('div', { class: 'bar-fill' });
      fill.style.setProperty('--w', `${Math.max(3, (count / max) * 100)}%`);
      return h(
        'div',
        { class: 'bar-row' },
        h(
          'div',
          { class: 'bar-top' },
          h(
            'span',
            { class: 'bar-label' },
            markFor ? markFor(key) : null,
            h('span', { class: 'bar-name', text: labelFor(key), title: labelFor(key) }),
          ),
          h('span', { class: 'bar-val', text: `${n(count)} · ${pctOf(count, total)}` }),
        ),
        h('div', { class: 'bar-track' }, fill),
      );
    }),
  );
}

function renderCharts() {
  const rows = state.filtered;
  const multiChart = (id, field) => {
    // Percentages are of the people who answered the question (older responses may not have it).
    const answered = rows.filter((r) => (r[field] || []).length).length;
    bars($(id), counts(rows, (r) => r[field] || []), answered, (k) => optLabel(field, k), MULTI[field].chartMark);
  };
  multiChart('chart-ai', 'aiTools');
  bars($('chart-sub'), counts(rows, (r) => [r.subspecialty]), rows.length, (k) => t(`sub.${k}`));
  multiChart('chart-devices', 'devices');
  multiChart('chart-mfr', 'manufacturers');
}

const COLUMNS = [
  { key: 'index', label: 'col.index' },
  { key: 'date', label: 'col.date', sort: 'date' },
  { key: 'name', label: 'col.name', sort: 'name' },
  { key: 'subspecialty', label: 'col.subspecialty', sort: 'subspecialty' },
  { key: 'contact', label: 'col.email', sort: 'email' },
  { key: 'security', label: 'col.security' },
  { key: 'aiTools', label: 'col.aiTools' },
  { key: 'devices', label: 'col.devices' },
  { key: 'manufacturers', label: 'col.manufacturers' },
  { key: 'betaTrial', label: 'col.betaTrial' },
  { key: 'currentNeeds', label: 'col.currentNeeds' },
  { key: 'desiredFeatures', label: 'col.desiredFeatures' },
];

function renderHead() {
  $('thead-row').replaceChildren(
    ...COLUMNS.map((c) => {
      if (!c.sort) return h('th', { scope: 'col', text: t(c.label) });
      const active = state.sort.key === c.sort;
      const btn = h(
        'button',
        { type: 'button', class: 'th-sort', 'aria-sort-active': String(active) },
        h('span', { text: t(c.label) }),
        icon(active ? (state.sort.dir === 'asc' ? 'sortUp' : 'sortDown') : 'sort'),
      );
      btn.addEventListener('click', () => {
        state.sort = active
          ? { key: c.sort, dir: state.sort.dir === 'asc' ? 'desc' : 'asc' }
          : { key: c.sort, dir: c.sort === 'date' ? 'desc' : 'asc' };
        syncSortSelect();
        renderHead();
        apply();
      });
      const th = h('th', { scope: 'col' }, btn);
      if (active) th.setAttribute('aria-sort', state.sort.dir === 'asc' ? 'ascending' : 'descending');
      return th;
    }),
  );
}

function renderTable() {
  const { filtered, page, pageSize } = state;
  const start = (page - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);
  const lang = getLang();

  $('tbody').replaceChildren(
    ...slice.map((r, i) => {
      const tr = h(
        'tr',
        { tabindex: '0', dataset: { id: r.id } },
        h('td', { class: 'num', text: n(start + i + 1) }),
        h('td', { class: 'date', 'data-label': t('col.date'), text: fmtDate(lang, r.createdAt) }),
        h('td', { class: 'name', 'data-label': t('col.name') }, h('bdi', { text: r.name })),
        h('td', { 'data-label': t('col.subspecialty') }, h('span', { class: 'sub-pill', text: subLabel(r) })),
        h(
          'td',
          { class: 'contact', 'data-label': `${t('col.email')} / ${t('col.phone')}` },
          h('span', { class: 'ltr', dir: 'ltr', text: r.email }),
          h('span', { class: 'ltr', dir: 'ltr', text: r.phone }),
        ),
        h('td', { class: 'security', 'data-label': t('col.security') }, securityCell(r.security)),
        h('td', { 'data-label': t('col.aiTools') }, multiTags(r, 'aiTools')),
        h('td', { 'data-label': t('col.devices') }, multiTags(r, 'devices')),
        h('td', { 'data-label': t('col.manufacturers') }, multiTags(r, 'manufacturers')),
        h('td', { 'data-label': t('col.betaTrial') }, betaPill(r)),
        h('td', { class: 'answer', 'data-label': t('col.currentNeeds') }, h('div', { class: 'clamp', dir: 'auto', text: r.currentNeeds })),
        h('td', { class: 'answer', 'data-label': t('col.desiredFeatures') }, h('div', { class: 'clamp', dir: 'auto', text: r.desiredFeatures })),
      );
      return tr;
    }),
  );

  const emptyBox = $('empty');
  emptyBox.hidden = filtered.length > 0;
  $('empty-text').textContent = state.rows.length ? t('table.empty') : t('table.noData');
  $('results-count').textContent = t('table.results', { shown: n(filtered.length), total: n(state.rows.length) });
  $('export-note').textContent = t('export.note', { n: n(filtered.length) });
}

function renderPager() {
  const pages = Math.max(1, Math.ceil(state.filtered.length / state.pageSize));
  $('page-info').textContent = t('page.of', { p: n(state.page), n: n(pages) });
  $('page-prev').disabled = state.page <= 1;
  $('page-next').disabled = state.page >= pages;
  $('pager').hidden = state.filtered.length === 0;
}

// ---------------------------------------------------------------------------
// Detail dialog
// ---------------------------------------------------------------------------
function renderDetail() {
  const r = state.current;
  if (!r) return;
  const lang = getLang();
  $('detail-title').replaceChildren(h('bdi', { text: r.name }));
  const row = (label, ...value) => [h('dt', { text: t(label) }), h('dd', {}, ...value)];
  const phoneHref = `tel:${r.phone.replace(/[^\d+]/g, '')}`;
  $('detail-body').replaceChildren(
    h(
      'dl',
      { class: 'detail-grid' },
      row('col.date', fmtDate(lang, r.createdAt)),
      row('col.specialty', t('f.specialty.value')),
      row('col.subspecialty', h('span', { class: 'sub-pill', text: subLabel(r) })),
      row(
        'col.email',
        h(
          'div',
          { class: 'contact-line' },
          h('a', { href: `mailto:${r.email}`, dir: 'ltr', class: 'ltr', text: r.email }),
          h('span', { class: 'actions' }, copyButton(r.email)),
        ),
      ),
      row(
        'col.phone',
        h(
          'div',
          { class: 'contact-line' },
          h('a', { href: phoneHref, dir: 'ltr', class: 'ltr', text: r.phone }),
          h('span', { class: 'actions' }, copyButton(r.phone)),
        ),
      ),
      row('col.aiTools', multiTags(r, 'aiTools')),
      row('col.devices', multiTags(r, 'devices')),
      row('col.manufacturers', multiTags(r, 'manufacturers')),
      row('col.betaTrial', betaPill(r)),
      [h('dt', { text: t('col.currentNeeds') }), h('dd', { class: 'long', dir: 'auto', text: r.currentNeeds })],
      [h('dt', { text: t('col.desiredFeatures') }), h('dd', { class: 'long', dir: 'auto', text: r.desiredFeatures })],
      row('col.lang', LANGS[r.lang]?.label || r.lang || '—'),
    ),
    securitySection(r.security, { ipNotes: sameIpNotes(r) }),
  );
}

/** Warnings under the IP address: other responses and unregistered visits from the same address. */
function sameIpNotes(r) {
  const ip = r.security?.ip;
  if (!ip) return [];
  const notes = [];
  const same = state.rows.filter((x) => x.id !== r.id && x.security?.ip === ip).length;
  if (same) {
    notes.push(
      warnLine(t('sec.sameIp', { n: n(same) }), t('sec.showSameIp'), () => {
        $('flt-q').value = ip;
        state.filters.q = ip;
        $('detail-dialog').close();
        apply();
      }),
    );
  }
  const visitors = visitorsTab.countByIp(ip);
  if (visitors) notes.push(warnLine(t('vis.sameIp', { n: n(visitors) }), t('sec.showSameIp'), () => {
    $('detail-dialog').close();
    visitorsTab.showIp(ip);
  }));
  return notes;
}

function openDetail(id) {
  state.current = state.rows.find((r) => r.id === id) || null;
  if (!state.current) return;
  renderDetail();
  $('detail-dialog').showModal();
}

async function deleteCurrent() {
  const r = state.current;
  if (!r || !window.confirm(t('detail.confirmDelete'))) return;
  try {
    await api(`/api/admin/responses/${encodeURIComponent(r.id)}`, { method: 'DELETE' });
    state.rows = state.rows.filter((x) => x.id !== r.id);
    state.current = null;
    $('detail-dialog').close();
    apply({ keepPage: true });
    toast(t('detail.deleted'));
    loadStorage();
  } catch (err) {
    if (!handleError(err)) toast(t('err.server'));
  }
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------
async function exportAs(format, btn) {
  if (!state.filtered.length) {
    toast(t('export.none'));
    return;
  }
  btn.setAttribute('aria-busy', 'true');
  toast(t('export.busy'));
  try {
    const res = await api('/api/admin/export', {
      method: 'POST',
      raw: true,
      body: {
        format,
        lang: getLang(),
        ids: state.filtered.map((r) => r.id),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.detail = data.detail || `HTTP ${res.status}`;
      throw err;
    }
    downloadBlob(await res.blob(), fileNameOf(res, `ophthalmology-ai-survey.${format}`));
    $('toast').replaceChildren();
  } catch (err) {
    // The technical reason stays longer on screen so it can be read or photographed.
    if (!handleError(err)) toast(t('export.error'), err.detail ? { detail: err.detail, ms: 12000 } : {});
  } finally {
    btn.removeAttribute('aria-busy');
  }
}

function fileNameOf(res, fallback) {
  return /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || fallback;
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------------------------------------------------------------------------
// Storage usage
// ---------------------------------------------------------------------------
async function loadStorage() {
  try {
    state.storage = await api('/api/admin/storage');
    state.storageError = false;
  } catch (err) {
    if (handleError(err)) return;
    state.storageError = true;
  }
  renderStorage();
}

/** Percentage with more precision for small values, so a few KB of 256 MB is not shown as 0%. */
function usedPct(ratio) {
  const opts = ratio > 0 && ratio < 0.1 ? { style: 'percent', maximumSignificantDigits: 2 } : { style: 'percent', maximumFractionDigits: 0 };
  try {
    return new Intl.NumberFormat(LANGS[getLang()].locale, opts).format(ratio);
  } catch {
    return `${(ratio * 100).toFixed(1)}%`;
  }
}

function renderStorage() {
  const host = $('storage-body');
  const s = state.storage;
  if (!s) {
    $('storage-provider').textContent = '';
    host.replaceChildren(state.storageError ? h('p', { class: 'muted small', text: t('storage.error') }) : '');
    return;
  }
  const lang = getLang();
  const size = (b) => (b === null || b === undefined ? '—' : fmtBytes(lang, b));
  $('storage-provider').textContent = t(s.backend === 'redis' ? 'storage.redis' : 'storage.files');

  const ratio = s.totalBytes ? Math.min(1, s.usedBytes / s.totalBytes) : 0;
  const fill = h('div', { class: 'meter-fill' });
  fill.style.setProperty('--w', `${ratio > 0 ? Math.max(1, ratio * 100) : 0}%`);
  const level = ratio >= 0.9 ? ' is-danger' : ratio >= 0.75 ? ' is-warn' : '';
  const pct = usedPct(ratio);

  const avg = s.responses ? s.dataBytes / s.responses : 0;
  let line = null;
  if (s.responses) {
    let text = t('storage.responses', { n: n(s.responses), size: fmtBytes(lang, avg) });
    if (avg && s.availableBytes !== null) text += ` · ${t('storage.room', { n: n(Math.floor(s.availableBytes / avg)) })}`;
    line = h('p', { class: 'storage-line', text });
  }
  const notes = [t(`storage.src.${s.limitSource}`, { size: size(s.totalBytes) })];
  if (s.usedSource === 'estimated') notes.push(t('storage.estimated'));

  // replaceChildren() would print a null as text, so the optional line is filtered out.
  const parts = [
    h(
      'div',
      {
        class: `meter${level}`,
        role: 'meter',
        'aria-label': t('storage.used'),
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        'aria-valuenow': String(Math.round(ratio * 1000) / 10),
        'aria-valuetext': pct,
      },
      fill,
    ),
    h(
      'div',
      { class: 'meter-legend' },
      h('span', { class: 'meter-pct', text: t('storage.pct', { p: pct }) }),
      h('span', { class: 'muted', text: `${size(s.usedBytes)} / ${size(s.totalBytes)}` }),
    ),
    h(
      'dl',
      { class: 'storage-grid' },
      h('div', { class: 'storage-item' }, h('dt', { text: t('storage.total') }), h('dd', { text: size(s.totalBytes) })),
      h('div', { class: 'storage-item is-used' }, h('dt', { text: t('storage.used') }), h('dd', { text: size(s.usedBytes) })),
      h('div', { class: 'storage-item is-free' }, h('dt', { text: t('storage.free') }), h('dd', { text: size(s.availableBytes) })),
    ),
    line,
    h('p', { class: 'muted small storage-note', text: notes.join(' ') }),
  ];
  host.replaceChildren(...parts.filter(Boolean));
}

// ---------------------------------------------------------------------------
// Backup: export everything as JSON, import a backup file
// ---------------------------------------------------------------------------
const BACKUP_FORMAT = 'ophthalmology-ai-survey-backup';
const MAX_BACKUP_FILE = 100 * 1024 * 1024;
// One import request: at most 500 records and about 1.5 MB (Vercel accepts bodies up to 4.5 MB).
const CHUNK_RECORDS = 500;
const CHUNK_BYTES = 1.5 * 1024 * 1024;

async function exportBackup(btn) {
  btn.setAttribute('aria-busy', 'true');
  toast(t('export.busy'));
  try {
    const res = await api('/api/admin/backup', { raw: true });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const count = JSON.parse(text).count;
    downloadBlob(new Blob([text], { type: 'application/json' }), fileNameOf(res, 'ophthalmology-ai-backup.json'));
    toast(t('backup.exported', { n: n(count) }));
  } catch (err) {
    if (!handleError(err)) toast(t('backup.exportError'));
  } finally {
    btn.removeAttribute('aria-busy');
  }
}

async function readBackupFile(file) {
  if (!file) return;
  if (file.size > MAX_BACKUP_FILE) {
    toast(t('backup.tooBig', { size: fmtBytes(getLang(), MAX_BACKUP_FILE) }));
    return;
  }
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    toast(t('backup.badFile'));
    return;
  }
  // A backup from the dashboard, or a bare list of records (e.g. data/responses.json of a local server).
  let records = null;
  if (Array.isArray(data)) records = data;
  else if (data && typeof data === 'object' && Array.isArray(data.responses) && (!data.format || data.format === BACKUP_FORMAT)) {
    records = data.responses;
  }
  if (!records) {
    toast(t('backup.badFile'));
    return;
  }
  if (!records.length) {
    toast(t('backup.empty'));
    return;
  }
  state.importing = {
    name: file.name,
    size: file.size,
    records,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : '',
    source: typeof data.source === 'string' ? data.source : '',
  };
  state.importResult = null;
  $('import-form').reset();
  syncImportModes();
  $('import-progress').hidden = true;
  $('import-error').hidden = true;
  $('import-submit').hidden = false;
  $('import-cancel').textContent = t('pwd.cancel');
  renderImportSummary();
  renderImportResult();
  $('import-dialog').showModal();
}

function renderImportSummary() {
  const f = state.importing;
  if (!f) return;
  const row = (key, value) => (value ? h('div', { class: 'import-row' }, h('dt', { text: t(key) }), h('dd', { text: value })) : null);
  const rows = [
    row('import.file', `${f.name} · ${fmtBytes(getLang(), f.size)}`),
    row('import.count', n(f.records.length)),
    row('import.exportedAt', f.exportedAt ? fmtDate(getLang(), f.exportedAt) : ''),
    row('import.source', f.source),
  ];
  $('import-summary').replaceChildren(...rows.filter(Boolean));
}

function syncImportModes() {
  $('import-modes')
    .querySelectorAll('.chip')
    .forEach((chip) => chip.classList.toggle('is-checked', chip.querySelector('input').checked));
}

function setImportBusy(busy) {
  state.importBusy = busy;
  const dialog = $('import-dialog');
  dialog.toggleAttribute('data-busy', busy);
  $('import-modes').disabled = busy;
  $('import-submit').toggleAttribute('aria-busy', busy);
  $('import-submit').disabled = busy;
  dialog.querySelectorAll('[data-close]').forEach((b) => (b.disabled = busy));
}

function setImportProgress(done, total) {
  $('import-progress').hidden = false;
  $('import-fill').style.setProperty('--p', `${total ? (done / total) * 100 : 0}%`);
  $('import-status').textContent = t('import.busy', { done: n(done), total: n(total) });
}

/** Splits the records into request-sized parts. */
function chunkRecords(records) {
  const encoder = new TextEncoder();
  const chunks = [];
  let current = [];
  let bytes = 0;
  for (const record of records) {
    const size = encoder.encode(JSON.stringify(record) ?? 'null').length + 1;
    if (current.length && (current.length >= CHUNK_RECORDS || bytes + size > CHUNK_BYTES)) {
      chunks.push(current);
      current = [];
      bytes = 0;
    }
    current.push(record);
    bytes += size;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

async function runImport() {
  const f = state.importing;
  if (!f || state.importBusy) return;
  const mode = $('import-form').elements['import-mode'].value;
  if (mode === 'replace' && !window.confirm(t('import.confirmReplace', { n: n(f.records.length) }))) return;

  setImportBusy(true);
  $('import-error').hidden = true;
  const totals = { added: 0, updated: 0, unchanged: 0, skipped: 0, invalid: 0, removed: 0 };
  const keep = [];
  let done = 0;
  let failed = false;
  let notPruned = false;
  state.importResult = { totals, failed, notPruned };
  try {
    for (const chunk of chunkRecords(f.records)) {
      setImportProgress(done, f.records.length);
      const r = await api('/api/admin/backup/import', { method: 'POST', body: { mode, records: chunk } });
      for (const k of Object.keys(totals)) totals[k] += Number(r[k]) || 0;
      for (const id of r.ids || []) keep.push(id);
      done += chunk.length;
    }
    setImportProgress(done, f.records.length);
    if (mode === 'replace') {
      // Only once every part is in: responses that are not in the file are removed.
      if (totals.invalid === 0 && keep.length) {
        $('import-status').textContent = t('import.pruning');
        const r = await api('/api/admin/backup/prune', { method: 'POST', body: { keep } });
        totals.removed += Number(r.removed) || 0;
      } else {
        notPruned = true;
      }
    }
  } catch (err) {
    failed = true;
    setImportBusy(false);
    if (handleError(err)) {
      $('import-dialog').close();
      return;
    }
    $('import-error').textContent = t('import.error');
    $('import-error').hidden = false;
  }
  setImportBusy(false);
  state.importResult = { totals, failed, notPruned };
  renderImportResult();
  if (!failed) {
    $('import-progress').hidden = true;
    $('import-submit').hidden = true;
    $('import-cancel').textContent = t('detail.close');
  }
  await Promise.all([load(), loadStorage()]);
}

function renderImportResult() {
  const box = $('import-result');
  const r = state.importResult;
  const lines = r ? Object.entries(r.totals).filter(([, v]) => v > 0) : [];
  if (!r || (r.failed && !lines.length)) {
    box.hidden = true;
    return;
  }
  const parts = [
    r.failed ? null : h('strong', { text: t('import.done') }),
    lines.length ? h('ul', {}, lines.map(([k, v]) => h('li', { text: t(`import.${k}`, { n: n(v) }) }))) : null,
    r.notPruned ? h('p', { text: t('import.notPruned') }) : null,
  ];
  box.replaceChildren(...parts.filter(Boolean));
  box.hidden = false;
}

// ---------------------------------------------------------------------------
// Wire up
// ---------------------------------------------------------------------------
function bind() {
  // Login
  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('login-password');
    const btn = $('login-submit');
    if (!input.value) {
      input.focus();
      return;
    }
    btn.disabled = true;
    btn.querySelector('.spinner').hidden = false;
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: input.value }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        input.value = '';
        state.loginMessage = null;
        renderLoginMessage();
        await showDashboard();
      } else if (res.status === 429) {
        state.loginMessage = { key: 'login.locked', vars: { min: n(data.minutes || 15) } };
        renderLoginMessage();
      } else if (res.status === 503) {
        state.loginMessage = 'login.setup';
        renderLoginMessage();
      } else {
        state.loginMessage = 'login.error';
        renderLoginMessage();
        input.select();
      }
    } catch {
      state.loginMessage = 'err.network';
      renderLoginMessage();
    } finally {
      btn.disabled = false;
      btn.querySelector('.spinner').hidden = true;
    }
  });

  $('pw-toggle').addEventListener('click', () => {
    const input = $('login-password');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    const btn = $('pw-toggle');
    btn.setAttribute('aria-pressed', String(show));
    btn.dataset.i18nTitle = show ? 'login.hide' : 'login.show';
    btn.title = t(btn.dataset.i18nTitle);
    btn.setAttribute('aria-label', btn.title);
  });

  // Session actions
  $('btn-logout').addEventListener('click', async () => {
    try {
      await api('/api/admin/logout', { method: 'POST', body: {} });
    } catch {
      /* ignore */
    }
    state.rows = [];
    showLogin();
  });
  $('btn-refresh').addEventListener('click', () => Promise.all([load(), loadStorage()]));
  $('btn-storage-refresh').addEventListener('click', () => loadStorage());

  // Filters
  let qTimer;
  $('flt-q').addEventListener('input', (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      state.filters.q = e.target.value;
      apply();
    }, 150);
  });
  $('flt-sub').addEventListener('change', (e) => {
    state.filters.sub = e.target.value;
    apply();
  });
  for (const filter of [...Object.values(MULTI).map((m) => m.filter), 'beta']) {
    $(`flt-${filter}`).addEventListener('change', (e) => {
      state.filters[filter] = e.target.value;
      apply();
    });
  }
  $('flt-from').addEventListener('change', (e) => {
    state.filters.from = e.target.value;
    apply();
  });
  $('flt-to').addEventListener('change', (e) => {
    state.filters.to = e.target.value;
    apply();
  });
  $('flt-sort').addEventListener('change', (e) => {
    state.sort = { ...SORT_PRESETS[e.target.value] };
    renderHead();
    apply();
  });
  $('flt-reset').addEventListener('click', () => {
    state.filters = emptyFilters();
    state.sort = { ...SORT_PRESETS.newest };
    ['flt-q', 'flt-from', 'flt-to'].forEach((id) => ($(id).value = ''));
    renderFilterOptions();
    renderHead();
    apply();
  });

  // Paging
  $('page-size').addEventListener('change', (e) => {
    state.pageSize = Number(e.target.value) || 25;
    apply();
  });
  $('page-prev').addEventListener('click', () => {
    state.page = Math.max(1, state.page - 1);
    renderTable();
    renderPager();
  });
  $('page-next').addEventListener('click', () => {
    state.page += 1;
    apply({ keepPage: true });
  });

  // Rows
  $('tbody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (tr && !window.getSelection()?.toString()) openDetail(tr.dataset.id);
  });
  $('tbody').addEventListener('keydown', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (tr && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openDetail(tr.dataset.id);
    }
  });

  // Export
  document.querySelectorAll('[data-export]').forEach((btn) => btn.addEventListener('click', () => exportAs(btn.dataset.export, btn)));

  // Dialogs
  document.querySelectorAll('dialog').forEach((d) => {
    d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
    d.addEventListener('click', (e) => {
      if (e.target === d && !d.hasAttribute('data-busy')) d.close();
    });
    // Esc must not close a dialog in the middle of an import.
    d.addEventListener('cancel', (e) => {
      if (d.hasAttribute('data-busy')) e.preventDefault();
    });
  });

  // Backup
  $('btn-backup-export').addEventListener('click', (e) => exportBackup(e.currentTarget));
  $('btn-backup-import').addEventListener('click', () => {
    $('backup-file').value = '';
    $('backup-file').click();
  });
  $('backup-file').addEventListener('change', (e) => readBackupFile(e.target.files[0]));
  $('import-modes').addEventListener('change', syncImportModes);
  $('import-form').addEventListener('submit', (e) => {
    e.preventDefault();
    runImport();
  });
  $('import-dialog').addEventListener('close', () => {
    state.importing = null;
    state.importResult = null;
  });
  $('detail-delete').addEventListener('click', deleteCurrent);

  // Change password
  $('btn-password').addEventListener('click', () => {
    $('pwd-form').reset();
    $('pwd-error').hidden = true;
    $('pwd-dialog').showModal();
    $('pwd-current').focus();
  });
  $('pwd-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('pwd-error');
    const current = $('pwd-current').value;
    const next = $('pwd-new').value;
    const show = (key) => {
      err.textContent = t(key);
      err.hidden = false;
    };
    if (next.length < 10) return show('pwd.tooShort');
    if (next !== $('pwd-confirm').value) return show('pwd.mismatch');
    try {
      await api('/api/admin/password', { method: 'POST', body: { current, next } });
      $('pwd-dialog').close();
      toast(t('pwd.saved'));
    } catch (ex) {
      if (handleError(ex)) return;
      show(ex.status === 403 ? 'pwd.wrong' : ex.data?.error === 'tooShort' ? 'pwd.tooShort' : 'err.server');
    }
  });
}

function rerender() {
  visitorsTab.rerender();
  renderFilterOptions();
  renderHead();
  if (!$('dash-view').hidden) apply({ keepPage: true });
  renderLoginMessage();
  if ($('detail-dialog').open) renderDetail();
  renderStorage();
  if ($('import-dialog').open) {
    renderImportSummary();
    renderImportResult();
  }
}

const visitorsTab = initVisitors({
  api,
  handleError,
  toast,
  stat,
  bars,
  counts,
  pctOf,
  responses: () => state.rows,
  showTab,
  onCount: (count) => ($('tab-count-visitors').textContent = n(count)),
  openResponse(id) {
    showTab('responses');
    openDetail(id);
  },
  showResponsesForIp(ip) {
    showTab('responses');
    $('flt-q').value = ip;
    state.filters.q = ip;
    apply();
    $('flt-q').closest('.table-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
});

async function start() {
  initPrefs();
  bind();
  bindTabs();
  visitorsTab.setup();
  renderFilterOptions();
  renderHead();
  onLangChange(rerender);
  try {
    await api('/api/admin/session');
    await showDashboard();
  } catch (err) {
    if (err instanceof Unauthorized) showLogin();
    else {
      showLogin();
      state.loginMessage = 'err.network';
      renderLoginMessage();
    }
  }
}

start();
