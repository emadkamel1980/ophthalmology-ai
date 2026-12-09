// Minimal durable JSON store: the whole dataset lives in memory and every
// change is written atomically (temp file + rename), one write at a time.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function atomicWrite(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, data, { encoding: 'utf8', mode: 0o600 });
  // On Windows, antivirus/indexers can briefly lock the target: retry a few times.
  for (let attempt = 0; ; attempt++) {
    try {
      await fsp.rename(tmp, file);
      return;
    } catch (err) {
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
        await fsp.rm(tmp, { force: true });
        throw err;
      }
      await sleep(50 * (attempt + 1));
    }
  }
}

export class JsonFile {
  constructor(file, fallback) {
    this.file = file;
    this.queue = Promise.resolve();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, 'utf8');
      try {
        this.data = raw.trim() ? JSON.parse(raw) : fallback;
      } catch (err) {
        throw new Error(`Could not parse ${file}: ${err.message}. Fix or move the file, then restart.`);
      }
    } else {
      this.data = fallback;
    }
  }

  /** Applies `mutator` to the data and persists it. Writes are serialised. */
  update(mutator) {
    const run = async () => {
      const result = mutator(this.data);
      await atomicWrite(this.file, JSON.stringify(this.data, null, 2));
      return result;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }
}

export class ResponseStore {
  constructor(dataDir) {
    this.db = new JsonFile(path.join(dataDir, 'responses.json'), []);
    if (!Array.isArray(this.db.data)) throw new Error('responses.json must contain a JSON array.');
  }

  all() {
    return this.db.data;
  }

  get(id) {
    return this.db.data.find((r) => r.id === id) || null;
  }

  hasEmail(email) {
    const e = String(email).toLowerCase();
    return this.db.data.some((r) => r.email === e);
  }

  /** Saves the record; returns false if a response with this email already exists. */
  add(record) {
    return this.db.update((rows) => {
      if (rows.some((r) => r.email === record.email)) return false;
      rows.push(record);
      return record;
    });
  }

  remove(id) {
    return this.db.update((rows) => {
      const i = rows.findIndex((r) => r.id === id);
      if (i === -1) return false;
      rows.splice(i, 1);
      return true;
    });
  }

  /**
   * Adds records from a backup file in one write.
   * merge (overwrite = false): records whose id or email is already here are skipped.
   * replace (overwrite = true): the file wins — a record with the same id is updated and
   * another record holding the same email is removed (one response per email).
   */
  importRecords(records, { overwrite = false } = {}) {
    return this.db.update((rows) => {
      const out = { added: 0, updated: 0, unchanged: 0, skipped: 0, removed: 0 };
      const byId = new Map(rows.map((r) => [r.id, r]));
      const byEmail = new Map(rows.map((r) => [r.email, r.id]));
      for (const rec of records) {
        const current = byId.get(rec.id);
        const holder = byEmail.get(rec.email);
        if (!overwrite) {
          if (current || holder) {
            out.skipped++;
            continue;
          }
          out.added++;
        } else {
          if (current && JSON.stringify(current) === JSON.stringify(rec)) {
            out.unchanged++;
            continue;
          }
          if (holder && holder !== rec.id) {
            byId.delete(holder);
            out.removed++;
          }
          if (current) {
            if (current.email !== rec.email && byEmail.get(current.email) === rec.id) byEmail.delete(current.email);
            out.updated++;
          } else {
            out.added++;
          }
        }
        byId.set(rec.id, rec);
        byEmail.set(rec.email, rec.id);
      }
      rows.length = 0;
      for (const r of byId.values()) rows.push(r);
      return out;
    });
  }

  /** Deletes every record whose id is not in `keep` (a Set); returns how many went. */
  prune(keep) {
    return this.db.update((rows) => {
      const kept = rows.filter((r) => keep.has(r.id));
      const removed = rows.length - kept.length;
      rows.length = 0;
      for (const r of kept) rows.push(r);
      return removed;
    });
  }

  /** Size of the data files and the free space left on their disk. */
  async usage() {
    const dir = path.dirname(this.db.file);
    let usedBytes = 0;
    for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
      if (entry.isFile() && !entry.name.endsWith('.tmp')) usedBytes += (await fsp.stat(path.join(dir, entry.name))).size;
    }
    let freeBytes = null;
    try {
      const disk = await fsp.statfs(dir);
      freeBytes = disk.bavail * disk.bsize;
    } catch {
      // statfs is not available on every platform; the total is then unknown.
    }
    return { usedBytes, freeBytes };
  }
}
