// Backup files: every survey response in one JSON document, so the data can be
// moved to another copy of the site (Vercel + Redis or a normal server with JSON
// files) or restored here. Imported records go through the same validation as
// new survey answers, so a file edited by hand cannot put bad data in the store.
import crypto from 'node:crypto';
import { validateSubmission } from '../public/js/schema.js';
import { normalizeLang } from '../public/js/i18n.js';
import { sanitizeSecurity } from './security-info.js';

export const BACKUP_FORMAT = 'ophthalmology-ai-survey-backup';
export const BACKUP_VERSION = 1;
/** Most records accepted in one import request (the dashboard sends large files in parts). */
export const MAX_IMPORT_BATCH = 1000;

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;

export function makeBackup(rows, source) {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    source: source || '',
    count: rows.length,
    responses: rows,
  };
}

/**
 * Checks one record from a backup file and returns it in the stored shape:
 * { ok: true, record } or { ok: false, errors }. A record without an id gets a
 * new one; a record without a date gets the import time.
 */
export function sanitizeRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: { record: 'invalid' } };
  const { errors, value } = validateSubmission(raw);

  let id = raw.id;
  if (id === undefined || id === null || id === '') id = crypto.randomUUID();
  else if (typeof id !== 'string' || !ID_RE.test(id)) errors.id = 'invalid';

  let createdAt = new Date();
  if (raw.createdAt !== undefined && raw.createdAt !== null && raw.createdAt !== '') {
    createdAt = typeof raw.createdAt === 'string' ? new Date(raw.createdAt) : new Date(NaN);
    if (Number.isNaN(createdAt.getTime())) errors.createdAt = 'invalid';
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  const security = sanitizeSecurity(raw.security);
  return {
    ok: true,
    record: { id, createdAt: createdAt.toISOString(), lang: normalizeLang(raw.lang), ...value, ...(security ? { security } : {}) },
  };
}
