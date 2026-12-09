import { SUBSPECIALTIES, AI_TOOL_GROUPS, DEVICE_GROUPS, MANUFACTURER_GROUPS, MULTI_FIELDS, BETA_OPTIONS, LIMITS, validateSubmission } from './schema.js';
import { fmtPct, fmtNum } from './i18n.js';
import { initPrefs, onLangChange, t, getLang, h, icon } from './ui.js';
import { toolLogo, makerLogo } from './logos.js';

const DRAFT_KEY = 'oai.survey.draft';
const form = document.getElementById('survey-form');
const $ = (id) => document.getElementById(id);

// Time spent on the survey, sent with the answers for the admin dashboard only (never shown here).
// Kept in this tab's session storage, so reloading the page does not restart the count.
const STARTED_KEY = 'oai.survey.startedAt';
const ACTIVE_KEY = 'oai.survey.activeMs';
const timing = (() => {
  const now = Date.now();
  let startedAt = Math.round(performance.timeOrigin || now);
  let activeBefore = 0;
  try {
    const saved = Number(sessionStorage.getItem(STARTED_KEY));
    if (saved > 0 && saved <= now) startedAt = saved;
    else sessionStorage.setItem(STARTED_KEY, String(startedAt));
    activeBefore = Math.max(0, Number(sessionStorage.getItem(ACTIVE_KEY)) || 0);
  } catch {
    /* storage unavailable: count from this page load */
  }
  // Time with the page on screen (not in a background tab or a minimised window).
  let visibleSince = document.visibilityState === 'visible' ? 0 : null;
  const active = () => activeBefore + (visibleSince === null ? 0 : performance.now() - visibleSince);
  const save = () => {
    try {
      sessionStorage.setItem(ACTIVE_KEY, String(Math.round(active())));
    } catch {
      /* ignore */
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (visibleSince === null) visibleSince = performance.now();
    } else if (visibleSince !== null) {
      activeBefore = active();
      visibleSince = null;
      save();
    }
  });
  window.addEventListener('pagehide', save);
  return {
    read: () => ({ durationMs: Date.now() - startedAt, activeMs: Math.round(active()) }),
    clear: () => {
      try {
        sessionStorage.removeItem(STARTED_KEY);
        sessionStorage.removeItem(ACTIVE_KEY);
      } catch {
        /* ignore */
      }
    },
  };
})();

// Multi-select questions shown as chip groups. `wide` options take a full row on phones.
const groupLabel = (prefix) => (key) => (key === 'misc' ? 'group.misc' : `${prefix}.${key}`);
const MULTI = {
  aiTools: {
    groups: AI_TOOL_GROUPS.map((g) => ({ key: g.key, items: g.tools })),
    groupLabel: (key) => `group.${key}`,
    wide: new Set(['scribe', 'device_ai', 'none']),
    mark: (key) => toolLogo(key),
  },
  devices: {
    groups: DEVICE_GROUPS,
    groupLabel: groupLabel('devgroup'),
    wide: new Set(),
    mark: null,
  },
  manufacturers: {
    groups: MANUFACTURER_GROUPS,
    groupLabel: groupLabel('mfrgroup'),
    wide: new Set(),
    mark: (key) => makerLogo(key),
    chipsClass: 'has-plates',
  },
};
for (const f of MULTI_FIELDS) Object.assign(MULTI[f.key], { prefix: f.prefix, exclusive: f.exclusive });
const MULTI_KEYS = Object.keys(MULTI);
const OTHER_KEYS = MULTI_KEYS.map((k) => `${k}Other`);

const FIELD_ORDER = [
  'name',
  'subspecialty',
  'subspecialtyOther',
  'email',
  'phone',
  'aiTools',
  'aiToolsOther',
  'devices',
  'devicesOther',
  'manufacturers',
  'manufacturersOther',
  'currentNeeds',
  'desiredFeatures',
  'betaTrial',
  'consent',
];

const els = Object.fromEntries(
  [...FIELD_ORDER, 'website'].map((k) => [k, $(`f-${k}`)]),
);

const state = {
  touched: new Set(),
  errors: {},
  submitAttempted: false,
  formAlert: null, // { type, key }
  sending: false,
};

// ---------------------------------------------------------------------------
// Dynamic controls
// ---------------------------------------------------------------------------
function renderSubspecialties() {
  const current = els.subspecialty.value;
  els.subspecialty.replaceChildren(
    h('option', { value: '', disabled: true, selected: !current, text: t('f.subspecialty.placeholder') }),
    ...SUBSPECIALTIES.map((key) => h('option', { value: key, selected: key === current, text: t(`sub.${key}`) })),
  );
  els.subspecialty.classList.toggle('is-placeholder', !els.subspecialty.value);
}

