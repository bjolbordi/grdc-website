// Backup, check and restore on a throw-away copy with a database file on disk: what a backup holds,
// that damage is noticed, that a restore brings back exactly the saved state and deletes nothing.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { startApp, client, upload, png, PASSWORD } from './helpers.mjs';
import { backup, verify, restore, prune } from '../src/db/backup.js';

const A = '/api/admin';
let app, owner, dataDir, made, photoA, photoB;

const shown = async () => (await (await fetch(`${app.base}/en`)).text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
const setText = async (marker) => {
  const p = (await owner.get(`${A}/c/projects?q=Airport`)).data.items[0];
  const doc = (await owner.get(`${A}/c/projects/${p.id}`)).data;
  const saved = await owner.put(`${A}/c/projects/${p.id}`, { data: { ...doc.data, text: { ...doc.data.text, en: `Land near the airport. ${marker}.` } }, baseUpdatedAt: doc.updatedAt });
  assert.equal(saved.status, 200);
  assert.equal((await owner.post(`${A}/c/projects/${p.id}/publish`)).status, 200);
};
const cli = (args, env = {}) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(app.cfg.root, 'src/db/backup.js'), ...args], { env: { ...process.env, GRDC_DATA_DIR: dataDir, GRDC_HOST: '127.0.0.1', GRDC_PORT: String(new URL(app.base).port), ...env } });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('close', (code) => resolve({ code, out }));
});
const filesOf = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);

before(async () => {
  app = await startApp({ onDisk: true, users: [{ email: 'owner@grdc.test', role: 'owner' }] });
  dataDir = app.dataDir;
  owner = client(app.base);
  assert.equal((await owner.login('owner@grdc.test')).status, 200);
  const up = await upload(owner, png(1600, 1000, [40, 80, 60]), 'state-a.png');
  assert.equal(up.status, 200, up.text);
  photoA = up.data;
  await setText('STATE-A');
});
after(async () => { await app.stop(); });

test('a backup taken while the server runs holds the database and every uploaded photo', async () => {
  assert.ok(fs.existsSync(path.join(dataDir, 'grdc.sqlite')), 'the test is not running on a database file');
  made = backup(app.cfg, { db: app.db });
  assert.equal(path.dirname(made.dir), path.join(dataDir, 'backups'));
  assert.deepEqual(filesOf(made.dir), ['grdc.sqlite', 'manifest.json', 'uploads']);
  const m = made.manifest;
  assert.equal(m.format, 1);
  assert.deepEqual(m.counts.docs, { media: 13, people: 3, projects: 5, records: 3 });
  assert.equal(m.counts.users, 1);
  assert.ok(m.counts.versions >= 1 && m.counts.audit >= 3 && m.counts.globals === 3, JSON.stringify(m.counts));
  assert.deepEqual(m.uploads.map((f) => f.name), filesOf(path.join(dataDir, 'uploads')));
  assert.equal(m.uploads.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(made.dir, 'uploads', m.uploads[0].name)), fs.readFileSync(path.join(dataDir, 'uploads', m.uploads[0].name)));
  // The site kept answering, and the copy holds the saved state.
  assert.ok((await shown()).includes('STATE-A'));
  const copy = new DatabaseSync(path.join(made.dir, 'grdc.sqlite'), { readOnly: true });
  try {
    assert.ok(copy.prepare("SELECT COUNT(*) AS n FROM docs WHERE collection = 'projects' AND published LIKE '%STATE-A%'").get().n === 1);
    // Sign-in sessions stay out of a backup; accounts (as hashes, never as passwords) are in it.
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
    assert.ok(app.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n >= 1);
    const user = copy.prepare('SELECT * FROM users').get();
    assert.ok(!JSON.stringify(user).includes(PASSWORD), 'a password is stored readable');
    assert.equal(copy.prepare('PRAGMA journal_mode').get().journal_mode !== undefined, true);
  } finally { copy.close(); }
  assert.deepEqual(filesOf(made.dir).filter((n) => /-wal$|-shm$/.test(n)), [], 'the backup is not one closed file');
});

