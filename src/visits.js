// Visits of the survey page, for the admin dashboard's "Visitors" tab: one record per browser tab
// that opened the survey (a reload continues the same visit), with the same security details as
// the responses (IP address, device, browser, location, VPN check, time on the page) plus how far
// the visitor got. What visitors type in the form is never sent. Visits that end with a response
// are marked as registered. Only the newest VISITS_MAX visits are kept.
import path from 'node:path';
import { JsonFile } from './store.js';
import { normalizeLang } from '../public/js/i18n.js';
import { sanitizeTiming } from './security-info.js';

export const VISIT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Search engines, link previews and site checkers: not visitors.
const CRAWLER =
  /googlebot|google-inspectiontool|adsbot|mediapartners-google|bingbot|bingpreview|yandex(?:bot|images)|baiduspider|duckduckbot|applebot|ahrefsbot|semrushbot|mj12bot|petalbot|bytespider|gptbot|oai-searchbot|claudebot|perplexitybot|amazonbot|facebookexternalhit|twitterbot|linkedinbot|slackbot|discordbot|telegrambot|crawler|spider|slurp|chrome-lighthouse|pagespeed|gtmetrix|pingdom|\+https?:\/\//i;
export const isCrawler = (ua) => CRAWLER.test(String(ua || ''));

const progressOf = (v) => (Number.isInteger(v) && v >= 0 && v <= 100 ? v : null);

/** "facebook.com/groups/…" from the page's referrer: host and path only, nothing for the site itself. */
export function cleanReferrer(raw, ownHost) {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const u = new URL(raw);
    if (!/^https?:$/.test(u.protocol) || u.host === ownHost) return null;
    return `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`.slice(0, 120);
  } catch {
    return null;
  }
}

export function newVisit({ id, body, security, host }) {
  const now = new Date().toISOString();
  return {
    id,
    startedAt: now,
    lastSeenAt: now,
    views: 1,
    lang: normalizeLang(body.lang),
    referrer: cleanReferrer(body.referrer, host),
    progress: progressOf(body.progress) ?? 0,
    submitted: false,
    responseId: null,
    security,
  };
}

/** Applies an update sent while the visitor is on the page (or leaving it). */
export function applyVisitUpdate(visit, body) {
  visit.lastSeenAt = new Date().toISOString();
  if (body.view === true) visit.views = Math.min((visit.views || 1) + 1, 999);
  const progress = progressOf(body.progress);
  if (progress !== null && !visit.submitted) visit.progress = progress;
  const timing = sanitizeTiming(body);
  if (timing?.durationMs !== null && timing?.durationMs !== undefined && visit.security) {
    // The time only grows; an older or replayed update cannot shorten it.
    if (timing.durationMs >= (visit.security.timing?.durationMs || 0)) visit.security.timing = timing;
  }
}

export function markSubmitted(visit, responseId) {
  visit.submitted = true;
  visit.responseId = responseId;
  visit.progress = 100;
  visit.lastSeenAt = new Date().toISOString();
}

// ---------------------------------------------------------------------------
// Local JSON file (normal server)
// ---------------------------------------------------------------------------
export class VisitStore {
  constructor(dataDir, max) {
    this.db = new JsonFile(path.join(dataDir, 'visits.json'), []);
    if (!Array.isArray(this.db.data)) throw new Error('visits.json must contain a JSON array.');
    this.max = max;
  }

  all() {
    return this.db.data;
  }

  add(visit) {
    return this.db.update((rows) => {
      rows.push(visit);
      if (rows.length > this.max) {
        rows.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
        rows.splice(0, rows.length - this.max);
      }
      return visit;
    });
  }

  /** Runs `change(visit)` on the stored visit; false when there is no such visit. */
  update(id, change) {
    return this.db.update((rows) => {
      const visit = rows.find((v) => v.id === id);
      if (!visit) return false;
      change(visit);
      return true;
    });
  }

  remove(id) {
    return this.db.update((rows) => {
      const i = rows.findIndex((v) => v.id === id);
      if (i === -1) return false;
      rows.splice(i, 1);
      return true;
    });
  }

  clear() {
    return this.db.update((rows) => {
      const removed = rows.length;
      rows.length = 0;
      return removed;
    });
  }
}

// ---------------------------------------------------------------------------
// Redis (Vercel): a hash of visits plus a sorted set by start time, to drop the oldest
// ---------------------------------------------------------------------------
const K = { visits: 'oai:visits', order: 'oai:visits:order', ipCheck: (ip) => `oai:ipcheck:${ip}` };

export class RedisVisitStore {
  constructor(redis, max) {
    this.r = redis;
    this.max = max;
  }

  async all() {
    const flat = (await this.r.cmd('HGETALL', K.visits)) || [];
    const rows = [];
    for (let i = 1; i < flat.length; i += 2) {
      try {
        rows.push(JSON.parse(flat[i]));
      } catch {
        // skip an unreadable entry
      }
    }
    return rows;
  }

  async add(visit) {
    const [, , count] = await this.r.pipeline([
      ['HSET', K.visits, visit.id, JSON.stringify(visit)],
      ['ZADD', K.order, Date.parse(visit.startedAt), visit.id],
      ['ZCARD', K.order],
    ]);
    if (count > this.max) {
      const old = (await this.r.cmd('ZRANGE', K.order, 0, count - this.max - 1)) || [];
      if (old.length) {
        await this.r.pipeline([
          ['HDEL', K.visits, ...old],
          ['ZREM', K.order, ...old],
        ]);
      }
    }
    return visit;
  }

  async update(id, change) {
    const raw = await this.r.cmd('HGET', K.visits, id);
    if (!raw) return false;
    const visit = JSON.parse(raw);
    change(visit);
    await this.r.cmd('HSET', K.visits, id, JSON.stringify(visit));
    return true;
  }

  async remove(id) {
    const [removed] = await this.r.pipeline([
      ['HDEL', K.visits, id],
      ['ZREM', K.order, id],
    ]);
    return removed === 1;
  }

  async clear() {
    const removed = await this.r.cmd('HLEN', K.visits);
    await this.r.cmd('DEL', K.visits, K.order);
    return removed;
  }
}

// ---------------------------------------------------------------------------
// Recent IP checks, so a visitor who comes back (or sends the survey) does not use another
// proxycheck.io lookup: 100 a day without a key.
// ---------------------------------------------------------------------------
const DAY = 24 * 60 * 60 * 1000;

export class MemoryIpCache {
  constructor(ttlMs = DAY, max = 5000) {
    Object.assign(this, { ttlMs, max });
    this.items = new Map();
  }

  async get(ip) {
    const hit = this.items.get(ip);
    if (!hit || Date.now() - hit.at > this.ttlMs) return null;
    return hit.value;
  }

  async set(ip, value) {
    if (this.items.size >= this.max) this.items.delete(this.items.keys().next().value);
    this.items.set(ip, { at: Date.now(), value });
  }
}

export class RedisIpCache {
  constructor(redis, ttlMs = DAY) {
    this.r = redis;
    this.ttlMs = ttlMs;
  }

  async get(ip) {
    const raw = await this.r.cmd('GET', K.ipCheck(ip));
    return raw ? JSON.parse(raw) : null;
  }

  async set(ip, value) {
    await this.r.cmd('SET', K.ipCheck(ip), JSON.stringify(value), 'PX', this.ttlMs);
  }
}
