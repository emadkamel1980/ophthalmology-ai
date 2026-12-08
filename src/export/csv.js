import { COLUMNS, headers } from './rows.js';

// Cells starting with these characters could be run as formulas by spreadsheet apps.
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(value) {
  let s = value == null ? '' : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** UTF-8 CSV with BOM so Excel shows Arabic and French characters correctly. */
export function toCsv(rows, { lang }) {
  const lines = [headers(lang).map(cell).join(',')];
  for (const r of rows) lines.push(COLUMNS.map((c) => cell(r[c.key])).join(','));
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}