test('a whole backup passes the check; a damaged one is reported and is not restored', async () => {
  assert.deepEqual(verify(made.dir), { ok: true, problems: [], manifest: made.manifest });
  const bad = path.join(dataDir, 'damaged');
  const fresh = (name) => { const d = path.join(bad, name); fs.cpSync(made.dir, d, { recursive: true }); return d; };
  const photo = made.manifest.uploads[0].name;

  const a = fresh('photo-changed');
  const bytes = fs.readFileSync(path.join(a, 'uploads', photo)); bytes[bytes.length - 20] ^= 1; fs.writeFileSync(path.join(a, 'uploads', photo), bytes);
  assert.deepEqual(verify(a).problems, [`photo damaged: ${photo}`]);

  const b = fresh('photo-missing');
  fs.rmSync(path.join(b, 'uploads', photo));
  assert.deepEqual(verify(b).problems, [`photo missing: ${photo}`]);

  const c = fresh('database-changed');
  const dbc = new DatabaseSync(path.join(c, 'grdc.sqlite'));
  dbc.exec("DELETE FROM docs WHERE collection = 'people'"); dbc.close();
  assert.deepEqual(verify(c).problems, ['the database file is not the one the manifest describes', 'record counts differ from the manifest']);

  const d = fresh('database-broken');
  const raw = fs.readFileSync(path.join(d, 'grdc.sqlite')); raw.fill(0x5a, 4096 * 3, 4096 * 9); fs.writeFileSync(path.join(d, 'grdc.sqlite'), raw);
  const broken = verify(d);
  assert.equal(broken.ok, false);
  assert.ok(broken.problems.length >= 2 && broken.problems[0] === 'the database file is not the one the manifest describes', broken.problems.join(' | '));

  const e = fresh('no-manifest');
  fs.rmSync(path.join(e, 'manifest.json'));
  assert.deepEqual(verify(e), { ok: false, problems: ['manifest.json is missing or unreadable'], manifest: null });

  const f = fresh('manifest-names-another-file');
  const mf = JSON.parse(fs.readFileSync(path.join(f, 'manifest.json'), 'utf8'));
  mf.uploads.push({ name: '../../grdc.sqlite', bytes: 1, sha256: 'x' });
  fs.writeFileSync(path.join(f, 'manifest.json'), JSON.stringify(mf));
  assert.deepEqual(verify(f).problems, ['unexpected file name in the manifest: ../../grdc.sqlite']);

  // A backup whose list of photos was shortened: the record still points to the photo.
  const g = fresh('photo-not-listed');
  const mg = JSON.parse(fs.readFileSync(path.join(g, 'manifest.json'), 'utf8'));
  mg.uploads = [];
  fs.writeFileSync(path.join(g, 'manifest.json'), JSON.stringify(mg));
  fs.rmSync(path.join(g, 'uploads', photo));
  assert.deepEqual(verify(g).problems, [`a record uses a photo that is not in the backup: ${photo}`]);

  // None of them can be put back, and trying changes nothing in the data folder.
  const before = filesOf(dataDir);
  for (const dir of [a, b, c, d, e, f, g]) assert.throws(() => restore(app.cfg, dir), /This backup is not usable/);
  assert.deepEqual(filesOf(dataDir), before);
  assert.ok((await shown()).includes('STATE-A'));
  fs.rmSync(bad, { recursive: true, force: true });
});

test('a photo deleted while the backup is being written: no half backup is left behind', async () => {
  // The same situation, made by hand: the database knows a photo that is not in the uploads folder.
  const name = made.manifest.uploads[0].name;
  const from = path.join(dataDir, 'uploads', name);
  const parked = path.join(dataDir, 'parked.png');
  fs.renameSync(from, parked);
  const to = path.join(dataDir, 'half');
  try {
    assert.throws(() => backup(app.cfg, { db: app.db, to }), /a photo was removed while the backup was being written/);
    assert.deepEqual(filesOf(to), []);
  } finally { fs.renameSync(parked, from); }
  assert.equal(verify(backup(app.cfg, { db: app.db, to }).dir).ok, true);
});

