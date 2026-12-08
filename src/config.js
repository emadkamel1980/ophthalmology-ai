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
};

export const MIN_PASSWORD_LENGTH = 10;
