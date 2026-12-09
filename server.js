import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

import { config, ROOT, MIN_PASSWORD_LENGTH } from './src/config.js';
import { PAGE_LANGS, langPath, renderSurveyPage, robotsTxt, sitemapXml } from './src/seo.js';
import { createBackend } from './src/backend.js';
import { buildInfo } from './src/build-info.js';
import { passwordProblem } from './src/auth.js';
import { buildExport } from './src/export/index.js';
import { makeBackup, sanitizeRecord, MAX_IMPORT_BATCH } from './src/backup.js';
import { validateSubmission } from './public/js/schema.js';
import { collectSecurity } from './src/security-info.js';
import { VISIT_ID, isCrawler, newVisit, applyVisitUpdate, markSubmitted } from './src/visits.js';
import { normalizeLang } from './public/js/i18n.js';

const PUBLIC_DIR = path.join(ROOT, 'public');
const VIEWS_DIR = path.join(ROOT, 'views');
const COOKIE = 'oai_admin';
// Version, build number and last update, shown in the page footer (see src/build-info.js).
const BUILD = buildInfo();

// Local files + memory on a normal server, Redis on Vercel (see src/backend.js).
const backend = createBackend();
if (!backend) {
  console.error(
    'No database is connected: on Vercel, add Upstash Redis to the project (Storage tab) so that ' +
      'KV_REST_API_URL and KV_REST_API_TOKEN are set, then redeploy. The API answers 503 until then.',
  );
}
const { store, credentials, sessions, loginGuard, submitLimiter, visits, visitLimiter, visitUpdateLimiter, ipCache } = backend || {};

/**
 * Makes sure an admin password exists (from ADMIN_PASSWORD on first use).
 * Resolves to { missing: true } while none can be set — on Redis without ADMIN_PASSWORD.
 */
let adminReady = null;
function ensureAdmin() {
  if (!adminReady) {
    adminReady = credentials.ensure(config.initialAdminPassword).then(
      (first) => {
        if (first?.missing) adminReady = null;
        return first;
      },
      (err) => {
        adminReady = null;
        throw err;
      },
    );
  }
  return adminReady;
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);

// ---------------------------------------------------------------------------
// Security headers (on Vercel, files in public/ get the same headers from vercel.json)
// ---------------------------------------------------------------------------
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