test('the command line: backup beside a running server, check, and a refusal to restore under it', async () => {
  const out = await cli(['--to', path.join(dataDir, 'cli-backups')]);
  assert.equal(out.code, 0, out.out);
  const dir = /Backup written to (.+)/.exec(out.out)?.[1];
  assert.ok(dir && fs.existsSync(path.join(dir, 'manifest.json')), out.out);
  assert.match(out.out, /media 13, people 3, projects 5, records 3; 1 uploaded photos/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).counts, made.manifest.counts);

  const ok = await cli(['--verify', dir]);
  assert.equal(ok.code, 0, ok.out);
  assert.match(ok.out, /^Backup is whole\./);
  fs.rmSync(path.join(dir, 'uploads', made.manifest.uploads[0].name));
  const notOk = await cli(['--verify', dir]);
  assert.equal(notOk.code, 1);
  assert.match(notOk.out, /photo missing/);

  const refused = await cli(['--restore', made.dir]);
  assert.equal(refused.code, 1);
  assert.match(refused.out, /Stop it before restoring/);
  assert.ok((await shown()).includes('STATE-A'));

  const none = await cli([], { GRDC_DATA_DIR: path.join(dataDir, 'nothing-here') });
  assert.equal(none.code, 1);
  assert.match(none.out, /There is no database/);
  assert.ok(!fs.existsSync(path.join(dataDir, 'nothing-here')), 'a missing data folder was created by asking for a backup');
});

