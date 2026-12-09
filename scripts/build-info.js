// Stores the site's version, build number, commit and last update in src/build-info.json, for the
// page footer. Vercel runs it before each deployment (buildCommand in vercel.json).
//
// The build number is the number of commits since the project began. Vercel checks out only the
// latest commits (a shallow clone), so the script first asks git for the full history; if that is
// not possible it asks GitHub for the count (the repository is public). Without either, the build
// number is left out and the footer shows the version alone.
//
// Usage: node scripts/build-info.js [repository folder]   (default: this project)
import fs from 'node:fs';
import { BUILD_INFO_FILE, fromGit, git, packageVersion, normalize } from '../src/build-info.js';

const cwd = process.argv[2] || undefined;

/** Number of commits up to `sha`, from the GitHub API (null if it cannot be read). */
async function githubCommitCount(owner, repo, sha) {
  try {
    const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?sha=${encodeURIComponent(sha)}&per_page=1`;
    const res = await fetch(url, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ophthalmology-ai-survey-build' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const last = /[?&]page=(\d+)>;\s*rel="last"/.exec(res.headers.get('link') || '');
    if (last) return Number(last[1]);
    const list = await res.json();
    return Array.isArray(list) ? list.length : null;
  } catch {
    return null;
  }
}

let info = fromGit(cwd);
let buildSource = info.build ? 'git' : null;

if (!info.build && info.shallow) {
  // Fetch the rest of the history, then count again.
  git(['fetch', '--unshallow', '--quiet'], { cwd, timeout: 60000 });
  info = fromGit(cwd);
  if (info.build) buildSource = 'git (full history fetched)';
}

const env = process.env;
const commit = info.commit || env.VERCEL_GIT_COMMIT_SHA || null;
if (!info.build && commit && env.VERCEL_GIT_PROVIDER === 'github' && env.VERCEL_GIT_REPO_OWNER && env.VERCEL_GIT_REPO_SLUG) {
  const count = await githubCommitCount(env.VERCEL_GIT_REPO_OWNER, env.VERCEL_GIT_REPO_SLUG, commit);
  if (count) {
    info.build = count;
    buildSource = 'GitHub API';
  }
}

let updatedSource = 'git commit';
if (!info.updatedAt) {
  info.updatedAt = new Date().toISOString();
  updatedSource = 'build time';
}

const out = normalize({ version: packageVersion(cwd), build: info.build, commit, updatedAt: info.updatedAt });
fs.writeFileSync(BUILD_INFO_FILE, `${JSON.stringify({ ...out, buildSource, updatedSource }, null, 2)}\n`);
console.log(
  `Version ${out.version ?? '(none)'} · build ${out.build ?? '(unknown)'} (${buildSource ?? 'not available'})` +
    ` · commit ${out.commit ? out.commit.slice(0, 7) : '(unknown)'} · last update ${out.updatedAt} (${updatedSource})`,
);
