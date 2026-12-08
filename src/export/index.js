import { buildRows } from './rows.js';
import { toCsv } from './csv.js';
import { toXlsx } from './xlsx.js';
import { toPdf } from './pdf.js';

export async function buildExport(format, records, opts) {
  const rows = buildRows(records, opts);
  if (format === 'csv') return toCsv(rows, opts);
  if (format === 'xlsx') return toXlsx(rows, opts);
  if (format === 'pdf') return toPdf(rows, opts);
  throw new Error(`Unknown export format: ${format}`);
}