function sessionCookie(req, token, maxAgeSec) {
  const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSec}`];
  if (config.secureCookies || req.secure) parts.push('Secure');
  return parts.join('; ');
}

function getToken(req) {
  return parseCookies(req.headers.cookie)[COOKIE] || '';
}

function clientIp(req) {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

/** Wraps an async route so a rejected promise reaches the error handler. */
const handle = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Blocks cross-site state-changing requests (defence in depth on top of SameSite cookies). */
function sameOrigin(req, res, next) {
  if (!req.is('application/json')) return res.status(415).json({ error: 'json_required' });
  const source = req.get('origin') || req.get('referer');
  if (source) {
    try {
      if (new URL(source).host !== req.get('host')) return res.status(403).json({ error: 'forbidden_origin' });
    } catch {
      return res.status(403).json({ error: 'forbidden_origin' });
    }
  }
  next();
}

const requireAdmin = handle(async (req, res, next) => {
  const token = getToken(req);
  if (!(await sessions.touch(token))) {
    res.set('Set-Cookie', sessionCookie(req, '', 0));
    return res.status(401).json({ error: 'unauthorized' });
  }
  res.set('Set-Cookie', sessionCookie(req, token, config.sessionTtlMinutes * 60));
  req.adminToken = token;
  next();
});

const noStore = (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

// ---------------------------------------------------------------------------
// Pages & static assets
// ---------------------------------------------------------------------------
// The pages live in views/ (not public/) so that Vercel bundles them with the server function.
// The survey has one address per language — / (English), /ar, /fr — each rendered with that language's text.
const SURVEY_TEMPLATE = path.join(VIEWS_DIR, 'index.html');
const surveyCache = new Map();
function surveyPage(lang) {
  // Rendered once per language on Vercel; re-read locally so template edits show up at once.
  if (surveyCache.has(lang)) return surveyCache.get(lang);
  const html = renderSurveyPage(fs.readFileSync(SURVEY_TEMPLATE, 'utf8'), lang, { build: BUILD });
  if (config.onVercel) surveyCache.set(lang, html);
  return html;
}

app.get(PAGE_LANGS.map(langPath), (req, res) => {
  const pathLang = req.path.replace(/\/+$/, '').slice(1) || 'en';
  const query = new URL(req.originalUrl, 'http://localhost').searchParams;
  const queryLang = PAGE_LANGS.includes(query.get('lang')) ? query.get('lang') : null;
  const lang = queryLang || pathLang;
  // Old links such as /?lang=ar, and /ar/, move permanently to the language's own address.
  if (queryLang || req.path !== langPath(lang)) {
    query.delete('lang');
    const rest = query.toString();
    return res.redirect(301, langPath(lang) + (rest ? `?${rest}` : ''));
  }
  res.set({ 'Cache-Control': 'no-cache', 'Content-Language': lang });
  res.type('html').send(surveyPage(lang));
});

app.get([config.adminPath, `${config.adminPath}/`], (req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
  res.sendFile(path.join(VIEWS_DIR, 'admin.html'));
});

app.get('/robots.txt', (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.type('text/plain').send(robotsTxt());
});

app.get('/sitemap.xml', (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.type('application/xml').send(sitemapXml(BUILD.updatedAt));
});

// Ignored on Vercel, whose CDN serves public/ directly.
app.use(
  express.static(PUBLIC_DIR, {
    index: false,
    setHeaders(res, file) {
      // Fonts never change; everything else is revalidated (cheap 304s) so edits show up at once.
      if (/\.(woff2|ttf)$/.test(file)) res.set('Cache-Control', 'public, max-age=2592000, immutable');
      else res.set('Cache-Control', 'no-cache');
    },
  }),
);

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
const api = express.Router();
api.use(noStore);
api.use((req, res, next) => (backend ? next() : res.status(503).json({ error: 'storage_not_configured' })));
// Backup imports carry many records at once; everything else stays small. The large
// parser runs inside those routes, after the admin session is checked.
const BULK_PATHS = new Set(['/admin/backup/import', '/admin/backup/prune']);
const smallJson = express.json({ limit: '64kb' });
const bulkJson = express.json({ limit: '3mb' });
api.use((req, res, next) => (BULK_PATHS.has(req.path) ? next() : smallJson(req, res, next)));

api.post(
  '/responses',
  sameOrigin,
  handle(async (req, res) => {
    const body = req.body || {};
    // Honeypot: real users never see or fill this field.
    if (typeof body.website === 'string' && body.website.trim() !== '') {
      return res.status(201).json({ ok: true });
    }
    if (!(await submitLimiter.take(clientIp(req)))) return res.status(429).json({ error: 'rate_limited' });

    const { ok, errors, value } = validateSubmission(body);
    if (!ok) return res.status(422).json({ error: 'validation', fields: errors });
    if (await store.hasEmail(value.email)) return res.status(409).json({ error: 'duplicate' });

    const record = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      lang: normalizeLang(body.lang),
      ...value,
      // IP address, device, browser, location and VPN check: shown only in the admin dashboard.
      security: await collectSecurity(req, body.client, { cache: ipCache }),
    };
    // add() re-checks the email, in case two submissions arrive at the same moment.
    if (!(await store.add(record))) return res.status(409).json({ error: 'duplicate' });
    // The visit that led to this response is no longer an unregistered visitor.
    if (typeof body.visitId === 'string' && VISIT_ID.test(body.visitId)) {
      await visits.update(body.visitId, (v) => markSubmitted(v, record.id)).catch((err) => console.warn('Visit update failed:', err.message));
    }
    res.status(201).json({ ok: true });
  }),
);

// Visits of the survey page (dashboard "Visitors" tab). The page starts a visit when it opens and
// updates it (time on the page, progress) when it is hidden or closed. Nothing is shown to visitors.
api.post(
  '/visits',
  sameOrigin,
  handle(async (req, res) => {
    if (!config.visitTracking || isCrawler(req.get('user-agent'))) return res.status(204).end();
    if (!(await visitLimiter.take(`visit:${clientIp(req)}`))) return res.status(429).json({ error: 'rate_limited' });
    const body = req.body || {};
    const security = await collectSecurity(req, body.client, { cache: ipCache });
    const visit = newVisit({ id: crypto.randomUUID(), body, security, host: req.get('host') });
    await visits.add(visit);
    res.status(201).json({ id: visit.id });
  }),
);

api.post(
  '/visits/:id',
  sameOrigin,
  handle(async (req, res) => {
    const id = String(req.params.id);
    if (!config.visitTracking || !VISIT_ID.test(id)) return res.status(204).end();
    if (!(await visitUpdateLimiter.take(`visit-update:${clientIp(req)}`))) return res.status(429).json({ error: 'rate_limited' });
    const found = await visits.update(id, (v) => applyVisitUpdate(v, req.body || {}));
    res.status(found ? 204 : 404).end();
  }),
);

// ---------------------------------------------------------------------------
// Admin API
// ---------------------------------------------------------------------------
api.post(
  '/admin/login',
  sameOrigin,
  handle(async (req, res) => {
    const ip = clientIp(req);
    const locked = await loginGuard.lockedFor(ip);
    if (locked) return res.status(429).json({ error: 'locked', minutes: Math.ceil(locked / 60000) });

    if ((await ensureAdmin())?.missing) {
      console.error('Admin sign-in is not possible yet: set the ADMIN_PASSWORD environment variable and redeploy.');
      return res.status(503).json({ error: 'admin_not_configured' });
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const valid = password.length > 0 && password.length <= 200 && (await credentials.verify(password));
    if (!valid) {
      const lockMs = await loginGuard.fail(ip);
      if (lockMs) return res.status(429).json({ error: 'locked', minutes: Math.ceil(lockMs / 60000) });
      return res.status(401).json({ error: 'invalid' });
    }
    await loginGuard.succeed(ip);
    await sessions.destroy(getToken(req));
    const token = await sessions.create();
    res.set('Set-Cookie', sessionCookie(req, token, config.sessionTtlMinutes * 60));
    res.json({ ok: true });
  }),
);

api.post(
  '/admin/logout',
  sameOrigin,
  handle(async (req, res) => {
    await sessions.destroy(getToken(req));
    res.set('Set-Cookie', sessionCookie(req, '', 0));
    res.json({ ok: true });
  }),
);

api.get('/admin/session', requireAdmin, (req, res) => res.json({ ok: true }));

api.get(
  '/admin/responses',
  requireAdmin,
  handle(async (req, res) => {
    const rows = [...(await store.all())].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ responses: rows });
  }),
);

api.get(
  '/admin/visits',
  requireAdmin,
  handle(async (req, res) => {
    const rows = [...(await visits.all())].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    res.json({ visits: rows, tracking: config.visitTracking, max: config.visitsMax });
  }),
);

api.delete(
  '/admin/visits/:id',
  requireAdmin,
  handle(async (req, res) => {
    const origin = req.get('origin');
    if (origin && new URL(origin).host !== req.get('host')) return res.status(403).json({ error: 'forbidden_origin' });
    if (!(await visits.remove(String(req.params.id)))) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  }),
);

api.post(
  '/admin/visits/clear',
  sameOrigin,
  requireAdmin,
  handle(async (req, res) => {
    res.json({ removed: await visits.clear() });
  }),
);

api.delete(
  '/admin/responses/:id',
  requireAdmin,
  handle(async (req, res) => {
    const origin = req.get('origin');
    if (origin && new URL(origin).host !== req.get('host')) return res.status(403).json({ error: 'forbidden_origin' });
    const removed = await store.remove(String(req.params.id));
    if (!removed) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  }),
);

api.post(
  '/admin/password',
  sameOrigin,
  requireAdmin,
  handle(async (req, res) => {
    const { current, next: newPassword } = req.body || {};
    if (!(await credentials.verify(typeof current === 'string' ? current : ''))) {
      return res.status(403).json({ error: 'wrong_password' });
    }
    const problem = passwordProblem(newPassword);
    if (problem) return res.status(422).json({ error: problem, min: MIN_PASSWORD_LENGTH });
    await credentials.setPassword(newPassword);
    await sessions.destroyAllExcept(req.adminToken);
    res.json({ ok: true });
  }),
);

const EXPORT_TYPES = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

api.post(
  '/admin/export',
  sameOrigin,
  requireAdmin,
  handle(async (req, res) => {
    const { format, ids } = req.body || {};
    if (!EXPORT_TYPES[format]) return res.status(400).json({ error: 'bad_format' });
    if (!Array.isArray(ids) || ids.length > 100000) return res.status(400).json({ error: 'bad_ids' });

    const byId = new Map((await store.all()).map((r) => [r.id, r]));
    const rows = ids.map((id) => byId.get(id)).filter(Boolean);
    const lang = normalizeLang(req.body.lang);
    let timeZone = typeof req.body.timeZone === 'string' ? req.body.timeZone : 'UTC';
    try {
      new Intl.DateTimeFormat('en', { timeZone });
    } catch {
      timeZone = 'UTC';
    }

    let buffer;
    try {
      buffer = await buildExport(format, rows, { lang, timeZone });
    } catch (err) {
      // The reason is shown to the signed-in admin under the error message, to help fix it.
      console.error(`Export (${format}) failed:`, err);
      return res.status(500).json({ error: 'export_failed', detail: String(err?.message || err).slice(0, 240) });
    }
    const stamp = new Date().toISOString().slice(0, 10);
    res.set({
      'Content-Type': EXPORT_TYPES[format],
      'Content-Disposition': `attachment; filename="ophthalmology-ai-survey-${stamp}.${format}"`,
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }),
);

// ---------------------------------------------------------------------------
// Storage usage
// ---------------------------------------------------------------------------
// Data size of the Upstash free plan, as Vercel lists it for this database (Storage > Settings).
const UPSTASH_FREE_BYTES = 250 * 1024 * 1024;

api.get(
  '/admin/storage',
  requireAdmin,
  handle(async (req, res) => {
    const rows = await store.all();
    const dataBytes = Buffer.byteLength(JSON.stringify(rows));
    const usage = await store.usage();
    const limit = config.storageLimitBytes;
    let totalBytes;
    let usedBytes;
    let limitSource;
    let usedSource = 'measured';
    if (backend.kind === 'files') {
      usedBytes = usage.usedBytes;
      if (limit) {
        totalBytes = limit;
        limitSource = 'configured';
      } else if (usage.freeBytes !== null) {
        totalBytes = usedBytes + usage.freeBytes;
        limitSource = 'disk';
      } else {
        totalBytes = null;
        limitSource = 'unknown';
      }
    } else {
      usedBytes = usage.usedBytes;
      if (usedBytes === null) {
        // No INFO report: the responses plus the email index, roughly.
        usedBytes = dataBytes + rows.reduce((sum, r) => sum + String(r.email).length + String(r.id).length, 0);
        usedSource = 'estimated';
      }
      totalBytes = limit || UPSTASH_FREE_BYTES;
      limitSource = limit ? 'configured' : 'plan';
    }
    let availableBytes = totalBytes === null ? null : Math.max(0, totalBytes - usedBytes);
    // A configured limit can be larger than what the disk still has room for.
    if (availableBytes !== null && backend.kind === 'files' && usage.freeBytes !== null) {
      availableBytes = Math.min(availableBytes, usage.freeBytes);
    }
    res.json({
      backend: backend.kind,
      totalBytes,
      usedBytes,
      availableBytes,
      limitSource,
      usedSource,
      responses: rows.length,
      dataBytes,
      measuredAt: new Date().toISOString(),
    });
  }),
);

// ---------------------------------------------------------------------------
// Backup: export every response as JSON, import it here or on another server
// ---------------------------------------------------------------------------
api.get(
  '/admin/backup',
  requireAdmin,
  handle(async (req, res) => {
    const rows = [...(await store.all())].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const body = JSON.stringify(makeBackup(rows, req.get('host')), null, 2);
    const stamp = new Date().toISOString().slice(0, 10);
    res.set({
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="ophthalmology-ai-backup-${stamp}.json"`,
    });
    res.send(body);
  }),
);

