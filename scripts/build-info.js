// Stores the date of the latest change in src/build-info.json, for the page footer's "Last updated".
// Vercel runs it before each deployment (buildCommand in vercel.json). The date is that of the
// latest git commit; if git is not available during the build, the build time is used instead.
import fs from 'node:fs';
import { BUILD_INFO_FILE, lastCommitDate } from '../src/last-updated.js';

let updatedAt = lastCommitDate();
let source = 'git commit';
if (!updatedAt) {
  updatedAt = new Date().toISOString();
  source = 'build time';
}
fs.writeFileSync(BUILD_INFO_FILE, `${JSON.stringify({ updatedAt, source }, null, 2)}\n`);
console.log(`Last update: ${updatedAt} (${source})`);
