// Minimal client for the Upstash Redis REST API (used on Vercel), with no extra dependency.
// Vercel's Upstash integration sets KV_REST_API_URL / KV_REST_API_TOKEN; the
// UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN names work too.

export function redisFromEnv(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return new RedisRest(url, token);
}

export class RedisRest {
  constructor(url, token) {
    this.url = String(url).replace(/\/+$/, '');
    this.token = token;
  }

  async send(path, body) {
    const res = await fetch(this.url + path, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || data === null) throw new Error(`Redis request failed (HTTP ${res.status}${data?.error ? `: ${data.error}` : ''})`);
    return data;
  }

  /** Runs one command, e.g. cmd('HSET', 'key', 'field', 'value'), and returns its result. */
  async cmd(...args) {
    const data = await this.send('', args.map(String));
    if (data.error) throw new Error(`Redis: ${data.error}`);
    return data.result;
  }

  /** Runs several commands in one request (not atomic) and returns their results in order. */
  async pipeline(commands) {
    if (!commands.length) return [];
    const data = await this.send('/pipeline', commands.map((c) => c.map(String)));
    return data.map((item) => {
      if (item.error) throw new Error(`Redis: ${item.error}`);
      return item.result;
    });
  }
}
