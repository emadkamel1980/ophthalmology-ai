// "Visitors" tab of the admin dashboard: people who opened the survey page without sending it
// (or every visit, with the filter), with statistics and the same security details as responses.
import { fmtDate, fmtPct, LANGS } from './i18n.js';
import { t, getLang, h, icon } from './ui.js';
import { countryName, locationText, osText, browserText, deviceModel, networkText, vpnText, timingText, durationText } from './security-format.js';
import { securityWords, securityCell, securitySection, warnLine, vpnSuspected, badge, median, num } from './admin-security.js';

const $ = (id) => document.getElementById(id);
const pad = (x) => String(x).padStart(2, '0');
function localDay(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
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

const EMPTY_FILTERS = { q: '', show: 'not', vpn: '', device: '', from: '', to: '' };

/**
 * ctx: { api, handleError, toast, stat, bars, counts, pctOf, responses: () => rows,
 *        openResponse(id), showResponsesForIp(ip), onCount(n) }
 */
export function initVisitors(ctx) {
  const state = { rows: [], filtered: [], page: 1, pageSize: 25, filters: { ...EMPTY_FILTERS }, tracking: true, loaded: false, current: null };

  // -------------------------------------------------------------------------
  // Data
  // -------------------------------------------------------------------------
  async function load() {
    try {
      const data = await ctx.api('/api/admin/visits');
      state.rows = Array.isArray(data.visits) ? data.visits : [];
      state.tracking = data.tracking !== false;
      state.loaded = true;
      apply({ keepPage: true });
    } catch (err) {
      if (!ctx.handleError(err)) ctx.toast(t('err.server'));
    }
  }

  const unregistered = () => state.rows.filter((v) => !v.submitted);

  function apply({ keepPage = false } = {}) {
    const f = state.filters;
    const q = normalize(f.q);
    state.filtered = state.rows.filter((v) => {
      if (f.show === 'not' && v.submitted) return false;
      if (f.show === 'yes' && !v.submitted) return false;
      const s = v.security;
      if (f.vpn === 'yes' && !vpnSuspected(s)) return false;
      if (f.vpn === 'no' && s?.vpn?.status !== 'no') return false;
      if (f.device && s?.device?.type !== f.device) return false;
      const day = localDay(v.startedAt);
      if (f.from && day < f.from) return false;
      if (f.to && day > f.to) return false;
      if (q) {
        const hay = normalize([...securityWords(s), v.referrer].join(' '));
        if (!q.split(' ').every((part) => hay.includes(part))) return false;
      }
      return true;
    });
    const pages = Math.max(1, Math.ceil(state.filtered.length / state.pageSize));
    if (!keepPage) state.page = 1;
    state.page = Math.min(state.page, pages);
    ctx.onCount?.(unregistered().length);
    render();
  }

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------
  function render() {
    renderStats();
    renderCharts();
    renderTable();
    renderPager();
  }

  function renderStats() {
    const lang = getLang();
    const rows = state.filtered;
    const all = state.rows.length;
    const registered = state.rows.filter((v) => v.submitted).length;
    const vpn = rows.filter((v) => vpnSuspected(v.security)).length;
    const ips = new Set(rows.map((v) => v.security?.ip).filter(Boolean)).size;
    const time = median(rows.map((v) => v.security?.timing?.durationMs));
    const progress = median(rows.map((v) => v.progress));
    $('vis-stats').replaceChildren(
      ctx.stat(t('vis.stats.total'), num(unregistered().length), t('vis.stats.totalSub', { n: num(all), p: ctx.pctOf(registered, all) || fmtPct(lang, 0) })),
      ctx.stat(t('vis.stats.shown'), num(rows.length), t('vis.stats.uniqueIp', { n: num(ips) })),
      ctx.stat(t('vis.stats.vpn'), num(vpn), rows.length ? ctx.pctOf(vpn, rows.length) : null),
      ctx.stat(t('vis.stats.time'), time === null ? '—' : durationText(lang, time), null, true),
      ctx.stat(t('vis.stats.progress'), progress === null ? '—' : fmtPct(lang, progress / 100)),
    );
  }

  function renderCharts() {
    const lang = getLang();
    const rows = state.filtered;
    const unknown = t('sec.unknownValue');
    const chart = (id, pick, label) => ctx.bars($(id), ctx.counts(rows, (v) => [pick(v.security) || '?']).slice(0, 8), rows.length, (k) => (k === '?' ? unknown : label(k)));
    chart('vis-chart-country', (s) => s?.location?.country, (k) => countryName(lang, k));
    chart('vis-chart-device', (s) => s?.device?.type, (k) => t(`devtype.${k}`));
    chart('vis-chart-os', (s) => s?.os?.name, (k) => k);
    chart('vis-chart-browser', (s) => s?.browser?.name, (k) => k);
  }

  const statusBadge = (v) => (v.submitted ? badge('is-ok', 'check', t('vis.status.yes')) : badge('is-warn', null, t('vis.status.no')));

  function progressBar(pct) {
    const fill = h('div', { class: 'bar-fill' });
    fill.style.setProperty('--w', `${Math.max(2, pct || 0)}%`);
    return h('div', { class: 'vis-progress' }, h('span', { class: 'vis-progress-val', text: fmtPct(getLang(), (pct || 0) / 100) }), h('div', { class: 'bar-track' }, fill));
  }

  const COLUMNS = ['col.index', 'vis.col.started', 'vis.col.visitor', 'sec.location', 'sec.network', 'vis.col.progress', 'vis.col.views', 'vis.col.status'];

  function renderTable() {
    const lang = getLang();
    const { filtered, page, pageSize } = state;
    const start = (page - 1) * pageSize;
    $('vis-thead').replaceChildren(...COLUMNS.map((k) => h('th', { scope: 'col', text: t(k) })));
    $('vis-tbody').replaceChildren(
      ...filtered.slice(start, start + pageSize).map((v, i) => {
        const s = v.security;
        const tr = h(
          'tr',
          { tabindex: '0', dataset: { id: v.id } },
          h('td', { class: 'num', text: num(start + i + 1) }),
          h('td', { class: 'date', 'data-label': t('vis.col.started'), text: fmtDate(lang, v.startedAt) }),
          h('td', { class: 'security', 'data-label': t('vis.col.visitor') }, securityCell(s)),
          h('td', { 'data-label': t('sec.location') }, h('span', { text: (s && locationText(lang, s)) || '—' })),
          h('td', { 'data-label': t('sec.network') }, h('bdi', { class: 'small', text: (s && networkText(s)) || '—' })),
          h('td', { 'data-label': t('vis.col.progress') }, progressBar(v.progress)),
          h('td', { class: 'num-cell', 'data-label': t('vis.col.views'), text: num(v.views || 1) }),
          h('td', { 'data-label': t('vis.col.status') }, statusBadge(v)),
        );
        return tr;
      }),
    );
    $('vis-empty').hidden = filtered.length > 0;
    $('vis-empty-text').textContent = !state.tracking ? t('vis.off') : state.rows.length ? t('vis.empty') : t('vis.noData');
    $('vis-count').textContent = t('vis.count', { shown: num(filtered.length), total: num(state.rows.length) });
    $('vis-clear').disabled = state.rows.length === 0;
    $('vis-csv').disabled = filtered.length === 0;
  }

  function renderPager() {
    const pages = Math.max(1, Math.ceil(state.filtered.length / state.pageSize));
    $('vis-page-info').textContent = t('page.of', { p: num(state.page), n: num(pages) });
    $('vis-page-prev').disabled = state.page <= 1;
    $('vis-page-next').disabled = state.page >= pages;
    $('vis-pager').hidden = state.filtered.length === 0;
  }

  function renderFilterOptions() {
    const fill = (id, options) => {
      const sel = $(id);
      const value = sel.value;
      sel.replaceChildren(...options.map(([v, key]) => h('option', { value: v, text: t(key) })));
      sel.value = options.some(([v]) => v === value) ? value : options[0][0];
    };
    fill('vis-show', [
      ['not', 'vis.show.not'],
      ['all', 'vis.show.all'],
      ['yes', 'vis.show.yes'],
    ]);
    fill('vis-vpn', [
      ['', 'vis.vpn.all'],
      ['yes', 'vis.vpn.yes'],
      ['no', 'vpn.none'],
    ]);
    fill('vis-device', [
      ['', 'vis.device.all'],
      ['desktop', 'devtype.desktop'],
      ['mobile', 'devtype.mobile'],
      ['tablet', 'devtype.tablet'],
    ]);
  }

  // -------------------------------------------------------------------------
  // Details window
  // -------------------------------------------------------------------------
  function ipNotes(v) {
    const ip = v.security?.ip;
    if (!ip) return [];
    const notes = [];
    const others = state.rows.filter((x) => x.id !== v.id && x.security?.ip === ip).length;
    if (others) {
      notes.push(
        warnLine(t('vis.otherVisits', { n: num(others) }), t('sec.showSameIp'), () => {
          $('visit-dialog').close();
          showIp(ip, 'all');
        }),
      );
    }
    const responses = ctx.responses().filter((r) => r.security?.ip === ip).length;
    if (responses) {
      notes.push(
        warnLine(t('vis.ipResponses', { n: num(responses) }), t('sec.showSameIp'), () => {
          $('visit-dialog').close();
          ctx.showResponsesForIp(ip);
        }),
      );
    }
    return notes;
  }

  function renderDetail() {
    const v = state.current;
    if (!v) return;
    const lang = getLang();
    const row = (label, ...value) => [h('dt', { text: t(label) }), h('dd', {}, ...value)];
    const response = v.responseId ? ctx.responses().find((r) => r.id === v.responseId) : null;
    let openBtn = null;
    if (response) {
      openBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-sm' }, icon('eye'), h('span', { text: t('vis.openResponse') }));
      openBtn.addEventListener('click', () => {
        $('visit-dialog').close();
        ctx.openResponse(response.id);
      });
    }
    $('visit-title').replaceChildren(h('bdi', { dir: 'ltr', text: v.security?.ip || t('sec.unknownValue') }));
    $('visit-body').replaceChildren(
      h(
        'dl',
        { class: 'detail-grid' },
        row('vis.col.status', h('div', { class: 'sec-flex' }, statusBadge(v), response ? h('bdi', { text: response.name }) : null, openBtn)),
        row('vis.col.started', fmtDate(lang, v.startedAt)),
        row('vis.detail.lastSeen', fmtDate(lang, v.lastSeenAt)),
        row('vis.col.progress', progressBar(v.progress)),
        row('vis.col.views', num(v.views || 1)),
        row('col.lang', LANGS[v.lang]?.label || v.lang || '—'),
        row('vis.detail.referrer', v.referrer ? h('span', { dir: 'ltr', class: 'ltr', text: v.referrer }) : t('vis.direct')),
      ),
      securitySection(v.security, { ipNotes: ipNotes(v), note: 'vis.secNote', durationLabel: 'vis.duration' }),
    );
  }

  function openDetail(id) {
    state.current = state.rows.find((v) => v.id === id) || null;
    if (!state.current) return;
    renderDetail();
    $('visit-dialog').showModal();
  }

  async function deleteCurrent() {
    const v = state.current;
    if (!v || !window.confirm(t('vis.confirmDelete'))) return;
    try {
      await ctx.api(`/api/admin/visits/${encodeURIComponent(v.id)}`, { method: 'DELETE' });
      state.rows = state.rows.filter((x) => x.id !== v.id);
      state.current = null;
      $('visit-dialog').close();
      apply({ keepPage: true });
      ctx.toast(t('vis.deleted'));
    } catch (err) {
      if (!ctx.handleError(err)) ctx.toast(t('err.server'));
    }
  }

  async function clearAll() {
    if (!state.rows.length || !window.confirm(t('vis.confirmClear', { n: num(state.rows.length) }))) return;
    try {
      const { removed } = await ctx.api('/api/admin/visits/clear', { method: 'POST', body: {} });
      state.rows = [];
      apply();
      ctx.toast(t('vis.cleared', { n: num(removed || 0) }));
    } catch (err) {
      if (!ctx.handleError(err)) ctx.toast(t('err.server'));
    }
  }

  // -------------------------------------------------------------------------
  // CSV of the visits shown (UTF-8 with BOM, so Excel shows Arabic correctly)
  // -------------------------------------------------------------------------
  function exportCsv() {
    const lang = getLang();
    const cell = (value) => {
      let s = value == null ? '' : String(value);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never run as a spreadsheet formula
      return `"${s.replace(/"/g, '""')}"`;
    };
    const cols = [
      ['vis.col.started', (v) => fmtDate(lang, v.startedAt)],
      ['vis.detail.lastSeen', (v) => fmtDate(lang, v.lastSeenAt)],
      ['vis.col.status', (v) => t(v.submitted ? 'vis.status.yes' : 'vis.status.no')],
      ['vis.col.progress', (v) => `${v.progress || 0}%`],
      ['vis.col.views', (v) => v.views || 1],
      ['vis.duration', (v) => timingText(lang, v.security)],
      ['sec.ip', (v) => v.security?.ip],
      ['sec.location', (v) => v.security && locationText(lang, v.security)],
      ['sec.network', (v) => networkText(v.security)],
      ['sec.vpn', (v) => v.security && vpnText(lang, v.security)],
      ['sec.deviceType', (v) => (v.security?.device?.type ? t(`devtype.${v.security.device.type}`) : '')],
      ['sec.device', (v) => deviceModel(v.security)],
      ['sec.os', (v) => osText(v.security)],
      ['sec.browser', (v) => browserText(v.security)],
      ['sec.automated', (v) => (v.security?.automated ? t('vpn.yes') : '')],
      ['vis.detail.referrer', (v) => v.referrer],
      ['col.lang', (v) => LANGS[v.lang]?.label || v.lang],
      ['sec.ua', (v) => v.security?.userAgent],
    ];
    const lines = [cols.map(([k]) => cell(t(k))).join(','), ...state.filtered.map((v) => cols.map(([, get]) => cell(get(v))).join(','))];
    const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `ophthalmology-ai-visitors-${localDay(new Date().toISOString())}.csv` });
    document.body.append(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------
  function showIp(ip, show = 'all') {
    state.filters = { ...EMPTY_FILTERS, q: ip, show };
    syncInputs();
    ctx.showTab('visitors');
    apply();
    $('vis-q').closest('.table-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function syncInputs() {
    const f = state.filters;
    $('vis-q').value = f.q;
    $('vis-show').value = f.show;
    $('vis-vpn').value = f.vpn;
    $('vis-device').value = f.device;
    $('vis-from').value = f.from;
    $('vis-to').value = f.to;
  }

  function bind() {
    let qTimer;
    $('vis-q').addEventListener('input', (e) => {
      clearTimeout(qTimer);
      qTimer = setTimeout(() => {
        state.filters.q = e.target.value;
        apply();
      }, 150);
    });
    for (const [id, key] of [
      ['vis-show', 'show'],
      ['vis-vpn', 'vpn'],
      ['vis-device', 'device'],
      ['vis-from', 'from'],
      ['vis-to', 'to'],
    ]) {
      $(id).addEventListener('change', (e) => {
        state.filters[key] = e.target.value;
        apply();
      });
    }
    $('vis-reset').addEventListener('click', () => {
      state.filters = { ...EMPTY_FILTERS };
      syncInputs();
      apply();
    });
    $('vis-refresh').addEventListener('click', () => load());
    $('vis-clear').addEventListener('click', clearAll);
    $('vis-csv').addEventListener('click', exportCsv);
    $('vis-page-size').addEventListener('change', (e) => {
      state.pageSize = Number(e.target.value) || 25;
      apply();
    });
    $('vis-page-prev').addEventListener('click', () => {
      state.page = Math.max(1, state.page - 1);
      renderTable();
      renderPager();
    });
    $('vis-page-next').addEventListener('click', () => {
      state.page += 1;
      apply({ keepPage: true });
    });
    const tbody = $('vis-tbody');
    tbody.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-id]');
      if (tr) openDetail(tr.dataset.id);
    });
    tbody.addEventListener('keydown', (e) => {
      const tr = e.target.closest('tr[data-id]');
      if (tr && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        openDetail(tr.dataset.id);
      }
    });
    $('visit-delete').addEventListener('click', deleteCurrent);
  }

  return {
    /** Builds the filters and connects the controls (after the language preference is loaded). */
    setup() {
      renderFilterOptions();
      bind();
    },
    load,
    /** Unregistered visits from this IP address (for the response details window). */
    countByIp: (ip) => state.rows.filter((v) => !v.submitted && v.security?.ip === ip).length,
    showIp: (ip) => showIp(ip, 'not'),
    rerender() {
      renderFilterOptions();
      if (state.loaded) render();
      if ($('visit-dialog').open) renderDetail();
    },
  };
}
