// Backup, check and restore of everything staff have entered: the database and the uploaded photos.
//
//   npm run backup                         write <data dir>/backups/grdc-YYYYMMDD-HHMMSS/
//   npm run backup -- --to <folder>        write the backup under another folder (another disk, for example)
//   npm run backup -- --keep 14            afterwards remove the oldest backups there, keeping the newest 14
//   npm run backup -- --verify <backup>    check a backup: database integrity, record counts, every photo
//   npm run backup -- --restore <backup>   put a backup back. The server must be stopped first.
//
// A backup may be taken while the server runs: SQLite writes a consistent copy (VACUUM INTO).
// It holds password hashes, so it is as private as the database itself. Sign-in sessions are not
// carried over; after a restore everyone signs in again.
// A restore deletes nothing: the files it replaces are moved to <data dir>/replaced-<time>/.

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { openDb } from './db.js';

const NAME = /^grdc-\d{8}-\d{6}(-\d+)?$/;
const UPLOAD = /^[a-f0-9]{20}(-s)?\.(jpg|png|webp)$/;
const DB_FILE = 'grdc.sqlite';

const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

function counts(db) {
  const one = (sql) => db.prepare(sql).get().n;
  return {
    docs: Object.fromEntries(db.prepare('SELECT collection, COUNT(*) AS n FROM docs GROUP BY collection ORDER BY collection').all().map((r) => [r.collection, r.n])),
    globals: one('SELECT COUNT(*) AS n FROM globals'),
    versions: one('SELECT COUNT(*) AS n FROM versions'),
    users: one('SELECT COUNT(*) AS n FROM users'),
    audit: one('SELECT COUNT(*) AS n FROM audit'),
  };
}

// Uploaded photos that records in this database point to and that are not in `dir`.
function photosMissing(db, dir) {
  const need = new Set();
  for (const r of db.prepare("SELECT data, published FROM docs WHERE collection = 'media'").all()) {
    for (const m of `${r.data} ${r.published || ''}`.matchAll(/\/media\/([a-f0-9]{20}(?:-s)?\.(?:jpg|png|webp))/g)) need.add(m[1]);
  }
  return [...need].filter((name) => !fs.existsSync(path.join(dir, name))).sort();
}

function freshFolder(parent, at) {
  fs.mkdirSync(parent, { recursive: true });
  for (let i = 0; ; i++) {
    const dir = path.join(parent, `grdc-${stamp(at)}${i ? `-${i}` : ''}`);
    try { fs.mkdirSync(dir); return dir; } catch (err) { if (err.code !== 'EEXIST') throw err; }
  }
}

// Write one backup folder and return what it holds. `db` is the open database of a running
// server, or nothing when called from the command line (the file is then opened here).
export function backup(cfg = config, { db = null, to = null, at = new Date() } = {}) {
  const own = !db;
  const live = db || new DatabaseSync(path.join(cfg.dataDir, DB_FILE), { readOnly: true });
  const dir = freshFolder(to || path.join(cfg.dataDir, 'backups'), at);
  try {
    const file = path.join(dir, DB_FILE);
    live.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const uploads = path.join(cfg.dataDir, 'uploads');
    const files = [];
    fs.mkdirSync(path.join(dir, 'uploads'));
    if (fs.existsSync(uploads)) {
      for (const name of fs.readdirSync(uploads).sort()) {
        if (!UPLOAD.test(name)) continue;
        fs.copyFileSync(path.join(uploads, name), path.join(dir, 'uploads', name));
        files.push({ name, bytes: fs.statSync(path.join(dir, 'uploads', name)).size, sha256: sha(path.join(dir, 'uploads', name)) });
      }
    }
    const copy = new DatabaseSync(file);
    let tally;
    let schemaVersion;
    try {
      copy.exec('DELETE FROM sessions; VACUUM;');
      const check = copy.prepare('PRAGMA integrity_check').all().map((r) => Object.values(r)[0]);
      if (check.length !== 1 || check[0] !== 'ok') throw new Error(`the copy fails the integrity check: ${check.join('; ')}`);
      // The photos are copied a moment after the database. If one was deleted in between, the copy
      // would point to a file it does not hold, so no backup is written; the next run is whole.
      const gone = photosMissing(copy, path.join(dir, 'uploads'));
      if (gone.length) throw new Error(`a photo was removed while the backup was being written (${gone.join(', ')}). Run the backup again.`);
      tally = counts(copy);
      schemaVersion = Number(copy.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get()?.value || 0);
    } finally {
      copy.close();
    }
    const manifest = { format: 1, createdAt: at.toISOString(), schemaVersion, database: { file: DB_FILE, bytes: fs.statSync(file).size, sha256: sha(file) }, counts: tally, uploads: files };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
    return { dir, manifest };
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  } finally {
    if (own) live.close();
  }
}