function renderChoices(field) {
  const cfg = MULTI[field];
  const checked = new Set(selected(field));
  els[field].replaceChildren(
    ...cfg.groups.map((group) =>
      h(
        'div',
        { class: 'tool-group' },
        h('h3', { text: t(cfg.groupLabel(group.key)) }),
        h(
          'div',
          { class: `chips${cfg.chipsClass ? ` ${cfg.chipsClass}` : ''}` },
          group.items.map((key) =>
            h(
              'label',
              { class: `chip${cfg.wide.has(key) ? ' is-wide' : ''}${checked.has(key) ? ' is-checked' : ''}`, dataset: { tool: key } },
              h('input', { type: 'checkbox', name: field, value: key, checked: checked.has(key) }),
              h('span', { class: 'box' }, icon('check')),
              cfg.mark ? cfg.mark(key) : null,
              h('span', { class: 'chip-label', text: t(`${cfg.prefix}.${key}`) }),
            ),
          ),
        ),
      ),
    ),
  );
}

function renderAllChoices() {
  for (const field of MULTI_KEYS) renderChoices(field);
}

function selected(field) {
  return [...els[field].querySelectorAll(`input[name="${field}"]:checked`)].map((i) => i.value);
}

function syncChips(field) {
  els[field].querySelectorAll('.chip').forEach((chip) => {
    chip.classList.toggle('is-checked', chip.querySelector('input').checked);
  });
}

function onChoiceChange(e) {
  const input = e.target;
  const field = input.name;
  const { exclusive } = MULTI[field];
  if (exclusive) {
    const all = [...els[field].querySelectorAll(`input[name="${field}"]`)];
    // An exclusive answer ("I don't use AI yet", "Not sure") clears the others, and vice versa.
    if (input.value === exclusive && input.checked) all.forEach((i) => i !== input && (i.checked = false));
    if (input.value !== exclusive && input.checked) all.forEach((i) => i.value === exclusive && (i.checked = false));
  }
  syncChips(field);
  state.touched.add(field);
  refresh();
}

// ---------------------------------------------------------------------------
// Form state
// ---------------------------------------------------------------------------
function readForm() {
  const data = {};
  for (const key of FIELD_ORDER) {
    if (MULTI[key]) data[key] = selected(key);
    else if (key === 'consent') data.consent = els.consent.checked;
    else if (key === 'betaTrial') data.betaTrial = els.betaTrial.querySelector('input:checked')?.value || '';
    else data[key] = els[key].value;
  }
  return data;
}

function updateConditional(data) {
  $('wrap-subspecialtyOther').hidden = data.subspecialty !== 'other';
  for (const field of MULTI_KEYS) $(`wrap-${field}Other`).hidden = !data[field].includes('other');
  $('hint-currentNeeds').textContent = t(data.aiTools.includes('none') ? 'f.currentNeeds.hintNone' : 'f.currentNeeds.hint');
  els.subspecialty.classList.toggle('is-placeholder', !els.subspecialty.value);
}

function updateCounters() {
  for (const key of ['currentNeeds', 'desiredFeatures']) {
    const n = els[key].value.length;
    const el = document.querySelector(`[data-counter="${key}"]`);
    el.textContent = `${fmtNum(getLang(), n)} / ${fmtNum(getLang(), LIMITS.longText)}`;
    el.classList.toggle('near', n > LIMITS.longText * 0.9);
  }
}