api.post(
  '/admin/backup/import',
  sameOrigin,
  requireAdmin,
  bulkJson,
  handle(async (req, res) => {
    const { mode, records } = req.body || {};
    if (mode !== 'merge' && mode !== 'replace') return res.status(400).json({ error: 'bad_mode' });
    if (!Array.isArray(records) || records.length > MAX_IMPORT_BATCH) return res.status(400).json({ error: 'bad_records' });

    const valid = [];
    const invalid = [];
    records.forEach((raw, index) => {
      const checked = sanitizeRecord(raw);
      if (checked.ok) valid.push(checked.record);
      else invalid.push({ index, fields: Object.keys(checked.errors).slice(0, 6) });
    });
    const result = await store.importRecords(valid, { overwrite: mode === 'replace' });
    res.json({ ...result, invalid: invalid.length, invalidSamples: invalid.slice(0, 5), ids: valid.map((r) => r.id) });
  }),
);

// After a "replace" import: removes the responses that were not in the file.
api.post(
  '/admin/backup/prune',
  sameOrigin,
  requireAdmin,
  bulkJson,
  handle(async (req, res) => {
    const keep = req.body?.keep;
    if (!Array.isArray(keep) || !keep.length || keep.length > 200000 || !keep.every((id) => typeof id === 'string')) {
      return res.status(400).json({ error: 'bad_keep' });
    }
    res.json({ removed: await store.prune(new Set(keep)) });
  }),
);

