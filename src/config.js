import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Load .env from the project root if present (Node >= 20.12).
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const int = (v, d) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : d;
};

function megabytes(v) {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1024 * 1024) : null;
}

function parseTrustProxy(v) {
  if (v === undefined || v === '') return false;
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^\d+$/.test(v)) return Number(v);
  return v; // e.g. "loopback" or a list of IPs
}

let adminPath = (process.env.ADMIN_PATH || '/admin').trim();
if (!adminPath.startsWith('/')) adminPath = `/${adminPath}`;
adminPath = adminPath.replace(/\/+$/, '') || '/admin';

// On Vercel the app always sits behind Vercel's HTTPS proxy, which sets X-Forwarded-For itself.
const onVercel = Boolean(process.env.VERCEL);

export const config = {
  onVercel,
  port: int(process.env.PORT, 3000),
  host: process.env.HOST || '0.0.0.0',
  dataDir: path.resolve(ROOT, process.env.DATA_DIR || 'data'),
  adminPath,
  initialAdminPassword: process.env.ADMIN_PASSWORD || '',
  sessionTtlMinutes: int(process.env.SESSION_TTL_MINUTES, 120),
  trustProxy: process.env.TRUST_PROXY ? parseTrustProxy(process.env.TRUST_PROXY) : onVercel,
  // Force the "Secure" cookie flag (recommended in production behind HTTPS).
  secureCookies: process.env.SECURE_COOKIES ? process.env.SECURE_COOKIES === 'true' : onVercel,
  submitLimitPerHour: int(process.env.SUBMIT_LIMIT_PER_HOUR, 20),
  // Space set aside for the data, shown on the dashboard. Optional: without it the total is
  // the database's own limit (Upstash free plan: 256 MB) or, with local files, the free disk.
  storageLimitBytes: megabytes(process.env.STORAGE_LIMIT_MB),
  // Security details recorded with each response (see src/security-info.js).
  // VPN / proxy check on proxycheck.io (only the IP address is sent): on unless IP_CHECK=off.
  ipCheck: (process.env.IP_CHECK || 'on').toLowerCase() !== 'off',
  // Optional free proxycheck.io key: 1,000 checks a day instead of 100.
  proxycheckKey: (process.env.PROXYCHECK_API_KEY || '').trim(),
  ipCheckTimeoutMs: int(process.env.IP_CHECK_TIMEOUT_MS, 2500),
  // Location headers added by the hosting platform: "vercel", "cloudflare" or "none". Only trust
  // them behind that platform, as anyone can send these headers to a server reached directly.
  geoHeaders: (process.env.GEO_HEADERS || (onVercel ? 'vercel' : 'none')).toLowerCase(),
  // Visits of the survey page ("Visitors" tab of the dashboard): on unless VISIT_TRACKING=off.
  visitTracking: (process.env.VISIT_TRACKING || 'on').toLowerCase() !== 'off',
  visitsMax: int(process.env.VISITS_MAX, 3000), // only the newest visits are kept
  visitLimitPerHour: int(process.env.VISIT_LIMIT_PER_HOUR, 60), // new visits per IP address
};

export const MIN_PASSWORD_LENGTH = 10;
