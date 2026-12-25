// Fill an empty database with the content of the hand-built page.
//
//   npm run seed                  content only (each part is skipped if it already exists)
//   npm run seed -- --dev-users   also create one local test account per role
//
// The texts come from src/seed/data/source.json, which src/seed/extract.js reads out of the
// page's own files (content.js, site.js, index.html, README.md). Nothing is added to them and
// nothing here is confirmed by the client: every record starts as "not confirmed", every photo
// as "right to use not confirmed". The records are published, because the page that was
// approved for review shows all of them.
// The bundled photos stay where they are (config.designDir); they are entered into the media
// library so that staff can describe, replace or remove each of them.
// Test passwords are generated at run time and written to <data dir>/dev-accounts.json,
// which is outside version control.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { openDb } from '../db/db.js';
import { Content, SYSTEM, HttpError } from '../server/content.js';
import { Auth } from '../server/auth.js';
import { sniffImage } from '../server/admin.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const pair = (v) => ({ en: v?.[0] ?? '', ka: v?.[1] ?? '' });

const ICONS = ['mountain', 'building', 'lake', 'land', 'industrial'];
const KINDS = { 'Project visual': 'visual', 'Archive photograph': 'archive', 'Site overview': 'overview' };
// The crop of each portrait, as the page's stylesheet sets it for the first, second and third person.
const PORTRAIT_FOCUS = [[50, 30], [50, 18], [50, 40]];
const RIGHTS_NOTE = 'Copied from the company\'s published site for the local review. Authorship, date and reuse rights are unknown. '
  + 'Written permission for web use, cropping and derivatives, the credit to print, and (for portraits) the person\'s consent are still to be obtained.';
const SOURCE_NOTE = 'Text of the review page. Not confirmed by the client.';

