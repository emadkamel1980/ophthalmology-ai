// PDF report with proper Arabic shaping and mixed-direction (bidi) text.
// PDFKit + fontkit shape Arabic glyphs; bidi-js gives us the visual order of runs.
import fs from 'node:fs';
import PDFDocument, { registerStdFonts } from 'pdfkit';
import Helvetica from 'pdfkit/standard-fonts/Helvetica';
import bidiFactory from 'bidi-js';
import { t, fmtDate, fmtNum, LANGS } from '../../public/js/i18n.js';
import { drawToolLogo, drawMakerLogo, makerLogoWidth } from './tool-logos.js';

// Hosts such as Vercel copy into the server only the files the code visibly uses. PDFKit sets
// Helvetica on every new document and loads it from its own folder at run time, which such a host
// leaves out, so the export failed there: importing the font here makes it part of the server.
registerStdFonts(Helvetica);

const bidi = bidiFactory();
// The fonts are read with literal new URL(…, import.meta.url) paths, which such hosts recognise
// and include. They are read on the first export (not at start-up) and kept in memory.
let fonts = null;
function fontFiles() {
  fonts ??= {
    regular: fs.readFileSync(new URL('../../assets/fonts/IBMPlexSansArabic-Regular.ttf', import.meta.url)),
    semibold: fs.readFileSync(new URL('../../assets/fonts/IBMPlexSansArabic-SemiBold.ttf', import.meta.url)),
    bold: fs.readFileSync(new URL('../../assets/fonts/IBMPlexSansArabic-Bold.ttf', import.meta.url)),
  };
  return fonts;
}

const C = {
  ink: '#0B1324',
  muted: '#55657E',
  teal: '#0F766E',
  tealSoft: '#E6F4F2',
  sky: '#0369A1',
  line: '#D5DCE6',
  white: '#FFFFFF',
};

const BIDI_CONTROLS = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/g;
const IS_BIDI_CONTROL = /^[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]$/;
const PAGE = { size: 'A4', margin: 42 };

// fontkit picks a word's direction from its first character that belongs to a
// real script (Common/Inherited characters such as punctuation are skipped).
const SCRIPT_RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const SCRIPT_NEUTRAL = /[\p{Script=Common}\p{Script=Inherited}]/u;
function fontkitReverses(word) {
  for (const ch of word) {
    if (SCRIPT_NEUTRAL.test(ch)) continue;
    return SCRIPT_RTL.test(ch);
  }
  return false;
}

class Writer {
  constructor(doc, rtl) {
    this.doc = doc;
    this.rtl = rtl;
    this.left = PAGE.margin;
    this.right = doc.page.width - PAGE.margin;
    this.width = this.right - this.left;
    this.top = PAGE.margin + 14;
    this.bottom = doc.page.height - PAGE.margin - 18;
    this.y = this.top;
  }

  use(font, size, color = C.ink) {
    this.doc.font(font).fontSize(size).fillColor(color);
    this.size = size;
    this.color = color;
    return this;
  }

  lineHeight() {
    return this.doc.currentLineHeight(true) * 1.08;
  }

  /** Removes characters the font cannot draw (e.g. emoji) so no boxes appear. */
  clean(text) {
    const font = this.doc._font?.font;
    let out = '';
    for (const ch of String(text ?? '')) {
      const cp = ch.codePointAt(0);
      if (ch === '\n' || /\s/.test(ch) || IS_BIDI_CONTROL.test(ch) || !font || font.hasGlyphForCodePoint(cp)) out += ch;
    }
    return out.replace(/[^\S\n]+/g, ' ');
  }

  measure(s) {
    return s ? this.doc.widthOfString(s) : 0;
  }