// Is this backup whole? Returns { ok, problems, manifest }.
export function verify(dir) {
  const problems = [];
  let manifest = null;
  try { manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch { return { ok: false, problems: ['manifest.json is missing or unreadable'], manifest }; }
  const file = path.join(dir, manifest.database?.file || DB_FILE);
  if (!fs.existsSync(file)) return { ok: false, problems: ['the database file is missing'], manifest };
  if (sha(file) !== manifest.database.sha256) problems.push('the database file is not the one the manifest describes');
  let db = null;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const check = db.prepare('PRAGMA integrity_check').all().map((r) => Object.values(r)[0]);
    if (check.length !== 1 || check[0] !== 'ok') problems.push(`integrity check: ${check.slice(0, 5).join('; ')}`);
    else {
      if (JSON.stringify(counts(db)) !== JSON.stringify(manifest.counts)) problems.push('record counts differ from the manifest');
      for (const name of photosMissing(db, path.join(dir, 'uploads'))) if (!(manifest.uploads || []).some((f) => f.name === name)) problems.push(`a record uses a photo that is not in the backup: ${name}`);
    }
  } catch (err) {
    problems.push(`the database cannot be opened: ${err.message}`);
  } finally {
    db?.close();
  }
  for (const f of manifest.uploads || []) {
    const full = path.join(dir, 'uploads', f.name);
    if (!UPLOAD.test(f.name)) problems.push(`unexpected file name in the manifest: ${f.name}`);
    else if (!fs.existsSync(full)) problems.push(`photo missing: ${f.name}`);
    else if (sha(full) !== f.sha256) problems.push(`photo damaged: ${f.name}`);
  }
  return { ok: problems.length === 0, problems, manifest };
}

// Put a backup back into the data folder. Nothing is deleted: what was there is moved aside.
export function restore(cfg = config, dir, { at = new Date() } = {}) {
  const checked = verify(dir);
  if (!checked.ok) throw new Error(`This backup is not usable: ${checked.problems.join('; ')}`);
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  const aside = path.join(cfg.dataDir, `replaced-${stamp(at)}`);
  const moved = [];
  for (const name of [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`, 'uploads']) {
    const cur = path.join(cfg.dataDir, name);
    if (!fs.existsSync(cur)) continue;
    fs.mkdirSync(aside, { recursive: true });
    fs.renameSync(cur, path.join(aside, name));
    moved.push(name);
  }
  fs.copyFileSync(path.join(dir, DB_FILE), path.join(cfg.dataDir, DB_FILE));
  fs.mkdirSync(path.join(cfg.dataDir, 'uploads'), { recursive: true });
  for (const f of checked.manifest.uploads || []) fs.copyFileSync(path.join(dir, 'uploads', f.name), path.join(cfg.dataDir, 'uploads', f.name));
  // Open it the way the server does, so a backup from an older version is brought up to date now.
  const db = openDb(path.join(cfg.dataDir, DB_FILE), cfg);
  const tally = counts(db);
  db.close();
  return { restored: checked.manifest, counts: tally, movedAside: moved.length ? aside : null };
}

// Remove the oldest backups under `parent`, keeping the newest `keep`. Only folders this script wrote.
export function prune(parent, keep) {
  if (!(keep >= 1) || !fs.existsSync(parent)) return [];
  const mine = fs.readdirSync(parent).filter((n) => NAME.test(n) && fs.existsSync(path.join(parent, n, 'manifest.json'))).sort();
  const gone = mine.slice(0, Math.max(0, mine.length - keep));
  for (const n of gone) fs.rmSync(path.join(parent, n), { recursive: true, force: true });
  return gone;
}

async function serverAnswers(cfg) {
  try {
    const res = await fetch(`http://${cfg.host}:${cfg.port}/healthz`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : null; };
  const total = (c) => Object.entries(c.docs).map(([k, n]) => `${k} ${n}`).join(', ') || 'no records';
  try {
    if (arg('verify')) {
      const out = verify(path.resolve(arg('verify')));
      if (out.ok) console.log(`Backup is whole. Made ${out.manifest.createdAt}: ${total(out.manifest.counts)}; ${out.manifest.uploads.length} uploaded photos.`);
      else { console.log('Backup has problems:'); for (const p of out.problems) console.log(`  ${p}`); }
      process.exit(out.ok ? 0 : 1);
    } else if (arg('restore')) {
      if (await serverAnswers(config)) { console.log(`A server is answering on ${config.host}:${config.port}. Stop it before restoring.`); process.exit(1); }
      const out = restore(config, path.resolve(arg('restore')));
      console.log(`Restored the backup of ${out.restored.createdAt}: ${total(out.counts)}.`);
      if (out.movedAside) console.log(`What was there before is kept in ${out.movedAside}`);
      console.log('Start the server again. Everyone signs in again.');
    } else {
      if (!fs.existsSync(path.join(config.dataDir, DB_FILE))) { console.log(`There is no database at ${path.join(config.dataDir, DB_FILE)} yet.`); process.exit(1); }
      const to = arg('to') ? path.resolve(arg('to')) : path.join(config.dataDir, 'backups');
      const out = backup(config, { to });
      console.log(`Backup written to ${out.dir}`);
      console.log(`  ${total(out.manifest.counts)}; ${out.manifest.uploads.length} uploaded photos; database ${out.manifest.database.bytes} bytes.`);
      const keep = Number(arg('keep'));
      if (keep >= 1) { const gone = prune(to, keep); if (gone.length) console.log(`  Removed ${gone.length} older backup${gone.length > 1 ? 's' : ''}: ${gone.join(', ')}`); }
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
