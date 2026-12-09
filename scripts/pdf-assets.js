// Copies the AI tool and manufacturer logos from public/img/ to assets/pdf-logos/ for the PDF export.
// Vercel serves public/ from its CDN and leaves it out of the server function, so the PDF export
// cannot read the logos there; files outside public/ (like views/ and assets/fonts/) are included.
// Vercel runs this before each deployment (buildCommand in vercel.json). A normal server does not
// need it: the PDF export reads public/img/ directly when assets/pdf-logos/ is missing.
//
// Usage: node scripts/pdf-assets.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'pdf-logos');

fs.rmSync(OUT, { recursive: true, force: true });
let files = 0;
for (const dir of ['ai', 'makers']) {
  const from = path.join(ROOT, 'public', 'img', dir);
  const to = path.join(OUT, dir);
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    if (!/\.(svg|png)$/i.test(name)) continue;
    fs.copyFileSync(path.join(from, name), path.join(to, name));
    files++;
  }
}
console.log(`PDF logos: ${files} files copied to assets/pdf-logos/`);