api.use((req, res) => res.status(404).json({ error: 'not_found' }));

app.use('/api', api);

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------
app.use((req, res) => {
  res.status(404).type('text/plain').send('Not found');
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'bad_json' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'too_large' });
  console.error(err);
  res.status(500).json({ error: 'server_error' });
});

// ---------------------------------------------------------------------------
// Start (Vercel imports the app instead and runs it as a function)
// ---------------------------------------------------------------------------
async function start() {
  const first = await ensureAdmin();

  app.listen(config.port, config.host, () => {
    const base = `http://localhost:${config.port}`;
    console.log('');
    console.log('  Ophthalmology AI — Physician Survey');
    console.log(`  Survey:  ${base}/`);
    console.log(`  Admin:   ${base}${config.adminPath}`);
    console.log(`  Data:    ${backend.kind === 'redis' ? 'Redis (KV_REST_API_URL)' : config.dataDir}`);
    if (first?.generated) {
      console.log('');
      console.log('  ┌──────────────────────────────────────────────────────────────┐');
      console.log('  │  First run: an admin password was generated for you.         │');
      console.log(`  │  Password: ${first.password.padEnd(50)}│`);
      console.log('  │  Change it any time with:  npm run set-password              │');
      console.log('  └──────────────────────────────────────────────────────────────┘');
    }
    if (first?.missing) {
      console.log('');
      console.log('  No admin password yet: set ADMIN_PASSWORD (at least 10 characters) and restart.');
    }
    console.log('');
  });
}

if (!config.onVercel) {
  start().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

export default app;