function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight + 2, 480)}px`;
}

const PROGRESS_ITEMS = [
  ['name'],
  ['subspecialty', 'subspecialtyOther'],
  ['email'],
  ['phone'],
  ...MULTI_KEYS.map((k) => [k, `${k}Other`]),
  ['currentNeeds'],
  ['desiredFeatures'],
  ['betaTrial'],
  ['consent'],
];

function updateProgress(errors) {
  const done = PROGRESS_ITEMS.filter((keys) => keys.every((k) => !errors[k])).length;
  const pct = Math.round((done / PROGRESS_ITEMS.length) * 100);
  state.progress = pct;
  const bar = $('progress-bar');
  bar.setAttribute('aria-valuenow', String(pct));
  bar.querySelector('.progress-fill').style.setProperty('--p', `${pct}%`);
  $('progress-label').textContent = t('progress.label', { n: fmtPct(getLang(), pct / 100) });
}

function showErrors() {
  for (const f of FIELD_ORDER) {
    const code = state.errors[f];
    const visible = Boolean(code) && (state.submitAttempted || state.touched.has(f));
    const wrap = form.querySelector(`[data-field="${f}"]`);
    const err = $(`err-${f}`);
    if (!wrap || !err) continue;
    wrap.classList.toggle('has-error', visible);
    const control = els[f];
    if (control) {
      if (visible) control.setAttribute('aria-invalid', 'true');
      else control.removeAttribute('aria-invalid');
    }
    if (visible) {
      err.replaceChildren(icon('x'), h('span', { text: t(`err.${code}`) }));
      err.hidden = false;
    } else {
      err.hidden = true;
      err.replaceChildren();
    }
  }
  const alert = $('form-alert');
  if (state.formAlert) {
    alert.className = `alert alert-${state.formAlert.type}`;
    alert.textContent = t(state.formAlert.key);
    alert.hidden = false;
  } else {
    alert.hidden = true;
  }
}

function refresh() {
  const data = readForm();
  updateConditional(data);
  const { errors } = validateSubmission(data);
  state.errors = errors;
  if (state.formAlert?.key === 'err.form' && Object.keys(errors).length === 0) state.formAlert = null;
  showErrors();
  updateProgress(errors);
  updateCounters();
  saveDraft(data);
}

// ---------------------------------------------------------------------------
// Draft (kept for this browser tab only)
// ---------------------------------------------------------------------------
function saveDraft(data) {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(data));
  } catch {
    /* ignore */
  }
}

function restoreDraft() {
  let data;
  try {
    data = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
  } catch {
    data = null;
  }
  if (!data || typeof data !== 'object') return;
  for (const key of ['name', 'subspecialtyOther', 'email', 'phone', ...OTHER_KEYS, 'currentNeeds', 'desiredFeatures']) {
    if (typeof data[key] === 'string') els[key].value = data[key];
  }
  if (SUBSPECIALTIES.includes(data.subspecialty)) els.subspecialty.value = data.subspecialty;
  for (const field of MULTI_KEYS) {
    if (!Array.isArray(data[field])) continue;
    els[field].querySelectorAll(`input[name="${field}"]`).forEach((i) => {
      i.checked = data[field].includes(i.value);
    });
    syncChips(field);
  }
  if (BETA_OPTIONS.includes(data.betaTrial)) {
    els.betaTrial.querySelector(`input[value="${data.betaTrial}"]`).checked = true;
    syncChips('betaTrial');
  }
  els.consent.checked = data.consent === true;
}

// ---------------------------------------------------------------------------
// Submit
// ---------------------------------------------------------------------------
function setSending(on) {
  state.sending = on;
  const btn = $('submit-btn');
  btn.disabled = on;
  btn.querySelector('.spinner').hidden = !on;
  const label = btn.querySelector('.btn-label');
  label.dataset.i18n = on ? 'f.submitting' : 'f.submit';
  label.textContent = t(label.dataset.i18n);
}

function focusFirstError() {
  const first = FIELD_ORDER.find((f) => state.errors[f]);
  if (!first) return;
  // Choice groups (chips, radio buttons) focus their first option.
  const target = els[first].matches('input, select, textarea') ? els[first] : els[first].querySelector('input');
  const wrap = form.querySelector(`[data-field="${first}"]`);
  wrap?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => target?.focus({ preventScroll: true }), 350);
}

/**
 * Technical details sent with the answers for the security record (seen only in the admin
 * dashboard): time zone, languages, screen size and, in Chromium browsers, the client hints
 * that give the exact system version and phone model. Nothing here is shown on the page.
 */
async function clientInfo() {
  const info = {
    ...timing.read(),
    automated: navigator.webdriver === true,
    languages: [...(navigator.languages || [navigator.language])].filter(Boolean).slice(0, 5),
    screen: `${window.screen.width}x${window.screen.height}`,
    touch: navigator.maxTouchPoints || 0,
  };
  try {
    info.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    /* ignore */
  }
  const uad = navigator.userAgentData;
  if (uad) {
    info.hints = { platform: uad.platform, mobile: uad.mobile, brands: uad.brands };
    try {
      const timeout = new Promise((_, reject) => setTimeout(reject, 800));
      const v = await Promise.race([uad.getHighEntropyValues(['platformVersion', 'model', 'fullVersionList']), timeout]);
      info.hints = { platform: v.platform, platformVersion: v.platformVersion, model: v.model, mobile: v.mobile, brands: v.fullVersionList };
    } catch {
      /* keep the basic hints */
    }
  }
  return info;
}

// ---------------------------------------------------------------------------
// Visit record for the dashboard's "Visitors" tab: started when the page opens, updated with the
// time spent and the progress when the page is hidden or closed, and linked to the response when
// the survey is sent. Only technical details and the progress percentage are sent, never the
// answers. A reload in the same tab continues the same visit.
// ---------------------------------------------------------------------------
const VISIT_KEY = 'oai.survey.visit';
const visit = { id: null, done: false, last: '' };

function sendVisit(extra = {}) {
  if (!visit.id || visit.done) return;
  const body = JSON.stringify({ ...timing.read(), progress: state.progress || 0, ...extra });
  if (body === visit.last) return;
  visit.last = body;
  fetch(`/api/visits/${visit.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
}

