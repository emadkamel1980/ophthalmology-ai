// Draws the AI tool and device manufacturer logos into a PDFKit document.
// PDFKit cannot embed SVG files, so this reads the small subset our logos use:
// <path> with solid or gradient fills (fill-rule, fill-opacity), and
// userSpaceOnUse <linearGradient>/<radialGradient> with stops and a matrix() transform.
// PNG logos are embedded as images (by path, so PDFKit embeds each file once per document).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../config.js';
import { AI_TOOL_LOGOS, AI_TOOL_ICONS, MAKER_LOGOS, MAKER_ICONS } from '../../public/js/tool-logos.js';
import { ICONS } from '../../public/js/icons.js';

// Vercel leaves public/ out of the server function, so each deploy copies the logos to
// assets/pdf-logos/ (scripts/pdf-assets.js). A normal server reads them from public/img/.
const PDF_LOGOS = path.join(ROOT, 'assets', 'pdf-logos');
const logoDir = (sub) => {
  const copy = path.join(PDF_LOGOS, sub);
  return fs.existsSync(copy) ? copy : path.join(ROOT, 'public', 'img', sub);
};
const LOGO_DIR = logoDir('ai');
const MAKER_DIR = logoDir('makers');
const cache = new Map();

// A logo that cannot be read is drawn as a neutral icon, so the export never fails because of it.
const warned = new Set();
function missing(file, err) {
  if (warned.has(file)) return;
  warned.add(file);
  console.warn(`PDF export: logo ${file} could not be read (${err.code || err.message}); a neutral icon is used`);
}

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) out[m[1]] = m[2];
  return out;
}

const num = (v, fallback = 0) => {
  if (v == null || v === '') return fallback;
  const n = parseFloat(v);
  if (!Number.isFinite(n)) return fallback;
  return String(v).trim().endsWith('%') ? n / 100 : n;
};

function parseSvg(src, file) {
  const svgTag = src.match(/<svg\b[^>]*>/);
  if (!svgTag) throw new Error(`${file}: no <svg> element`);
  const root = attrs(svgTag[0]);
  const box = (root.viewBox || '0 0 24 24').trim().split(/[\s,]+/).map(Number);

  const gradients = {};
  for (const m of src.matchAll(/<(linear|radial)Gradient\b([^>]*)>([\s\S]*?)<\/\1Gradient>/g)) {
    const a = attrs(m[2]);
    if (a.gradientUnits && a.gradientUnits !== 'userSpaceOnUse') throw new Error(`${file}: unsupported gradientUnits`);
    const stops = [...m[3].matchAll(/<stop\b[^>]*>/g)].map((s) => {
      const sa = attrs(s[0]);
      return { offset: Math.min(1, Math.max(0, num(sa.offset))), color: sa['stop-color'] || '#000', opacity: num(sa['stop-opacity'], 1) };
    });
    const tm = (a.gradientTransform || '').match(/matrix\(([^)]*)\)/);
    gradients[a.id] = { type: m[1], a, stops, transform: tm ? tm[1].trim().split(/[\s,]+/).map(Number) : null };
  }

  const paths = [...src.matchAll(/<path\b[^>]*>/g)].map((p) => {
    const a = attrs(p[0]);
    return {
      d: a.d || '',
      fill: a.fill ?? root.fill ?? '#000',
      rule: a['fill-rule'] ?? root['fill-rule'] ?? 'nonzero',
      opacity: num(a['fill-opacity'] ?? a.opacity, 1),
    };
  });
  return { kind: 'svg', box, gradients, paths };
}

/** The parsed logo, or null if its file cannot be read. */
function load(file) {
  if (!cache.has(file)) {
    const full = path.join(LOGO_DIR, file);
    try {
      if (file.endsWith('.svg')) cache.set(file, parseSvg(fs.readFileSync(full, 'utf8'), file));
      else {
        fs.accessSync(full, fs.constants.R_OK);
        cache.set(file, { kind: 'image', src: full });
      }
    } catch (err) {
      missing(file, err);
      cache.set(file, null);
    }
  }
  return cache.get(file);
}

