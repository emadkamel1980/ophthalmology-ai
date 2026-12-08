// Picks where responses, the admin password, sessions and rate limits live:
//  - Redis (Upstash) when KV_REST_API_URL / KV_REST_API_TOKEN are set — needed on Vercel;
//  - otherwise local JSON files in DATA_DIR plus in-memory sessions (a normal server).
// Returns null on Vercel without Redis: its disk is temporary, so nothing could be kept.
import { config } from './config.js';
import { ResponseStore } from './store.js';
import { AdminCredentials, SessionManager, LoginGuard, RateLimiter } from './auth.js';
import { redisFromEnv } from './redis.js';
import { RedisResponseStore, RedisCredentials, RedisSessions, RedisLoginGuard, RedisRateLimiter } from './redis-store.js';

const HOUR = 60 * 60 * 1000;

export function createBackend(env = process.env) {
  const redis = redisFromEnv(env);
  if (redis) {
    return {
      kind: 'redis',
      store: new RedisResponseStore(redis),
      credentials: new RedisCredentials(redis),
      sessions: new RedisSessions(redis, config.sessionTtlMinutes),
      loginGuard: new RedisLoginGuard(redis),
      submitLimiter: new RedisRateLimiter(redis, config.submitLimitPerHour, HOUR),
    };
  }
  if (env.VERCEL) return null;
  return {
    kind: 'files',
    store: new ResponseStore(config.dataDir),
    credentials: new AdminCredentials(config.dataDir),
    sessions: new SessionManager(config.sessionTtlMinutes),
    loginGuard: new LoginGuard(),
    submitLimiter: new RateLimiter(config.submitLimitPerHour, HOUR),
  };
}