  /**
   * Breaks text into lines that fit `width`, and returns each line as runs in
   * visual (left-to-right drawing) order.
   */
  layout(text, width, baseDir) {
    const lines = [];
    const space = this.measure(' ');
    for (const para of this.clean(text).replace(/\r\n?/g, '\n').split('\n')) {
      if (!para.trim()) {
        lines.push({ runs: [], width: 0, rtl: this.rtl });
        continue;
      }
      const emb = bidi.getEmbeddingLevels(para, baseDir);
      const paraRtl = (emb.paragraphs[0]?.level ?? 0) % 2 === 1;

      // Word tokens (split over-long words into pieces that fit).
      const tokens = [];
      for (const m of para.matchAll(/\S+/g)) {
        const w = this.measure(m[0]);
        if (w <= width) {
          tokens.push({ start: m.index, end: m.index + m[0].length - 1, width: w, gap: true });
          continue;
        }
        let pieceStart = m.index;
        let piece = '';
        let first = true;
        for (const ch of m[0]) {
          if (piece && this.measure(piece + ch) > width) {
            tokens.push({ start: pieceStart, end: pieceStart + piece.length - 1, width: this.measure(piece), gap: first });
            first = false;
            pieceStart += piece.length;
            piece = '';
          }
          piece += ch;
        }
        if (piece) tokens.push({ start: pieceStart, end: pieceStart + piece.length - 1, width: this.measure(piece), gap: first });
      }

      // Greedy line breaking in logical order.
      let current = null;
      const ranges = [];
      for (const tok of tokens) {
        if (!current) {
          current = { start: tok.start, end: tok.end, width: tok.width };
          continue;
        }
        const add = (tok.gap ? space : 0) + tok.width;
        if (current.width + add <= width) {
          current.end = tok.end;
          current.width += add;
        } else {
          ranges.push(current);
          current = { start: tok.start, end: tok.end, width: tok.width };
        }
      }
      if (current) ranges.push(current);

      for (const r of ranges) lines.push({ ...this.visualRuns(para, emb, r.start, r.end), rtl: paraRtl });
    }
    return lines;
  }

  visualRuns(para, emb, start, end) {
    const order = bidi.getReorderedIndices(para, emb, start, end).slice(start, end + 1);
    const mirror = bidi.getMirroredCharactersMap(para, emb.levels, start, end);
    const groups = [];
    let g = null;
    for (const idx of order) {
      const level = emb.levels[idx];
      const step = level % 2 ? -1 : 1;
      if (g && g.level === level && idx === g.last + step) {
        g.last = idx;
        g.min = Math.min(g.min, idx);
        g.max = Math.max(g.max, idx);
      } else {
        g = { level, last: idx, min: idx, max: idx };
        groups.push(g);
      }
    }
    // PDFKit lays text out word by word (it splits at spaces), and fontkit
    // reverses any word written in Arabic script. So we hand PDFKit single
    // words in visual order, pre-reversing words where fontkit's reversal
    // would be wrong (neutrals in RTL runs, Arabic-Indic digits in LTR runs).
    const runs = [];
    for (const grp of groups) {
      let s = '';
      for (let i = grp.min; i <= grp.max; i++) s += mirror.get(i) ?? para[i];
      s = s.replace(BIDI_CONTROLS, '');
      if (!s) continue;
      const rtlRun = grp.level % 2 === 1;
      const tokens = s.split(/(\s+)/).filter(Boolean);
      if (rtlRun) tokens.reverse();
      for (const tok of tokens) {
        if (/^\s+$/.test(tok)) {
          runs.push({ text: tok, space: true, width: this.measure(tok) });
          continue;
        }
        const text = rtlRun !== fontkitReverses(tok) ? [...tok].reverse().join('') : tok;
        runs.push({ text, width: this.measure(text) });
      }
    }
    return { runs, width: runs.reduce((n, r) => n + r.width, 0) };
  }

  ensure(h) {
    if (this.y + h > this.bottom) {
      this.doc.addPage();
      // A new page starts with black text: restore the current colour.
      if (this.color) this.doc.fillColor(this.color);
      this.y = this.top;
      return true;
    }
    return false;
  }

