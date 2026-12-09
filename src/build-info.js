// Build details shown in the page footer (see CHANGELOG.md):
//  - version:   "version" in package.json, raised with each release;
//  - build:     the number of commits since the project began, so it grows by itself with every update;
//  - commit:    the latest commit id;
//  - updatedAt: date and time of the latest commit ("Last updated by the developer").
// On Vercel the running site has no git history, so scripts/build-info.js stores these details in
// src/build-info.json during each deploy. On a normal server they are read from git directly.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BUILD_INFO_FILE = path.join(ROOT, 'src', 'build-info.json');

const VERSION_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const COMMIT_RE = /^[0-9a-f]{7,40}$/;

const iso = (v) => {
  const d = new Date(v);
  return v && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
};

/** Output of a git command, or null without git (or outside a repository). */
export function git(args, { cwd = ROOT, timeout = 5000 } = {}) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout }).trim();
  } catch {
    return null;
  }
}

export function packageVersion(root = ROOT) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version || null;
  } catch {
    return null;
  }
}

/**
 * Details read from git. `build` stays null in a shallow clone (only the latest commits are
 * present there, so counting them would give a wrong build number).
 */
export function fromGit(cwd = ROOT) {
  const shallow = git(['rev-parse', '--is-shallow-repository'], { cwd }) === 'true';
  const count = shallow ? null : Number(git(['rev-list', '--count', 'HEAD'], { cwd }));
  return {
    updatedAt: iso(git(['log', '-1', '--format=%cI'], { cwd })),
    commit: git(['rev-parse', 'HEAD'], { cwd }),
    build: Number.isInteger(count) && count > 0 ? count : null,
    shallow,
  };
}

function fromFile() {
  try {
    return JSON.parse(fs.readFileSync(BUILD_INFO_FILE, 'utf8'));
  } catch {
    return {};
  }
}

/** Keeps only well-formed values; anything missing is null (its part of the footer is then hidden). */
export function normalize(info = {}) {
  const build = Number(info.build);
  const commit = typeof info.commit === 'string' ? info.commit.toLowerCase() : '';
  return {
    version: typeof info.version === 'string' && VERSION_RE.test(info.version) ? info.version : null,
    build: Number.isInteger(build) && build > 0 ? build : null,
    commit: COMMIT_RE.test(commit) ? commit : null,
    updatedAt: iso(info.updatedAt),
  };
}

/** Version, build number, commit and last update of the running site. */
export function buildInfo() {
  const file = fromFile();
  const fresh = () => ({ version: packageVersion(), ...fromGit() });
  // On Vercel the stored file is the only source; elsewhere git is current and the file is a fallback.
  const primary = process.env.VERCEL ? file : fresh();
  const secondary = process.env.VERCEL ? fresh() : file;
  const pick = (k) => primary[k] ?? secondary[k] ?? null;
  return normalize({ version: pick('version'), build: pick('build'), commit: pick('commit'), updatedAt: pick('updatedAt') });
}
