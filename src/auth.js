import crypto from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { JsonFile } from './store.js';
import { MIN_PASSWORD_LENGTH } from './config.js';

const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, SCRYPT.keylen, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: 64 * 1024 * 1024,
  });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const [algo, N, r, p, saltB64, keyB64] = stored.split('$');
  if (algo !== 'scrypt') return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(password.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  return crypto.timingSafeEqual(key, expected);
}

export function generatePassword() {
  // 18 random bytes → 24 URL-safe characters.
  return crypto.randomBytes(18).toString('base64url');
}

export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD_LENGTH) return 'tooShort';
  if (pw.length > 200) return 'tooLong';
  return null;
}

/** Persists the admin password hash in DATA_DIR/admin.json. */
export class AdminCredentials {
  constructor(dataDir) {
    this.file = new JsonFile(path.join(dataDir, 'admin.json'), {});
  }

  isConfigured() {
    return typeof this.file.data.passwordHash === 'string';
  }

  async setPassword(password) {
    const hash = await hashPassword(password);
    await this.file.update((d) => {
      d.passwordHash = hash;
      d.updatedAt = new Date().toISOString();
    });
  }

  verify(password) {
    return verifyPassword(password, this.file.data.passwordHash);
  }

  /**
   * On first start: use ADMIN_PASSWORD if given, otherwise generate a strong
   * password and print it once to the console.
   */
  async ensure(initialPassword) {
    if (this.isConfigured()) return null;
    if (initialPassword) {
      const problem = passwordProblem(initialPassword);
      if (problem) throw new Error(`ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
      await this.setPassword(initialPassword);
      return { generated: false };
    }
    const pw = generatePassword();
    await this.setPassword(pw);
    return { generated: true, password: pw };
  }
}

/** In-memory admin sessions with sliding expiry. */
export class SessionManager {
  constructor(ttlMinutes) {
    this.ttl = ttlMinutes * 60 * 1000;
    this.absoluteMax = 12 * 60 * 60 * 1000;
    this.sessions = new Map();
    setInterval(() => this.sweep(), 10 * 60 * 1000).unref();
  }

  create() {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    this.sessions.set(this.key(token), { created: now, expires: now + this.ttl });
    return token;
  }

  key(token) {
    // Only a hash of the token is kept in memory.
    return crypto.createHash('sha256').update(String(token)).digest('base64url');
  }

  touch(token) {
    if (!token) return false;
    const k = this.key(token);
    const s = this.sessions.get(k);
    const now = Date.now();
    if (!s || s.expires < now || now - s.created > this.absoluteMax) {
      this.sessions.delete(k);
      return false;
    }
    s.expires = now + this.ttl;
    return true;
  }

  destroy(token) {
    if (token) this.sessions.delete(this.key(token));
  }

  destroyAllExcept(token) {
    const keep = token ? this.key(token) : null;
    for (const k of this.sessions.keys()) if (k !== keep) this.sessions.delete(k);
  }

  sweep() {
    const now = Date.now();
    for (const [k, s] of this.sessions) {
      if (s.expires < now || now - s.created > this.absoluteMax) this.sessions.delete(k);
    }
  }
}

/** Locks an IP out after repeated failed logins. */
export class LoginGuard {
  constructor({ maxFailures = 5, windowMs = 15 * 60 * 1000, lockMs = 15 * 60 * 1000 } = {}) {
    Object.assign(this, { maxFailures, windowMs, lockMs });
    this.entries = new Map();
    setInterval(() => this.sweep(), 10 * 60 * 1000).unref();
  }

  /** Returns remaining lock time in ms (0 if not locked). */
  lockedFor(ip) {
    const e = this.entries.get(ip);
    if (!e || !e.lockedUntil) return 0;
    const left = e.lockedUntil - Date.now();
    if (left <= 0) {
      this.entries.delete(ip);
      return 0;
    }
    return left;
  }

  fail(ip) {
    const now = Date.now();
    let e = this.entries.get(ip);
    if (!e || now - e.first > this.windowMs) e = { first: now, count: 0, lockedUntil: 0 };
    e.count += 1;
    if (e.count >= this.maxFailures) e.lockedUntil = now + this.lockMs;
    this.entries.set(ip, e);
    return e.lockedUntil ? this.lockMs : 0;
  }

  succeed(ip) {
    this.entries.delete(ip);
  }

  sweep() {
    const now = Date.now();
    for (const [ip, e] of this.entries) {
      if ((e.lockedUntil && e.lockedUntil < now) || (!e.lockedUntil && now - e.first > this.windowMs)) {
        this.entries.delete(ip);
      }
    }
  }
}

/** Fixed-window counter, e.g. for survey submissions per IP. */
export class RateLimiter {
  constructor(limit, windowMs) {
    Object.assign(this, { limit, windowMs });
    this.hits = new Map();
    setInterval(() => this.sweep(), windowMs).unref();
  }

  take(key) {
    const now = Date.now();
    let h = this.hits.get(key);
    if (!h || now - h.start > this.windowMs) h = { start: now, count: 0 };
    h.count += 1;
    this.hits.set(key, h);
    return h.count <= this.limit;
  }

  sweep() {
    const now = Date.now();
    for (const [k, h] of this.hits) if (now - h.start > this.windowMs) this.hits.delete(k);
  }
}