function paint(doc, logo, fill) {
  const ref = fill.match(/^url\(#([^)]+)\)$/);
  if (!ref) return fill;
  const g = logo.gradients[ref[1]];
  if (!g || !g.stops.length) return null;
  const a = g.a;
  const grad =
    g.type === 'linear'
      ? doc.linearGradient(num(a.x1), num(a.y1), num(a.x2, 1), num(a.y2))
      : doc.radialGradient(num(a.fx ?? a.cx, 0.5), num(a.fy ?? a.cy, 0.5), 0, num(a.cx, 0.5), num(a.cy, 0.5), num(a.r, 0.5));
  for (const s of g.stops) grad.stop(s.offset, s.color, s.opacity);
  if (g.transform?.length === 6) grad.setTransform(...g.transform);
  return grad;
}

function drawIcon(doc, name, x, y, size, color) {
  doc.save();
  doc.translate(x, y).scale(size / 24);
  doc.lineWidth(2).lineCap('round').lineJoin('round').strokeColor(color);
  for (const d of ICONS[name] || ICONS.plus) doc.path(d).stroke();
  doc.restore();
}

/** Draws the logo (or neutral icon) for `tool` in the square (x, y, size). */
export function drawToolLogo(doc, tool, x, y, size, iconColor = '#55657E') {
  const def = AI_TOOL_LOGOS[tool];
  const logo = def ? load(def.file) : null;
  if (!logo) {
    drawIcon(doc, AI_TOOL_ICONS[tool] || 'plus', x, y, size, iconColor);
    return;
  }
  doc.save();
  if (logo.kind === 'image') {
    if (def.appIcon) doc.roundedRect(x, y, size, size, size * 0.24).clip();
    doc.image(logo.src, x, y, { width: size, height: size });
    doc.restore();
    return;
  }
  const [vx, vy, vw, vh] = logo.box;
  const s = size / Math.max(vw, vh);
  doc.translate(x + (size - vw * s) / 2, y + (size - vh * s) / 2).scale(s).translate(-vx, -vy);
  for (const p of logo.paths) {
    if (!p.d || p.fill === 'none') continue;
    const fill = paint(doc, logo, p.fill);
    if (!fill) continue;
    doc.fillOpacity(p.opacity);
    doc.path(p.d).fill(fill, p.rule === 'evenodd' ? 'even-odd' : 'non-zero');
  }
  doc.restore();
}

// ---------------------------------------------------------------------------
// Manufacturer wordmarks (PNG)
// ---------------------------------------------------------------------------
const makerSizes = new Map();

/** Pixel size of a manufacturer PNG, read from its IHDR header. */
function makerImage(key) {
  const file = MAKER_LOGOS[key];
  if (!file) return null;
  if (!makerSizes.has(file)) {
    const src = path.join(MAKER_DIR, file);
    try {
      const head = Buffer.alloc(24);
      const fd = fs.openSync(src, 'r');
      try {
        fs.readSync(fd, head, 0, 24, 0);
      } finally {
        fs.closeSync(fd);
      }
      if (head.toString('latin1', 12, 16) !== 'IHDR') throw new Error(`${file}: not a PNG`);
      makerSizes.set(file, { src, w: head.readUInt32BE(16), h: head.readUInt32BE(20) });
    } catch (err) {
      missing(file, err);
      makerSizes.set(file, null);
    }
  }
  return makerSizes.get(file);
}

/** Width the wordmark takes at `height` (capped at `maxWidth`); a square for the neutral icons. */
export function makerLogoWidth(doc, key, height, maxWidth) {
  const img = makerImage(key);
  if (!img) return height;
  return Math.min(maxWidth, (height * img.w) / img.h);
}

/** Draws the wordmark (or neutral icon) for manufacturer `key` in the box (x, y, width, height), centred vertically. */
export function drawMakerLogo(doc, key, x, y, width, height, iconColor = '#55657E') {
  const img = makerImage(key);
  if (!img) {
    drawIcon(doc, MAKER_ICONS[key] || 'factory', x, y, height, iconColor);
    return;
  }
  const scale = Math.min(width / img.w, height / img.h);
  const w = img.w * scale;
  const h = img.h * scale;
  doc.image(img.src, x + (width - w) / 2, y + (height - h) / 2, { width: w, height: h });
}