  drawLine(line, x, width, y, align) {
    const a = align === 'auto' ? (line.rtl ? 'right' : 'left') : align;
    let cx = a === 'right' ? x + width - line.width : a === 'center' ? x + (width - line.width) / 2 : x;
    for (const run of line.runs) {
      if (!run.space) this.doc.text(run.text, cx, y, { lineBreak: false });
      cx += run.width;
    }
  }

  /** Draws (possibly multi-line) text, flowing onto new pages as needed. */
  paragraph(text, { x = this.left, width = this.width, align = 'auto', baseDir } = {}) {
    const lh = this.lineHeight();
    for (const line of this.layout(text, width, baseDir)) {
      this.ensure(lh);
      this.drawLine(line, x, width, this.y, align);
      this.y += lh;
    }
  }

  /**
   * Draws AI tools or manufacturers as "logo + name" items that flow along the line from the
   * start edge (right in RTL) and wrap; a name too long for one line gets its own lines.
   * AI logos are square; manufacturer wordmarks keep their proportions (up to 4x as wide as tall).
   * Uses the current font; leaves this.y below the last line.
   * @param {'ai'|'maker'} kind
   */
  toolList(items, x, width, baseDir, kind = 'ai') {
    const doc = this.doc;
    const lh = this.lineHeight();
    const size = Math.round(this.size * 1.05 * 10) / 10;
    const iconGap = kind === 'maker' ? 5 : 4;
    const sep = 13;
    // Centre the logo on the middle of the capital letters.
    const f = doc._font;
    const logoDy = ((f.ascender - (f.capHeight || f.ascender * 0.7) / 2) / 1000) * this.size - size / 2;
    let used = 0;
    for (const item of items) {
      const markW = kind === 'maker' ? makerLogoWidth(doc, item.key, size, size * 4) : size;
      const lines = this.layout(item.label || '—', width - markW - iconGap, baseDir);
      const labelW = Math.max(0, ...lines.map((l) => l.width));
      const itemW = markW + iconGap + labelW;
      if (used > 0 && (lines.length > 1 || used + sep + itemW > width)) {
        this.y += lh;
        used = 0;
      }
      if (this.ensure(lh * Math.min(lines.length, 2))) used = 0;
      const offset = used > 0 ? used + sep : 0;
      const logoX = this.rtl ? x + width - offset - markW : x + offset;
      if (kind === 'maker') drawMakerLogo(doc, item.key, logoX, this.y + logoDy, markW, size);
      else drawToolLogo(doc, item.key, logoX, this.y + logoDy, size);
      const textX = this.rtl ? logoX - iconGap - labelW : logoX + markW + iconGap;
      lines.forEach((line, i) => {
        if (i > 0) {
          this.y += lh;
          this.ensure(lh);
        }
        this.drawLine(line, textX, labelW, this.y, this.rtl ? 'right' : 'left');
      });
      used = lines.length > 1 ? width : offset + itemW;
    }
    this.y += lh;
  }

  get start() {
    return this.rtl ? 'right' : 'left';
  }
  get end() {
    return this.rtl ? 'left' : 'right';
  }
}

function drawEye(doc, cx, cy, r) {
  doc.save();
  const w = r * 2.1;
  const h = r * 1.25;
  doc
    .moveTo(cx - w / 2, cy)
    .quadraticCurveTo(cx, cy - h, cx + w / 2, cy)
    .quadraticCurveTo(cx, cy + h, cx - w / 2, cy)
    .closePath()
    .fill(C.tealSoft);
  const grad = doc.radialGradient(cx, cy, r * 0.1, cx, cy, r * 0.62);
  grad.stop(0, '#22D3EE').stop(0.6, '#0EA5E9').stop(1, C.teal);
  doc.circle(cx, cy, r * 0.58).fill(grad);
  doc.circle(cx, cy, r * 0.24).fill(C.ink);
  doc.circle(cx + r * 0.16, cy - r * 0.16, r * 0.08).fill(C.white);
  doc.restore();
}

