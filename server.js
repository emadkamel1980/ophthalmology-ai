import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

import { config, ROOT, MIN_PASSWORD_LENGTH } from './src/config.js';
import { PAGE_LANGS, langPath, renderSurveyPage, robotsTxt, sitemapXml } from './src/seo.js';
import { createBackend } from './src/backend.js';
import { passwordProblem } from './src/auth.js';
import { buildExport } from './src/export/index.js';
import { validateSubmission } from './public/js/schema.js';
import { normalizeLang } from './public/js/i18n.js';

const PUBLIC_DIR = path.join(ROOT, 'public');
const VIEWS_DIR = path.join(ROOT, 'views');
const COOKIE = 'oai_admin';

// Local files + memory on a normal server, Redis on Vercel (see src/backend.js).
const backend = createBackend();
if (!backend) {
  console.error(
    'No database is connected: on Vercel, add Upstash Redis to the project (Storage tab) so that ' +
      'KV_REST_API_URL and KV_REST_API_TOKEN are set, then redeploy. The API answers 503 until then.',
  );
}
const { store, credentials, sessions, loginGuard, submitLimiter } = backend || {};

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
  const html = renderSurveyPage(fs.readFileSync(SURVEY_TEMPLATE, 'utf8'), lang);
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
  res.type('application/xml').send(sitemapXml());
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
api.use(express.json({ limit: '64kb' }));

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
    };
    // add() re-checks the email, in case two submissions arrive at the same moment.
    if (!(await store.add(record))) return res.status(409).json({ error: 'duplicate' });
    res.status(201).json({ ok: true });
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

    const buffer = await buildExport(format, rows, { lang, timeZone });
    const stamp = new Date().toISOString().slice(0, 10);
    res.set({
      'Content-Type': EXPORT_TYPES[format],
      'Content-Disposition': `attachment; filename="ophthalmology-ai-survey-${stamp}.${format}"`,
      'Content-Length': buffer.length,
    });
    res.send(buffer);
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