test('restore: the saved state comes back, later changes are moved aside, everyone signs in again', async () => {
  // Work continues after the backup: other text, another photo, another account.
  await setText('STATE-B');
  const up = await upload(owner, png(1200, 800, [90, 30, 30]), 'state-b.png');
  assert.equal(up.status, 200, up.text);
  photoB = up.data;
  assert.equal((await owner.post(`${A}/users`, { email: 'later@grdc.test', name: 'Later', role: 'editor', password: PASSWORD, locales: [] })).status, 200);
  assert.ok((await shown()).includes('STATE-B') && !(await shown()).includes('STATE-A'));
  const uploadsBefore = filesOf(path.join(dataDir, 'uploads'));
  assert.equal(uploadsBefore.length, 2);
  const port = new URL(app.base).port;

  await app.halt();
  const out = restore(app.cfg, made.dir);
  assert.deepEqual(out.counts, made.manifest.counts);
  assert.ok(out.movedAside && path.dirname(out.movedAside) === dataDir);
  // Nothing was deleted: the replaced database and photos are in the folder named in the answer.
  assert.ok(fs.existsSync(path.join(out.movedAside, 'grdc.sqlite')));
  assert.deepEqual(filesOf(path.join(out.movedAside, 'uploads')), uploadsBefore);
  const old = new DatabaseSync(path.join(out.movedAside, 'grdc.sqlite'), { readOnly: true });
  assert.equal(old.prepare("SELECT COUNT(*) AS n FROM docs WHERE collection = 'projects' AND published LIKE '%STATE-B%'").get().n, 1);
  old.close();
  assert.deepEqual(filesOf(path.join(dataDir, 'uploads')), made.manifest.uploads.map((f) => f.name));

  const oldApp = app;
  app = await startApp({ onDisk: true, seeded: false, dataDir, port: Number(port) });
  assert.equal(app.base, oldApp.base);
  // The same port again: this process may still hold connections to the stopped copy. Let them fail here.
  for (let i = 0; i < 20; i++) { try { await fetch(`${app.base}/healthz`); } catch { /* a stale connection */ } }
  const html = await shown();
  assert.ok(html.includes('STATE-A') && !html.includes('STATE-B'), 'the page does not show the saved state');
  // The photo of the saved state is served again; the later one is not on the site any more.
  const a = await fetch(app.base + photoA.data.url);
  assert.deepEqual([a.status, a.headers.get('content-type')], [200, 'image/png']);
  assert.equal((await fetch(app.base + photoB.data.url)).status, 404);
  // The session from before the restore is gone; the account of the saved state signs in; the later account does not exist.
  assert.equal((await owner.get(`${A}/dashboard`)).status, 401);
  const again = client(app.base);
  assert.equal((await again.login('owner@grdc.test')).status, 200);
  assert.equal((await client(app.base).login('later@grdc.test')).status, 401);
  assert.equal((await again.get(`${A}/c/media?limit=50`)).data.total, 13);
  // The restored copy is a working database: it accepts changes and shows them.
  owner = again;
  await setText('STATE-C');
  assert.ok((await shown()).includes('STATE-C'));
  assert.equal(app.db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
  assert.equal(app.db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
});

test('old backups are removed only on request, oldest first, and only folders the backup wrote', async () => {
  const parent = path.join(dataDir, 'rotation');
  const names = [];
  for (const day of ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-03']) names.push(path.basename(backup(app.cfg, { db: app.db, to: parent, at: new Date(`${day}T10:00:00Z`) }).dir));
  assert.deepEqual(names, ['grdc-20260101-100000', 'grdc-20260102-100000', 'grdc-20260103-100000', 'grdc-20260103-100000-1']);
  fs.mkdirSync(path.join(parent, 'grdc-20250101-100000'));               // looks like one, holds no manifest
  fs.mkdirSync(path.join(parent, 'family-photos'));
  fs.writeFileSync(path.join(parent, 'notes.txt'), 'not a backup');
  assert.deepEqual(prune(parent, 0), []);
  assert.deepEqual(prune(parent, Number('abc')), []);
  assert.deepEqual(prune(parent, 2), ['grdc-20260101-100000', 'grdc-20260102-100000']);
  assert.deepEqual(filesOf(parent), ['family-photos', 'grdc-20250101-100000', 'grdc-20260103-100000', 'grdc-20260103-100000-1', 'notes.txt']);
  for (const n of ['grdc-20260103-100000', 'grdc-20260103-100000-1']) assert.equal(verify(path.join(parent, n)).ok, true);
});

test('a forgotten password can be set from the command line, and the IP limit survives a restart', async () => {
  const first = await startApp({ onDisk: true, users: [{ email: 'owner@grdc.test', role: 'owner' }] });
  const { dataDir } = first;
  for (let i = 0; i < 5; i++) await client(first.base).login('owner@grdc.test', `wrong-password-${i}`);
  for (let i = 0; i < 15; i++) await client(first.base).login(`x${i}@grdc.test`, 'wrong-password-0');
  await first.halt();

  const script = new URL('../src/db/password.js', import.meta.url).pathname;
  const run = (email, input) => spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', script, email], { env: { ...process.env, GRDC_DATA_DIR: dataDir }, input, encoding: 'utf8' });
  assert.equal(run('nobody@grdc.test', 'a-brand-new-secret-4\na-brand-new-secret-4\n').status, 1);
  assert.equal(run('owner@grdc.test', 'a-brand-new-secret-4\nsomething-else-entirely\n').status, 1);
  assert.equal(run('owner@grdc.test', 'short\nshort\n').status, 1);
  const done = run('owner@grdc.test', 'a-brand-new-secret-4\na-brand-new-secret-4\n');
  assert.equal(done.status, 0, done.stderr);
  assert.ok(!done.stdout.includes('a-brand-new-secret-4'), 'the password was echoed');

  const again = await startApp({ seeded: false, onDisk: true, dataDir });
  try {
    const limited = await client(again.base).login('owner@grdc.test', 'a-brand-new-secret-4');
    assert.deepEqual([limited.status, limited.data.error], [429, 'tooManyRequests'], 'twenty attempts were forgotten by a restart');
    again.db.prepare('DELETE FROM throttle').run();
    assert.equal((await client(again.base).login('owner@grdc.test', 'a-brand-new-secret-4')).status, 200, 'the lock was not lifted');
  } finally { await again.stop(); }
});
