// Sets (or resets) the admin password.
//   npm run set-password                 → prompts for the password (hidden)
//   npm run set-password -- "MyNewPass"  → non-interactive
// Restart the server afterwards so existing sessions are dropped.
// With KV_REST_API_URL and KV_REST_API_TOKEN set (copy them from the Vercel project),
// it changes the password of the site on Vercel instead and signs everyone out.
import readline from 'node:readline';
import { config, MIN_PASSWORD_LENGTH } from '../src/config.js';
import { AdminCredentials, passwordProblem } from '../src/auth.js';
import { redisFromEnv } from '../src/redis.js';
import { RedisCredentials, RedisSessions } from '../src/redis-store.js';

function ask(question, hidden) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => {
        if (s.includes(question)) rl.output.write(s);
        else rl.output.write('*'.repeat(s.length ? 1 : 0));
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
  });
}

let password = process.argv[2];
if (!password) {
  password = await ask(`New admin password (min ${MIN_PASSWORD_LENGTH} characters): `, true);
  const again = await ask('Repeat password: ', true);
  if (password !== again) {
    console.error('Passwords do not match.');
    process.exit(1);
  }
}

if (passwordProblem(password)) {
  console.error(`The password must be between ${MIN_PASSWORD_LENGTH} and 200 characters.`);
  process.exit(1);
}

const redis = redisFromEnv();
if (redis) {
  await new RedisCredentials(redis).setPassword(password);
  await new RedisSessions(redis, config.sessionTtlMinutes).destroyAllExcept(null);
  console.log('Admin password updated in Redis (the hosted site). All admin sessions were signed out.');
} else {
  const creds = new AdminCredentials(config.dataDir);
  await creds.setPassword(password);
  console.log(`Admin password updated (${config.dataDir}). Restart the server to sign out existing sessions.`);
}