export function seed(db, cfg = config, { devUsers = false, log = console.log } = {}) {
  const content = new Content(db, cfg);
  const auth = new Auth(db, cfg, content);
  const src = JSON.parse(fs.readFileSync(path.join(here, 'data', 'source.json'), 'utf8'));
  const c = (key) => {
    if (!src.copy[key]) throw new Error(`seed: the page has no text "${key}"`);
    return pair(src.copy[key]);
  };
  const count = (name) => db.prepare('SELECT COUNT(*) AS n FROM docs WHERE collection = ?').get(name).n;
  const hasGlobal = (k) => !!db.prepare('SELECT 1 FROM globals WHERE key = ?').get(k);
  const make = (collection, data) => {
    try {
      return content.create(collection, data, SYSTEM, { system: true });
    } catch (err) {
      if (err instanceof HttpError) throw new Error(`seed ${collection} "${data.name?.en || data.title?.en || data.filename || ''}": ${err.code} ${JSON.stringify(err.extra)}`);
      throw err;
    }
  };
  const report = {};

  // ------------------------------------------------------------------ photos

  const mediaId = {};
  const read = (dir, name) => {
    const file = path.join(cfg.designDir, dir, `${name}.jpg`);
    if (!fs.existsSync(file)) return null;
    const buf = fs.readFileSync(file);
    const info = sniffImage(buf);
    if (!info) throw new Error(`seed media "${dir}/${name}.jpg": not an image`);
    return { buf, info };
  };
  const addMedia = (name, { alt = {}, decorative = false, kind, focus = null }) => {
    if (mediaId[name]) return mediaId[name];
    const full = read('photos', name);
    if (!full) throw new Error(`seed media "photos/${name}.jpg": the file is missing`);
    const small = read('mobile', name);
    const ledger = src.ledger[name] || {};
    const doc = make('media', {
      filename: `${name}.jpg`, url: `/static/photos/${name}.jpg`, mime: full.info.mime, size: full.buf.length,
      width: full.info.width || null, height: full.info.height || null,
      smallUrl: small ? `/static/mobile/${name}.jpg` : '', smallWidth: small ? small.info.width || null : null,
      alt, decorative, kind, focusX: focus ? focus[0] : null, focusY: focus ? focus[1] : null,
      credit: '', rightsCleared: false, sourceUrl: ledger.sourceUrl || null,
      license: [RIGHTS_NOTE, ledger.note ? `Ledger: ${ledger.note}.` : '', ledger.offsetSeconds != null ? `Still taken ${ledger.offsetSeconds} s into the clip.` : ''].filter(Boolean).join(' '),
    });
    mediaId[name] = doc.id;
    return doc.id;
  };
  const fresh = count('media') === 0;

  // ---------------------------------------------------------------- projects

  if (fresh && count('projects') === 0) {
    src.projects.forEach((p, i) => {
      const info = src.projectArchive[p.file] || {};
      const kind = KINDS[p.kind[0]];
      if (!kind) throw new Error(`seed project "${p.name[0]}": unknown kind of image "${p.kind[0]}"`);
      const focus = p.focus ? p.focus.match(/[\d.]+/g).map(Number) : null;
      const image = addMedia(p.file, { alt: pair(p.alt), kind, focus });
      const frames = (info.frames || []).map(([file, alt]) => addMedia(file, { alt: pair(alt), kind: 'still' }));
      const links = [{ label: c('source'), url: `https://www.grdc.ge/${info.page ? `project/${info.page}` : '#projects'}` }];
      if (info.report) links.push({ label: { en: src.reportLabel, ka: src.reportLabel }, url: info.report });
      const doc = make('projects', {
        name: pair(p.name), type: pair(p.type), place: pair(p.place), text: pair(p.text),
        icon: ICONS[i % ICONS.length], order: (i + 1) * 10, image, hero: !!p.focus, frames, notes: pair(info.notes), links,
        verification: { verified: false, basis: 'company-site', sourceNote: SOURCE_NOTE },
      });
      content.publish('projects', doc.id, SYSTEM);
    });
    report.projects = src.projects.length;
  }

  if (count('records') === 0) {
    src.records.forEach(([year, source, url, title, body], i) => {
      const doc = make('records', {
        year, source, url, title: pair(title), body: pair(body), order: (i + 1) * 10,
        verification: { verified: false, basis: /grdc\.ge/.test(url) ? 'company-site' : 'external-source', sourceNote: SOURCE_NOTE },
      });
      content.publish('records', doc.id, SYSTEM);
    });
    report.records = src.records.length;
  }

  if (fresh && count('people') === 0) {
    src.people.forEach(([file, name, title], i) => {
      const photo = addMedia(file, { decorative: true, kind: 'portrait', focus: PORTRAIT_FOCUS[i] || null });
      const doc = make('people', {
        name: pair(name), title: pair(title), photo, order: (i + 1) * 10,
        verification: { verified: false, basis: 'company-site', sourceNote: SOURCE_NOTE },
      });
      content.publish('people', doc.id, SYSTEM);
    });
    report.people = src.people.length;
  }
  if (Object.keys(mediaId).length) report.media = Object.keys(mediaId).length;

  // ------------------------------------------------------------------ globals

  if (!hasGlobal('company')) {
    content.saveGlobal('company', {
      name: c('name'), sector: c('sector'),
      heroTitle: { en: src.heroTitle.en.join('\n'), ka: src.heroTitle.ka.join('\n') },
      intro: c('intro'), history: c('history'), partners: c('partners'),
      recordsTitle: c('records'), recordsNote: c('note'), projectsTitle: c('index'), projectsNote: c('scope'),
      teamLead: c('management'), teamNote: c('teamNote'),
      email: src.email, address: c('address'), contactNote: c('contactNote'), footerNote: c('review'),
    }, SYSTEM);
    report.company = 1;
  }

  if (!hasGlobal('seo')) {
    // English: the title and description written into the page's own <head>. Georgian: the title the
    // page set when switched; its description is left empty, so the Georgian lead text is used
    // (which is what the page did). Indexing and the organisation data stay off until the client decides.
    content.saveGlobal('seo', {
      title: { en: src.staticHead.title, ka: `GRDC | ${c('name').ka}` },
      description: { en: src.staticHead.description, ka: '' },
      siteName: 'GRDC', organizationConfirmed: false, indexing: false,
    }, SYSTEM);
    report.seo = 1;
  }

  if (!hasGlobal('settings')) {
    content.saveGlobal('settings', content.getGlobal('settings'), SYSTEM);
    report.settings = 1;
  }

  if (devUsers && auth.userCount() === 0) {
    const pass = () => crypto.randomBytes(12).toString('base64url');
    const accounts = [
      { email: 'owner@grdc.test', name: 'Test Owner', role: 'owner', locales: [] },
      { email: 'editor@grdc.test', name: 'Test Editor', role: 'editor', locales: [] },
      { email: 'translator@grdc.test', name: 'Test Translator', role: 'translator', locales: ['ka'] },
      { email: 'viewer@grdc.test', name: 'Test Viewer', role: 'viewer', locales: [] },
    ].map((a) => ({ ...a, password: pass() }));
    for (const a of accounts) auth.insertUser({ ...a, uiLang: 'ka' });
    fs.mkdirSync(cfg.dataDir, { recursive: true });
    const file = path.join(cfg.dataDir, 'dev-accounts.json');
    fs.writeFileSync(file, JSON.stringify(accounts.map(({ email, role, password }) => ({ email, role, password })), null, 2) + '\n', { mode: 0o600 });
    report.devUsers = accounts.length;
    log(`Local test accounts written to ${file}`);
  }

  content.reindex();
  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const db = openDb();
  const report = seed(db, config, { devUsers: process.argv.includes('--dev-users') });
  db.close();
  const parts = Object.entries(report).map(([k, v]) => `${k}: ${v}`);
  console.log(parts.length ? `Seeded ${parts.join(', ')}` : 'Nothing to seed: the database already has content.');
}