async function startVisit() {
  try {
    visit.id = sessionStorage.getItem(VISIT_KEY);
  } catch {
    /* storage unavailable */
  }
  if (visit.id) {
    sendVisit({ view: true });
    return;
  }
  try {
    const res = await fetch('/api/visits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang: getLang(), referrer: document.referrer, progress: state.progress || 0, client: await clientInfo() }),
    });
    if (res.status !== 201) return;
    visit.id = (await res.json()).id;
    sessionStorage.setItem(VISIT_KEY, visit.id);
  } catch {
    /* not recorded: the survey works the same */
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') sendVisit();
});
window.addEventListener('pagehide', () => sendVisit());

async function onSubmit(e) {
  e.preventDefault();
  if (state.sending) return;
  state.submitAttempted = true;
  state.formAlert = null;
  refresh();
  if (Object.keys(state.errors).length) {
    state.formAlert = { type: 'error', key: 'err.form' };
    showErrors();
    focusFirstError();
    return;
  }

  setSending(true);
  const payload = { ...readForm(), lang: getLang(), website: els.website.value, client: await clientInfo(), visitId: visit.id || undefined };
  try {
    const res = await fetch('/api/responses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.status === 201) {
      onSuccess(validateSubmission(payload).value.name);
      return;
    }
    const body = await res.json().catch(() => ({}));
    if (res.status === 409) state.formAlert = { type: 'info', key: 'err.duplicate' };
    else if (res.status === 429) state.formAlert = { type: 'error', key: 'err.rate' };
    else if (res.status === 422 && body.fields) {
      state.errors = body.fields;
      state.formAlert = { type: 'error', key: 'err.form' };
      showErrors();
      focusFirstError();
    } else state.formAlert = { type: 'error', key: 'err.server' };
  } catch {
    state.formAlert = { type: 'error', key: 'err.network' };
  } finally {
    setSending(false);
  }
  showErrors();
}

function onSuccess(name) {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
  timing.clear();
  visit.done = true;
  try {
    sessionStorage.removeItem(VISIT_KEY);
  } catch {
    /* ignore */
  }
  form.hidden = true;
  $('progress').hidden = true;
  const success = $('success');
  success.dataset.name = name;
  $('success-title').textContent = t('success.title', { name });
  success.hidden = false;
  success.scrollIntoView({ behavior: 'smooth', block: 'center' });
  success.focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// Wire up
// ---------------------------------------------------------------------------
initPrefs();
renderSubspecialties();
renderAllChoices();
restoreDraft();
renderSubspecialties();
startVisit();
$('year').textContent = String(new Date().getFullYear());

form.addEventListener('input', (e) => {
  if (e.target === els.currentNeeds || e.target === els.desiredFeatures) autoGrow(e.target);
  if (e.target.name && !MULTI[e.target.name]) {
    // Once a field has shown an error, re-check it live as the user types.
    refresh();
  }
});
form.addEventListener('change', (e) => {
  if (MULTI[e.target.name]) return onChoiceChange(e);
  if (e.target.name === 'betaTrial') syncChips('betaTrial');
  if (e.target.name) state.touched.add(e.target.name);
  refresh();
});
form.addEventListener('focusout', (e) => {
  const name = e.target?.name;
  // Radio buttons always have a value, so leaving one unanswered must not count as "touched".
  if (name && !MULTI[name] && name !== 'website' && e.target.type !== 'radio' && e.target.value !== '') {
    state.touched.add(name);
    refresh();
  }
});
form.addEventListener('submit', onSubmit);

onLangChange(() => {
  renderSubspecialties();
  renderAllChoices();
  refresh();
  const success = $('success');
  if (!success.hidden) $('success-title').textContent = t('success.title', { name: success.dataset.name || '' });
  const label = $('submit-btn').querySelector('.btn-label');
  label.textContent = t(label.dataset.i18n);
});

refresh();
autoGrow(els.currentNeeds);
autoGrow(els.desiredFeatures);
