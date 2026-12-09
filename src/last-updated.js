// Date of the developer's latest change to the site, shown in the page footer ("Last updated")
// and given to search engines. It is the date of the latest git commit:
//  - on Vercel, scripts/build-info.js stores it in src/build-info.json during each deploy
//    (the running site has no git history);
//  - on a normal server it is read from git directly.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BUILD_INFO_FILE = path.join(ROOT, 'src', 'build-info.json');

const iso = (v) => {
  const d = new Date(v);
  return v && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
};

/** Date of the latest commit, or null without git. */
export function lastCommitDate(cwd = ROOT) {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cI'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    });
    return iso(out.trim());
  } catch {
    return null;
  }
}

function fromBuildInfo() {
  try {
    return iso(JSON.parse(fs.readFileSync(BUILD_INFO_FILE, 'utf8')).updatedAt);
  } catch {
    return null;
  }
}

/** ISO date of the last update, or null when it cannot be found (the footer line is then hidden). */
export function lastUpdated() {
  return process.env.VERCEL ? fromBuildInfo() || lastCommitDate() : lastCommitDate() || fromBuildInfo();
}
