// Redis versions of the response store, admin password, sessions and rate limits.
// Used when the app runs on Vercel, where the disk is temporary and every request
// may reach a different server instance. Same method names as the local versions.
import crypto from 'node:crypto';
import { hashPassword, verifyPassword, passwordProblem } from './auth.js';
import { MIN_PASSWORD_LENGTH } from './config.js';

const K = {
  responses: 'oai:responses', // hash: id -> JSON record
  emails: 'oai:emails', // hash: email -> id (one response per email)
  admin: 'oai:admin', // hash: passwordHash, updatedAt
  sessions: 'oai:sessions', // set of session keys
  session: (key) => `oai:session:${key}`,
  fail: (ip) => `oai:login-fail:${ip}`,
  lock: (ip) => `oai:login-lock:${ip}`,
  rate: (key, window) => `oai:rate:${key}:${window}`,
};

export class RedisResponseStore {
  constructor(redis) {
    this.r = redis;
  }

  async all() {
    const flat = (await this.r.cmd('HGETALL', K.responses)) || [];
    const rows = [];
    for (let i = 1; i < flat.length; i += 2) rows.push(JSON.parse(flat[i]));
    return rows;
  }

  async hasEmail(email) {
    return (await this.r.cmd('HEXISTS', K.emails, String(email).toLowerCase())) === 1;
  }

  /** Saves the record; returns false if a response with this email already exists. */
  async add(record) {
    const claimed = await this.r.cmd('HSETNX', K.emails, String(record.email).toLowerCase(), record.id);
    if (claimed !== 1) return false;
    await this.r.cmd('HSET', K.responses, record.id, JSON.stringify(record));
    return record;
  }

  async remove(id) {
    const raw = await this.r.cmd('HGET', K.responses, id);
    if (!raw) return false;
    const { email } = JSON.parse(raw);
    await this.r.pipeline([
      ['HDEL', K.responses, id],
      ['HDEL', K.emails, String(email).toLowerCase()],
    ]);
    return true;
  }

  /**
   * Adds records from a backup file, in groups of 100 (one read and one write request each).
   * merge (overwrite = false): records whose id or email is already here are skipped.
   * replace (overwrite = true): the file wins — a record with the same id is updated and
   * another record holding the same email is removed (one response per email).
   */
  async importRecords(records, { overwrite = false } = {}) {
    const out = { added: 0, updated: 0, unchanged: 0, skipped: 0, removed: 0 };
    for (let start = 0; start < records.length; start += 100) {
      const batch = records.slice(start, start + 100);
      const found = await this.r.pipeline(batch.flatMap((rec) => [['HGET', K.responses, rec.id], ['HGET', K.emails, rec.email]]));
      // Current state, kept up to date while this group is applied: id -> stored JSON, email -> id.
      const byId = new Map();
      const byEmail = new Map();
      batch.forEach((rec, i) => {
        if (!byId.has(rec.id)) byId.set(rec.id, found[2 * i] || null);
        if (!byEmail.has(rec.email)) byEmail.set(rec.email, found[2 * i + 1] || null);
      });
      const writes = [];
      for (const rec of batch) {
        const json = JSON.stringify(rec);
        const current = byId.get(rec.id);
        const holder = byEmail.get(rec.email);
        if (!overwrite) {
          if (current || holder) {
            out.skipped++;
            continue;
          }
          out.added++;
        } else {
          if (current === json) {
            out.unchanged++;
            continue;
          }
          if (holder && holder !== rec.id) {
            writes.push(['HDEL', K.responses, holder]);
            byId.set(holder, null);
            out.removed++;
          }
          if (current) {
            let oldEmail = '';
            try {
              oldEmail = String(JSON.parse(current).email || '').toLowerCase();
            } catch {
              // unreadable old record: it is overwritten below
            }
            if (oldEmail && oldEmail !== rec.email && byEmail.get(oldEmail) !== null) {
              writes.push(['HDEL', K.emails, oldEmail]);
              byEmail.set(oldEmail, null);
            }
            out.updated++;
          } else {
            out.added++;
          }
        }
        writes.push(['HSET', K.responses, rec.id, json], ['HSET', K.emails, rec.email, rec.id]);
        byId.set(rec.id, json);
        byEmail.set(rec.email, rec.id);
      }
      if (writes.length) await this.r.pipeline(writes);
    }
    return out;
  }

  /** Deletes every record whose id is not in `keep` (a Set); returns how many went. */
  async prune(keep) {
    const flat = (await this.r.cmd('HGETALL', K.responses)) || [];
    const writes = [];
    let removed = 0;
    for (let i = 0; i < flat.length; i += 2) {
      if (keep.has(flat[i])) continue;
      writes.push(['HDEL', K.responses, flat[i]]);
      try {
        const email = String(JSON.parse(flat[i + 1]).email || '').toLowerCase();
        if (email) writes.push(['HDEL', K.emails, email]);
      } catch {
        // unreadable record: only its entry is removed
      }
      removed++;
    }
    for (let i = 0; i < writes.length; i += 500) await this.r.pipeline(writes.slice(i, i + 500));
    return removed;
  }