function pageChrome(doc) {
  doc.save();
  const grad = doc.linearGradient(0, 0, doc.page.width, 0);
  grad.stop(0, C.teal).stop(1, C.sky);
  doc.rect(0, 0, doc.page.width, 5).fill(grad);
  doc.restore();
}

export function toPdf(rows, { lang, timeZone }) {
  const rtl = LANGS[lang]?.dir === 'rtl';
  const docDir = rtl ? 'rtl' : 'ltr';
  const doc = new PDFDocument({
    size: PAGE.size,
    margin: PAGE.margin,
    bufferPages: true,
    autoFirstPage: false,
    info: { Title: t(lang, 'report.title'), Author: 'Ophthalmology AI Survey', Creator: 'Ophthalmology AI Survey' },
  });
  const files = fontFiles();
  doc.registerFont('regular', files.regular);
  doc.registerFont('semibold', files.semibold);
  doc.registerFont('bold', files.bold);
  doc.on('pageAdded', () => pageChrome(doc));
  doc.addPage();

  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const w = new Writer(doc, rtl);

  // ---- Title block -------------------------------------------------------
  const logo = 22;
  const logoX = rtl ? w.right - logo : w.left + logo;
  drawEye(doc, logoX, w.y + logo * 0.75, logo);
  const titleX = rtl ? w.left : w.left + logo * 2 + 12;
  const titleW = w.width - logo * 2 - 12;
  w.use('bold', 17, C.ink);
  w.paragraph(t(lang, 'report.title'), { x: titleX, width: titleW, align: w.start, baseDir: docDir });
  w.use('regular', 9.5, C.muted);
  const meta = `${t(lang, 'report.generated')}: ${fmtDate(lang, new Date().toISOString(), true, timeZone)}   •   ${t(
    lang,
    'report.count',
  )}: ${fmtNum(lang, rows.length)}`;
  w.paragraph(meta, { x: titleX, width: titleW, align: w.start, baseDir: docDir });
  w.y += 10;
  doc.moveTo(w.left, w.y).lineTo(w.right, w.y).lineWidth(0.8).strokeColor(C.line).stroke();
  w.y += 14;

  if (!rows.length) {
    w.use('regular', 11, C.muted);
    w.paragraph(t(lang, 'export.none'), { align: w.start, baseDir: docDir });
  }

  // ---- Responses -----------------------------------------------------------
  const labelW = 128;
  const gap = 12;
  for (const r of rows) {
    // Card header (kept together with the first lines of content).
    w.use('semibold', 11.5);
    const headH = 26;
    w.ensure(headH + 70);
    doc.save();
    doc.roundedRect(w.left, w.y, w.width, headH, 6).fill(C.tealSoft);
    doc.rect(rtl ? w.right - 4 : w.left, w.y, 4, headH).fill(C.teal);
    doc.restore();
    const textY = w.y + (headH - w.lineHeight()) / 2 + 1;
    const inner = { x: w.left + 14, width: w.width - 28 };
    const half = inner.width * 0.62;
    w.use('semibold', 11.5, C.ink);
    const [nameLine] = w.layout(`${fmtNum(lang, r.index)}.  ${r.name}`, half, docDir);
    if (nameLine) w.drawLine(nameLine, rtl ? inner.x + inner.width - half : inner.x, half, textY, w.start);
    w.use('regular', 9, C.muted);
    const dateW = inner.width - half - 8;
    const [dateLine] = w.layout(r.date, dateW, docDir);
    if (dateLine) {
      w.drawLine(dateLine, rtl ? inner.x : inner.x + inner.width - dateW, dateW, textY + 1.5, w.end);
    }
    w.y += headH + 8;

    // Short fields as label / value rows.
    const fields = [
      ['col.specialty', r.specialty],
      ['col.subspecialty', r.subspecialty],
      ['col.email', r.email],
      ['col.phone', r.phone],
      ['col.aiTools', r.aiToolsList.join(rtl ? '، ' : ', ')],
      ['col.devices', r.devicesList.join(rtl ? '، ' : ', ')],
      ['col.manufacturers', r.manufacturersList.join(rtl ? '، ' : ', ')],
      ['col.betaTrial', r.betaTrial],
      // Security details, for responses that have them.
      ...(r.hasSecurity
        ? [
            ['sec.ip', r.ip],
            ['sec.location', r.location],
            ['sec.network', r.network],
            ['sec.vpn', r.vpn],
            ['sec.duration', r.duration],
            ['sec.device', r.deviceFull],
            ['sec.os', r.os],
            ['sec.browser', r.browser],
          ]
        : []),
    ];
    // Fields drawn as "logo + name" lists.
    const logoLists = { 'col.aiTools': ['aiTools', 'ai'], 'col.manufacturers': ['manufacturers', 'maker'] };
    const valueW = w.width - labelW - gap - 14;
    for (const [key, value] of fields) {
      w.use('regular', 10, C.ink);
      const lh = w.lineHeight();
      const lines = w.layout(value || '—', valueW, ['col.email', 'col.phone', 'sec.ip'].includes(key) ? 'ltr' : docDir);
      w.ensure(lh);
      const labelX = rtl ? w.right - 14 - labelW : w.left + 14;
      const valueX = rtl ? w.left : w.left + 14 + labelW + gap;
      // The label may wrap (long labels in French); keep the row at least as tall as the label.
      w.use('semibold', 8.5, C.muted);
      const labelLh = w.lineHeight() * 0.95;
      const labelLines = w.layout(t(lang, key), labelW, docDir);
      if (labelLines.length > 1) w.ensure(labelLh * labelLines.length);
      const rowTop = w.y;
      const rowPage = w.doc.page;
      labelLines.forEach((line, i) => w.drawLine(line, labelX, labelW, rowTop + 1.5 + i * labelLh, w.start));
      const labelBottom = rowTop + labelLines.length * labelLh + 1.5;
      w.use('regular', 10, C.ink);
      const [listField, listKind] = logoLists[key] || [];
      if (listField && r[`${listField}Keys`].length) {
        const items = r[`${listField}Keys`].map((k, i) => ({ key: k, label: r[`${listField}List`][i] }));
        w.toolList(items, valueX, valueW, docDir, listKind);
      } else {
        lines.forEach((line, i) => {
          if (i > 0) w.ensure(lh);
          w.drawLine(line, valueX, valueW, w.y, w.start);
          w.y += lh;
        });
      }
      if (w.doc.page === rowPage) w.y = Math.max(w.y, labelBottom);
      w.y += 2;
    }

    // Long answers as blocks.
    for (const key of ['currentNeeds', 'desiredFeatures']) {
      w.y += 4;
      w.use('semibold', 8.5, C.teal);
      w.ensure(w.lineHeight() * 2.5);
      w.paragraph(t(lang, `col.${key}`), { x: w.left + 14, width: w.width - 28, align: w.start, baseDir: docDir });
      w.use('regular', 10, C.ink);
      w.paragraph(r[key] || '—', { x: w.left + 14, width: w.width - 28, align: 'auto' });
    }

    w.y += 10;
    w.ensure(4);
    doc.moveTo(w.left, w.y).lineTo(w.right, w.y).lineWidth(0.5).strokeColor(C.line).stroke();
    w.y += 14;
  }

  // ---- Footers -------------------------------------------------------------
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const fy = doc.page.height - PAGE.margin + 4;
    w.use('regular', 8, C.muted);
    const pageLabel = t(lang, 'report.page', { p: fmtNum(lang, i + 1), n: fmtNum(lang, range.count) });
    const [pl] = w.layout(pageLabel, 140, docDir);
    if (pl) w.drawLine(pl, rtl ? w.left : w.right - 140, 140, fy, w.end);
    const [tl] = w.layout(t(lang, 'app.docTitle'), w.width - 160, docDir);
    if (tl) w.drawLine(tl, rtl ? w.left + 160 : w.left, w.width - 160, fy, w.start);
  }

  doc.end();
  return done;
}