  /**
   * Space used by the whole database: MEMORY USAGE of every key (found with SCAN).
   * Upstash allows these commands even where INFO is blocked. usedBytes is null when
   * they fail, and the caller then estimates the size from the responses.
   */
  async usage() {
    try {
      const keys = [];
      let cursor = '0';
      do {
        const [next, batch] = await this.r.cmd('SCAN', cursor, 'COUNT', '1000');
        cursor = String(next);
        for (const k of batch || []) keys.push(k);
      } while (cursor !== '0' && keys.length < 200000);
      let usedBytes = 0;
      for (let i = 0; i < keys.length; i += 500) {
        const sizes = await this.r.pipeline(keys.slice(i, i + 500).map((k) => ['MEMORY', 'USAGE', k]));
        for (const size of sizes) usedBytes += Number(size) || 0; // a key that just expired gives null
      }
      return { usedBytes, keys: keys.length };
    } catch {
      return { usedBytes: null, keys: null };
    }
  }
}

export class RedisCredentials {
  constructor(redis) {
    this.r = redis;
  }

  async isConfigured() {
    return Boolean(await this.r.cmd('HGET', K.admin, 'passwordHash'));
  }

  async setPassword(password) {
    const hash = await hashPassword(password);
    await this.r.cmd('HSET', K.admin, 'passwordHash', hash, 'updatedAt', new Date().toISOString());
  }

  async verify(password) {
    return verifyPassword(password, await this.r.cmd('HGET', K.admin, 'passwordHash'));
  }

  /**
   * The first password comes from the ADMIN_PASSWORD environment variable
   * (a generated one could not be shown to anyone on a hosted server).
   * Later changes are made from the dashboard and stored here.
   */
  async ensure(initialPassword) {
    if (await this.isConfigured()) return null;
    if (!initialPassword) return { missing: true };
    if (passwordProblem(initialPassword)) throw new Error(`ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
    const hash = await hashPassword(initialPassword);
    await this.r.cmd('HSETNX', K.admin, 'passwordHash', hash);
    return { generated: false };
  }
}

export class RedisSessions {
  constructor(redis, ttlMinutes) {
    this.r = redis;
    this.ttlSec = ttlMinutes * 60;
    this.absoluteMax = 12 * 60 * 60 * 1000;
  }

  key(token) {
    // Only a hash of the token is stored.
    return crypto.createHash('sha256').update(String(token)).digest('base64url');
  }

  async create() {
    const token = crypto.randomBytes(32).toString('base64url');
    const key = this.key(token);
    await this.r.pipeline([
      ['SET', K.session(key), JSON.stringify({ created: Date.now() }), 'EX', this.ttlSec],
      ['SADD', K.sessions, key],
    ]);
    await this.prune();
    return token;
  }

  async touch(token) {
    if (!token) return false;
    const key = this.key(token);
    const raw = await this.r.cmd('GET', K.session(key));
    const s = raw ? JSON.parse(raw) : null;
    if (!s || Date.now() - s.created > this.absoluteMax) {
      await this.destroy(token);
      return false;
    }
    await this.r.cmd('EXPIRE', K.session(key), this.ttlSec);
    return true;
  }

  async destroy(token) {
    if (!token) return;
    const key = this.key(token);
    await this.r.pipeline([
      ['DEL', K.session(key)],
      ['SREM', K.sessions, key],
    ]);
  }

  async destroyAllExcept(token) {
    const keep = token ? this.key(token) : null;
    const keys = ((await this.r.cmd('SMEMBERS', K.sessions)) || []).filter((k) => k !== keep);
    await this.r.pipeline(keys.flatMap((k) => [['DEL', K.session(k)], ['SREM', K.sessions, k]]));
  }

  /** Drops expired sessions from the set. */
  async prune() {
    const keys = (await this.r.cmd('SMEMBERS', K.sessions)) || [];
    if (!keys.length) return;
    const alive = await this.r.pipeline(keys.map((k) => ['EXISTS', K.session(k)]));
    const dead = keys.filter((k, i) => alive[i] !== 1);
    if (dead.length) await this.r.cmd('SREM', K.sessions, ...dead);
  }
}

/** Locks an IP out after repeated failed logins (shared by all server instances). */
export class RedisLoginGuard {
  constructor(redis, { maxFailures = 5, windowMs = 15 * 60 * 1000, lockMs = 15 * 60 * 1000 } = {}) {
    this.r = redis;
    Object.assign(this, { maxFailures, windowMs, lockMs });
  }

  async lockedFor(ip) {
    const left = await this.r.cmd('PTTL', K.lock(ip));
    return left > 0 ? left : 0;
  }

  async fail(ip) {
    const count = await this.r.cmd('INCR', K.fail(ip));
    if (count === 1) await this.r.cmd('PEXPIRE', K.fail(ip), this.windowMs);
    if (count < this.maxFailures) return 0;
    await this.r.pipeline([
      ['SET', K.lock(ip), '1', 'PX', this.lockMs],
      ['DEL', K.fail(ip)],
    ]);
    return this.lockMs;
  }

  async succeed(ip) {
    await this.r.cmd('DEL', K.fail(ip), K.lock(ip));
  }
}

/** Fixed-window counter, e.g. for survey submissions per IP. */
export class RedisRateLimiter {
  constructor(redis, limit, windowMs) {
    this.r = redis;
    Object.assign(this, { limit, windowMs });
  }

  async take(key) {
    const k = K.rate(key, Math.floor(Date.now() / this.windowMs));
    const count = await this.r.cmd('INCR', k);
    if (count === 1) await this.r.cmd('PEXPIRE', k, this.windowMs);
    return count <= this.limit;
  }
}
