// End-to-end check of the admin in a real browser (needs Chrome), including what each change
// does to the public page.
//
//   node --disable-warning=ExperimentalWarning test/ui/admin-ui.mjs [--shots <dir>] [--only <prefix>]
//
// It starts its own throw-away copy of the application: database in memory, starting content,
// uploads in a temporary folder, and accounts whose passwords are made up on the spot and never
// leave this process. Nothing in the project's data folder is read or written.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { launch } from './cdp.mjs';
import { startApp } from '../helpers.mjs';

const arg = (name, fallback = null) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const shots = arg('shots', path.join(os.tmpdir(), 'grdc-admin-shots'));
const only = arg('only');

const app = await startApp();
const URL_BASE = app.base;
const secret = () => crypto.randomBytes(12).toString('base64url');
const accounts = [
  { email: 'owner@grdc.test', name: 'Test Owner', role: 'owner', locales: [], password: secret() },
  { email: 'editor@grdc.test', name: 'Test Editor', role: 'editor', locales: [], password: secret() },
  { email: 'translator@grdc.test', name: 'Test Translator', role: 'translator', locales: ['ka'], password: secret() },
  { email: 'viewer@grdc.test', name: 'Test Viewer', role: 'viewer', locales: [], password: secret() },
];
const acct = (role) => accounts.find((a) => a.role === role);

function png(w, h, [r, g, b]) {
  const row = w * 3 + 1;
  const raw = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * row + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = (b + ((x >> 4) + (y >> 4)) * 8) % 256; }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grdc-chrome-'));
// Chrome draws in software, as in the other browser checks: its GPU path does not place small text the same way on every run.
const page = await launch({ profileDir, args: ['--disable-gpu'] });
const results = [];
let n = 0;

async function step(name, fn) {
  if (only && !name.startsWith(only)) return;
  const before = page.problems.length;
  try {
    await fn();
    const fresh = page.problems.slice(before);
    results.push({ name, ok: !fresh.length, note: fresh.join(' | ') });
    console.log(`${fresh.length ? 'WARN' : 'ok  '} ${name}${fresh.length ? `  [browser: ${fresh.join(' | ')}]` : ''}`);
  } catch (err) {
    const fresh = page.problems.slice(before);
    results.push({ name, ok: false, note: err.message });
    console.log(`FAIL ${name}: ${err.message}${fresh.length ? `  [browser: ${fresh.join(' | ')}]` : ''}`);
    try { await page.shot(path.join(shots, `fail-${String(++n).padStart(2, '0')}.png`)); } catch { /* no picture */ }
  }
}
const assert = (cond, message) => { if (!cond) throw new Error(message); };
// Pictures show the page without the short messages that happen to be on it at that moment.
// They are taken once the page stands still: no scrolling under way, no dialog still fading in.
const shot = async (name) => {
  await page.eval(`new Promise((done) => {
    const started = Date.now();
    let last = -1, same = 0;
    const look = () => {
      const moving = document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity);
      same = scrollY === last && !moving ? same + 1 : 0;
      last = scrollY;
      if (same >= 3 || Date.now() - started > 1500) done(true); else setTimeout(look, 50);
    };
    look();
  })`);
  await page.eval(`(document.getElementById('toasts').style.visibility = 'hidden', true)`);
  await page.shot(path.join(shots, `${name}.png`));
  await page.eval(`(document.getElementById('toasts').style.visibility = '', true)`);
};
const text = (sel) => page.eval(`(document.querySelector(${JSON.stringify(sel)})?.innerText || '')`);
const count = (sel) => page.eval(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const api = (url) => page.eval(`fetch(${JSON.stringify(url)}, { credentials: 'same-origin' }).then((r) => r.json())`);
const hash = (h) => page.eval(`(location.hash = ${JSON.stringify(h)}, true)`);
// Messages already on the screen are marked as read, so the next one waited for is a new one.
// (They are not taken off the page: the page itself decides when a message goes.)
const toastText = () => page.waitFor(`document.querySelector('.toast:not([data-read])')?.innerText`, { label: 'a toast' });
const noToasts = () => page.eval(`(document.querySelectorAll('.toast').forEach((t) => t.setAttribute('data-read', '')), true)`);
// The public page as a visitor with no session receives it.
// `html` is everything sent; `shown` leaves out the data the page carries for switching language without a reload.
const visitor = async (url) => {
  const res = await fetch(URL_BASE + url, { redirect: 'manual' });
  const html = await res.text();
  return { status: res.status, headers: res.headers, html, shown: html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') };
};

// Nothing on the page may show raw program values or a wording key that was never translated.
async function sane(where) {
  const body = await text('#app');
  for (const bad of ['undefined', '[object Object]', 'NaN', 'null']) assert(!new RegExp(`(^|[\\s:(])${bad.replace(/[[\]]/g, '\\$&')}($|[\\s,.)])`).test(body), `"${bad}" is shown on ${where}`);
  const keys = body.match(/(^|\s)(e|err|attn|why|act|role|status|seo|strGroup|ver|f)\.[A-Za-z][\w.]*(?=\s|$)/g);
  assert(!keys, `untranslated wording on ${where}: ${keys?.join(', ')}`);
}

async function login(role) {
  const a = acct(role);
  await page.waitFor(`!!document.querySelector('.auth-card')`, { label: 'the sign-in form' });
  await page.fill('.auth-card input[type=email]', a.email);
  await page.fill('.auth-card input[type=password]', a.password);
  await page.click('.auth-card button[type=submit]');
  await page.waitFor(`!!document.querySelector('.shell .hero')`, { label: 'the dashboard after sign-in' });
}

async function logout() {
  await hash('#/');
  await page.waitFor(`!!document.querySelector('.hero')`);
  await page.click('.side-user');
  await page.waitFor(`!!document.querySelector('.menu')`);
  await page.click('.menu .menu-item', { text: 'გასვლა' });
  await page.waitFor(`!!document.querySelector('.auth-card')`, { label: 'the sign-in form after sign-out' });
}

async function openRecord(collection, name) {
  await hash(`#/c/${collection}`);
  await page.waitFor(`location.hash === '#/c/${collection}' && document.querySelectorAll('.table tbody tr').length > 0`, { label: `the ${collection} list` });
  await page.fill('.toolbar .search input', name);
  await page.waitFor(`document.querySelectorAll('.table tbody tr').length === 1`, { label: `search narrows to ${name}` });
  await page.click('.table tbody tr');
  await page.waitFor(`!!document.querySelector('.edit-bar') && !!document.querySelector('.form')`, { label: 'the editor' });
}

const save = async () => {
  await noToasts();
  await page.click('.edit-bar .btn', { text: 'შენახვა' });
  return toastText();
};
const publish = async () => {
  await noToasts();
  await page.click('.edit-bar .btn', { text: 'გამოქვეყნება' });
  await page.waitFor(`document.querySelector('.edit-bar .pill')?.innerText.includes('გამოქვეყნებულია') && !document.querySelector('.edit-bar').innerText.includes('გამოუქვეყნებელი') || !!document.querySelector('.notice-box.is-bad')`, { label: 'published, or a list of problems' });
  const problems = await text('.notice-box.is-bad');
  assert(!problems, `publish refused: ${problems}`);
};
const setFiles = async (selector, files) => {
  const { root } = await page.cmd('DOM.getDocument', { depth: 0 });
  const { nodeId } = await page.cmd('DOM.querySelector', { nodeId: root.nodeId, selector });
  await page.cmd('DOM.setFileInputFiles', { files, nodeId });
};

try {
  await page.goto(`${URL_BASE}/admin/`);

  await step('A0 first visit asks for the first account and creates it', async () => {
    await page.waitFor(`!!document.querySelector('.auth-card')`);
    assert((await text('.auth-card h2')) === 'პირველი ანგარიში', `the setup title is "${await text('.auth-card h2')}"`);
    assert((await text('.auth-brand')).trim() === 'GRDC', 'the brand on the sign-in screen is not GRDC');
    await shot('00-setup');
    const o = acct('owner');
    await page.fill('.auth-card input[type=text]', o.name);
    await page.fill('.auth-card input[type=email]', o.email);
    await page.fill('.auth-card input[type=password]', 'short');
    await page.click('.auth-card button[type=submit]');
    await page.waitFor(`document.querySelector('.form-error') && !document.querySelector('.form-error').hidden`, { label: 'a short password is refused' });
    page.problems.length = 0; // the refused request is logged by the browser as a 422
    await page.fill('.auth-card input[type=password]', o.password);
    await page.click('.auth-card button[type=submit]');
    await page.waitFor(`!!document.querySelector('.shell .hero')`, { label: 'the dashboard after setup' });
    for (const a of accounts.filter((x) => x.role !== 'owner')) app.auth.insertUser({ ...a, uiLang: 'ka' });
    const again = await page.eval(`fetch('/api/admin/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'x', email: 'second@grdc.test', password: 'another-long-password-1' }) }).then((r) => r.status)`);
    assert(again === 409 || again === 403, `a second setup answered ${again}`);
    page.problems.length = 0;
    await logout();
  });

  await step('A1 sign-in screen', async () => {
    await page.waitFor(`!!document.querySelector('.auth-card')`);
    assert((await text('.auth-card h2')) === 'შესვლა', 'the sign-in title is missing');
    assert((await page.eval('document.title')).startsWith('GRDC'), 'the tab title does not say GRDC');
    await shot('01-login');
  });

  await step('A2 wrong password is refused with a message', async () => {
    await page.fill('.auth-card input[type=email]', acct('owner').email);
    await page.fill('.auth-card input[type=password]', 'not-the-password');
    await page.click('.auth-card button[type=submit]');
    await page.waitFor(`document.querySelector('.form-error') && !document.querySelector('.form-error').hidden`);
    assert((await text('.form-error')).includes('არასწორია'), 'no wrong-password message');
    page.problems.length = 0; // the refused request is logged by the browser as a 401
  });

  await step('A3 sign in as owner, dashboard', async () => {
    await login('owner');
    assert((await count('.tile')) === 4, `dashboard tiles: ${await count('.tile')}`);
    const tiles = await text('.tiles');
    assert(/5\s*პროექტები/.test(tiles) && /3\s*ქრონიკა/.test(tiles) && /3\s*გუნდი/.test(tiles) && /12\s*მედია/.test(tiles), `tile numbers: ${tiles.replace(/\s+/g, ' ')}`);
    assert((await text('.hero-state')).includes('დამალულია საძიებო სისტემებისგან'), 'the dashboard does not say that the site is hidden from search engines');
    assert((await count('.attn')) >= 3, 'the needs-attention list is short');
    await page.sleep(300);
    await sane('dashboard');
    await shot('02-dashboard');
  });

  await step('B1 projects list shows the five projects, with their photos', async () => {
    await hash('#/c/projects');
    await page.waitFor(`document.querySelectorAll('.table tbody tr').length === 5`, { label: '5 rows' });
    await page.waitFor(`[...document.querySelectorAll('.table tbody img')].length === 5 && [...document.querySelectorAll('.table tbody img')].every((i) => i.complete && i.naturalWidth > 0)`, { label: 'five loaded thumbnails' });
    await sane('projects list');
    await shot('03-projects');
  });

  await step('B2 search narrows the list, also for Georgian letters', async () => {
    await page.fill('.toolbar .search input', 'lisi');
    await page.waitFor(`document.querySelectorAll('.table tbody tr').length === 1 && document.querySelector('.table tbody').innerText.includes('ლისის ტბა')`, { label: 'one row: Lisi Lake, named in the language of the admin' });
    await page.fill('.toolbar .search input', 'ნატახტარი');
    await page.waitFor(`document.querySelectorAll('.table tbody tr').length === 1 && document.querySelector('.table tbody').innerText.includes('ნატახტარი')`, { label: 'Georgian search finds Natakhtari' });
    await page.fill('.toolbar .search input', '');
    await page.waitFor(`document.querySelectorAll('.table tbody tr').length === 5`);
  });

  await step('B3 a filter chip filters and can be cleared', async () => {
    await page.click('.filters .chip');
    await page.waitFor(`!!document.querySelector('.menu')`);
    await shot('04-filter-menu');
    await page.click('.menu .menu-item', { text: 'სამუშაო ვერსია' });
    await page.waitFor(`location.hash.includes('f.status=draft') && document.querySelectorAll('.table tbody tr').length === 0`, { label: 'draft filter in the address, no drafts' });
    await page.click('.filters .btn', { text: 'ფილტრების მოხსნა' });
    await page.waitFor(`!location.hash.includes('f.status') && document.querySelectorAll('.table tbody tr').length === 5`);
  });

  let projectId = null;
  await step('C1 editor opens with tabs, language bar and side panels', async () => {
    await openRecord('projects', 'Lisi');
    projectId = await page.eval(`location.hash.split('/')[3].split('?')[0]`);
    assert((await count('.tab')) === 4, `expected four tabs for a project, saw ${await count('.tab')}`);
    assert((await count('.langbar')) === 1, 'no language bar');
    await page.waitFor(`document.querySelectorAll('.edit-aside .panel').length >= 2`, { label: 'side panels' });
    await page.sleep(300);
    await sane('project editor');
    await shot('05-editor');
  });

  await step('C2 a saved change waits for publishing: the public page keeps the old text', async () => {
    assert(await page.eval(`document.querySelector('.edit-bar .btn').disabled`), 'Save should be off before any change');
    await page.fill('[data-path="text"] textarea', 'A lakeside district planned around the water. TEST-EDIT-ONE.');
    assert((await text('.edit-bar')).includes('შეუნახავი ცვლილებები'), 'no unsaved marker');
    const msg = await save();
    assert(msg.includes('შენახულია'), `unexpected toast: ${msg}`);
    const doc = await api(`/api/admin/c/projects/${projectId}`);
    assert(doc.data.text.en.includes('TEST-EDIT-ONE'), 'the description was not stored');
    assert(doc.dirty === true && doc.status === 'published', 'a saved change on a published record should wait for publishing');
    assert(!(await visitor('/en')).html.includes('TEST-EDIT-ONE'), 'an unpublished change leaked to the public page');
    const preview = await page.eval(`fetch('/en?preview=1', { credentials: 'same-origin' }).then((r) => r.text())`);
    assert(preview.includes('TEST-EDIT-ONE'), 'the staff preview does not show the saved draft');
    assert(!(await visitor('/en?preview=1')).html.includes('TEST-EDIT-ONE'), 'the preview address shows drafts to a visitor without a session');
  });

  await step('C3 publishing puts the change on the public page', async () => {
    await publish();
    const en = await visitor('/en');
    assert(en.html.includes('TEST-EDIT-ONE'), 'the published change is not on /en');
    assert(!(await visitor('/ka')).shown.includes('TEST-EDIT-ONE'), 'the English text appeared on the Georgian page');
    await shot('06-published');
  });

  await step('C4 side by side: the Georgian text, saved and published, reaches /ka only', async () => {
    await page.click('.langbar .switch input');
    await page.waitFor(`document.querySelectorAll('.pair').length > 0`, { label: 'paired fields' });
    await shot('07-side-by-side');
    await page.fill('[data-path="text"] textarea', 'ტბის პირას დაგეგმილი უბანი. სატესტო-ცვლილება.', { index: 1 });
    await save();
    const doc = await api(`/api/admin/c/projects/${projectId}`);
    assert(doc.data.text.ka.includes('სატესტო-ცვლილება'), 'the Georgian text was not stored');
    assert(!(await visitor('/ka')).html.includes('სატესტო-ცვლილება'), 'an unpublished Georgian change leaked');
    await publish();
    assert((await visitor('/ka')).shown.includes('სატესტო-ცვლილება'), 'the published Georgian change is not on /ka');
    assert(!(await visitor('/en')).shown.includes('სატესტო-ცვლილება'), 'the Georgian text appeared on the English page');
    await page.click('.langbar .switch input');
  });

  await step('C5 versions and history open; an earlier version can be restored', async () => {
    await page.click('.edit-bar .btn-icon');
    await page.waitFor(`!!document.querySelector('.menu')`);
    await shot('08-more-menu');
    await page.click('.menu .menu-item', { text: 'ვერსიები' });
    await page.waitFor(`document.querySelectorAll('.drawer .activity li').length >= 3`, { label: 'version rows' });
    await shot('09-versions');
    const rows = await count('.drawer .activity li');
    await page.eval(`(document.querySelectorAll('.drawer .activity li')[${rows - 1}].querySelector('.btn').click(), true)`);
    await page.waitFor(`!!document.querySelector('.modal')`, { label: 'the restore question' });
    await page.eval(`([...document.querySelectorAll('.modal-foot .btn')].pop().click(), true)`);
    await page.waitFor(`!document.querySelector('.drawer') && !document.querySelector('.modal')`, { label: 'the drawer closes after restoring' });
    const doc = await api(`/api/admin/c/projects/${projectId}`);
    assert(!doc.data.text.en.includes('TEST-EDIT-ONE'), 'restoring the first version did not bring the old text back');
    assert((await visitor('/en')).html.includes('TEST-EDIT-ONE'), 'restoring a version changed the public page before publishing');
    await publish();
    assert(!(await visitor('/en')).html.includes('TEST-EDIT-ONE'), 'the restored text did not reach the public page after publishing');
    await page.click('.edit-bar .btn-icon');
    await page.click('.menu .menu-item', { text: 'ისტორია' });
    await page.waitFor(`document.querySelectorAll('.drawer .activity li').length >= 5`, { label: 'history rows' });
    await page.sleep(200);
    await shot('10-history');
    await page.key('Escape');
    await page.waitFor(`!document.querySelector('.drawer')`);
  });

  await step('C6 leaving with unsaved changes asks first', async () => {
    await page.fill('[data-path="text"] textarea', 'Temporary text');
    await hash('#/c/records');
    await page.waitFor(`!!document.querySelector('.modal')`, { label: 'the unsaved-changes question' });
    await shot('11-unsaved-guard');
    await page.click('.modal-foot .btn', { text: 'გაუქმება' });
    await page.waitFor(`!document.querySelector('.modal') && location.hash.includes('/c/projects/')`, { label: 'still on the editor' });
    await hash('#/c/records');
    await page.waitFor(`!!document.querySelector('.modal')`);
    await page.click('.modal-foot .btn', { text: 'დატოვება' });
    await page.waitFor(`location.hash === '#/c/records' && !!document.querySelector('.page-title')`);
  });

  await step('C7 validation: a wrong value is refused on saving; an incomplete record may be kept as a draft but not published', async () => {
    await openRecord('projects', 'Natakhtari');
    const id = await page.eval(`location.hash.split('/')[3].split('?')[0]`);
    await page.fill('[data-path="order"] input', '999999999');
    await noToasts();
    await page.click('.edit-bar .btn', { text: 'შენახვა' });
    await page.waitFor(`!!document.querySelector('[data-path="order"].has-error') && document.querySelector('[data-path="order"] input').getAttribute('aria-invalid') === 'true'`, { label: 'the error on the order field' });
    await shot('12-validation');
    assert((await api(`/api/admin/c/projects/${id}`)).data.order === 40, 'a value over the limit was stored');
    await page.fill('[data-path="order"] input', '40');
    await page.fill('[data-path="name"] input', '');
    const msg = await save();
    assert(msg.includes('შენახულია'), `saving an incomplete draft: ${msg}`);
    await noToasts();
    await page.click('.edit-bar .btn', { text: 'გამოქვეყნება' });
    await page.waitFor(`!!document.querySelector('.notice-box.is-bad')`, { label: 'the list of problems' });
    assert((await text('.notice-box.is-bad')).includes('სახელი'), `the refusal does not name the field: ${await text('.notice-box.is-bad')}`);
    await shot('12b-publish-blocked');
    const en = await visitor('/en');
    assert(en.shown.includes('Natakhtari'), 'the public page lost the project although publishing was refused');
    await page.fill('[data-path="name"] input', 'Natakhtari');
    await save();
    await publish();
    page.problems.length = 0; // the two refused requests are logged by the browser as 422
  });

  await step('D1 new chronology entry: create, publish (on the page), take off, bin, restore', async () => {
    await hash('#/c/records/new');
    await page.waitFor(`!!document.querySelector('.form') && location.hash === '#/c/records/new'`);
    await page.fill('[data-path="year"] input', '2099');
    await page.fill('[data-path="title"] input', 'Test entry for the check');
    await page.fill('[data-path="body"] textarea', 'This entry exists only in the test copy.');
    await page.fill('[data-path="order"] input', '99');
    await shot('13-new-record');
    const msg = await save();
    assert(msg.includes('შეიქმნა'), `unexpected toast: ${msg}`);
    await page.waitFor(`/^#\\/c\\/records\\/rc_/.test(location.hash)`, { label: 'the address of the new record' });
    assert(!(await visitor('/en')).html.includes('Test entry for the check'), 'a draft is on the public page');
    await publish();
    assert((await visitor('/en')).shown.includes('Test entry for the check'), 'the published entry is not on /en');
    assert(!(await visitor('/ka')).shown.includes('Test entry for the check'), 'an entry without a Georgian title is on /ka');
    await page.click('.edit-bar .btn-icon');
    await page.click('.menu .menu-item', { text: 'ურნაში გადატანა' });
    await page.waitFor(`!!document.querySelector('.modal')`);
    await page.click('.modal-foot .btn-danger');
    await page.waitFor(`location.hash === '#/c/records'`, { label: 'back on the list' });
    assert(!(await visitor('/en')).html.includes('Test entry for the check'), 'a binned entry is still on the public page');
    await hash('#/c/records?trashed=1');
    await page.waitFor(`document.querySelectorAll('.table tbody tr').length === 1`, { label: 'one record in the bin' });
    await page.click('.table tbody tr');
    await page.waitFor(`!!document.querySelector('.notice-box.is-warn .btn')`);
    await page.click('.notice-box.is-warn .btn');
    await page.waitFor(`!document.querySelector('.pill-bad')`, { label: 'restored' });
  });

  let mediaId = null;
  await step('E1 photo upload: stored, a phone copy is made, alt text saved', async () => {
    const file = path.join(profileDir, 'test-photo.png');
    fs.writeFileSync(file, png(1600, 1000, [23, 36, 32]));
    await hash('#/c/media');
    await page.waitFor(`!!document.querySelector('.drop input[type=file]') && document.querySelectorAll('.grid-media .media-card').length === 12`, { label: 'the media library with 12 photos' });
    await page.sleep(300);
    await sane('media library');
    await shot('14-media');
    await page.eval(`(window.__cards = [...document.querySelectorAll('.grid-media .media-card')].map((c) => c.getAttribute('href')), true)`);
    await setFiles('.drop input[type=file]', [file]);
    const fresh = `[...document.querySelectorAll('.grid-media .media-card')].find((c) => !window.__cards.includes(c.getAttribute('href')))`;
    await page.waitFor(`!!${fresh}`, { label: 'the uploaded photo' });
    const list = await api('/api/admin/c/media?limit=50');
    assert(list.total === 13, `media records after one upload: ${list.total}`);
    mediaId = await page.eval(`${fresh}.getAttribute('href').split('/').pop()`);
    await page.waitFor(`fetch('/api/admin/c/media/${mediaId}', { credentials: 'same-origin' }).then((r) => r.json()).then((d) => !!d.data.smallUrl)`, { label: 'the phone copy' });
    const doc = await api(`/api/admin/c/media/${mediaId}`);
    assert(doc.data.width === 1600 && doc.data.height === 1000 && doc.data.mime === 'image/png', `stored as ${doc.data.mime} ${doc.data.width}x${doc.data.height}`);
    assert(doc.data.smallWidth === 1140 && /^\/media\/[a-f0-9]{20}-s\.jpg$/.test(doc.data.smallUrl), `phone copy: ${doc.data.smallUrl} ${doc.data.smallWidth}`);
    const served = await fetch(URL_BASE + doc.data.url);
    assert(served.status === 200 && served.headers.get('content-type') === 'image/png' && served.headers.get('x-content-type-options') === 'nosniff', 'the upload is not served as a PNG with nosniff');
    await page.eval(`(${fresh}.click(), true)`);
    await page.waitFor(`!!document.querySelector('.preview-img img')`);
    await page.fill('[data-path="alt"] input, [data-path="alt"] textarea', 'Dark green test picture');
    await page.fill('[data-path="kind"] select', 'visual');
    await save();
    await shot('15-media-edit');
    const bad = await page.eval(`fetch('/api/admin/media?filename=x.png', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': '', 'Content-Type': 'image/png' }, body: 'x' }).then((r) => r.status)`);
    assert(bad === 403, `an upload without the CSRF token returned ${bad}`);
    page.problems.length = 0;
  });

  await step('E2 a file that is not a photo is refused by name', async () => {
    const file = path.join(profileDir, 'picture.png');
    fs.writeFileSync(file, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    await hash('#/c/media');
    await page.waitFor(`!!document.querySelector('.drop input[type=file]')`);
    await noToasts();
    await setFiles('.drop input[type=file]', [file]);
    const msg = await page.waitFor(`[...document.querySelectorAll('.toast')].map((t) => t.innerText).find((t) => t.includes('picture.png'))`, { label: 'a refusal that names the file' });
    assert(msg.includes('JPG'), `the refusal does not say which files are accepted: ${msg}`);
    assert((await api('/api/admin/c/media?limit=1')).total === 13, 'a file that is not a photo was stored');
    page.problems.length = 0;
  });

  await step('E3 the uploaded photo as a project image reaches the public page with its alt text and phone copy', async () => {
    const before = await api(`/api/admin/c/projects/${projectId}`);
    const res = await page.eval(`(async () => {
      const s = await fetch('/api/admin/session', { credentials: 'same-origin' }).then((r) => r.json());
      const head = { 'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf };
      const data = ${JSON.stringify({ ...before.data })};
      data.frames = [...(data.frames || []), ${JSON.stringify(mediaId)}];
      const saved = await fetch('/api/admin/c/projects/${projectId}', { method: 'PUT', credentials: 'same-origin', headers: head, body: JSON.stringify({ data, baseUpdatedAt: ${JSON.stringify(before.updatedAt)} }) });
      const pub = await fetch('/api/admin/c/projects/${projectId}/publish', { method: 'POST', credentials: 'same-origin', headers: head, body: '{}' });
      return [saved.status, pub.status];
    })()`);
    assert(res[0] === 200 && res[1] === 200, `save and publish answered ${res}`);
    const media = await api(`/api/admin/c/media/${mediaId}`);
    const site = await (await fetch(`${URL_BASE}/api/public/site`)).json();
    const flat = JSON.stringify(site);
    assert(flat.includes(media.data.url) && flat.includes(media.data.smallUrl), 'the uploaded photo is not in what the public page receives');
    assert(flat.includes('Dark green test picture'), 'the alt text is not in what the public page receives');
    assert(!flat.includes('rightsCleared') && !flat.includes('sourceNote') && !flat.includes('sourceUrl'), 'an internal field is in what the public page receives');
    await hash(`#/c/media/${mediaId}`);
    await page.waitFor(`!!document.querySelector('.preview-img img')`);
    await page.waitFor(`document.querySelector('.edit-aside').innerText.includes('Lisi')`, { label: 'the "used in" panel names the project' });
    await shot('16-media-usage');
  });

  await step('F1 translations page', async () => {
    await hash('#/translations');
    await page.waitFor(`!!document.querySelector('.page-title') && location.hash === '#/translations'`);
    await page.sleep(400);
    await sane('translations');
    await shot('17-translations');
  });

  await step('F2 site wording: change, save, the public page receives it, reset', async () => {
    await hash('#/strings');
    await page.waitFor(`document.querySelectorAll('.str-row').length > 20`);
    await sane('site wording');
    await shot('18-strings');
    const original = (await visitor('/en')).html;
    await page.fill('.str-row[data-key="hero.explore"] textarea, .str-row[data-key="hero.explore"] input', 'See the projects TEST');
    await noToasts();
    await page.click('.edit-bar .btn', { text: 'შენახვა' });
    await toastText();
    assert((await visitor('/en')).shown.includes('See the projects TEST'), 'the changed wording did not reach the public page');
    await page.click('.str-row[data-key="hero.explore"] .btn');
    await noToasts();
    await page.click('.edit-bar .btn', { text: 'შენახვა' });
    await toastText();
    const back = (await visitor('/en')).html;
    assert(!back.includes('See the projects TEST'), 'the default wording did not come back');
    assert(back.length === original.length, 'the page is not the same as before the wording change');
  });

  await step('G1 page content: the main heading, saved, changes the public page at once', async () => {
    await hash('#/g/company');
    await page.waitFor(`!!document.querySelector('.form') && location.hash === '#/g/company'`);
    assert((await count('.tab')) === 5, `page content tabs: ${await count('.tab')}`);
    await page.sleep(250);
    await sane('page content');
    await shot('19-company');
    await page.click('.tab', { text: 'კომპანია' });
    const intro = await page.eval(`document.querySelector('[data-path="intro"] textarea').value`);
    await page.fill('[data-path="intro"] textarea', `${intro} TEST-LEAD.`);
    await save();
    const en = await visitor('/en');
    assert(en.shown.includes('TEST-LEAD.'), 'the changed lead is not on the public page');
    await page.fill('[data-path="intro"] textarea', intro);
    await save();
    assert(!(await visitor('/en')).html.includes('TEST-LEAD.'), 'the lead did not go back');
  });

  await step('G2 search settings: preview panels, and the title reaches the page head', async () => {
    await hash('#/g/seo');
    await page.waitFor(`!!document.querySelector('.form') && location.hash === '#/g/seo'`);
    await page.waitFor(`document.querySelectorAll('.serp').length === 2 && !!document.querySelector('.edit-aside .preview-img img')`, { label: 'the search and sharing previews' });
    assert((await text('.edit-aside')).includes('დამალულია საძიებო სისტემებისგან'), 'the search panel does not say that indexing is off');
    await page.sleep(250);
    await sane('search settings');
    await shot('20-seo');
    const title = await page.eval(`document.querySelector('[data-path="title"] input').value`);
    await page.fill('[data-path="title"] input', 'GRDC test title');
    await page.waitFor(`document.querySelector('.serp-title').innerText === 'GRDC test title'`, { label: 'the preview follows the field' });
    await save();
    const en = await visitor('/en');
    assert(en.html.includes('<title>GRDC test title</title>') && en.html.includes('property="og:title" content="GRDC test title"'), 'the new title is not in the page head');
    assert(!(await visitor('/ka')).shown.includes('GRDC test title'), 'the English title is on the Georgian page');
    await page.fill('[data-path="title"] input', title);
    await save();
    for (const tab of ['გაზიარება', 'ორგანიზაციის მონაცემები', 'ინდექსაცია']) {
      await page.click('.tab', { text: tab });
      await page.sleep(150);
      await sane(`search settings, ${tab}`);
    }
    await shot('21-seo-indexing');
  });

  await step('G3 switching indexing on does not open a local address to search engines', async () => {
    await page.click('[data-path="indexing"] input');
    await save();
    const en = await visitor('/en');
    assert(en.headers.get('x-robots-tag') === 'noindex, nofollow' && en.html.includes('content="noindex, nofollow"'), 'a local address became indexable');
    assert((await visitor('/robots.txt')).html.includes('Disallow: /'), 'robots.txt opened on a local address');
    const status = await api('/api/admin/sitemap');
    assert(status.status.indexable === false && status.status.reasons.includes('localAddress') && !status.status.reasons.includes('switchOff'), `status: ${JSON.stringify(status.status)}`);
    await page.click('[data-path="indexing"] input');
    await save();
  });

  await step('G4 settings and redirects pages', async () => {
    await hash('#/g/settings');
    await page.waitFor(`!!document.querySelector('.form') && location.hash === '#/g/settings'`);
    await page.sleep(200);
    await sane('settings');
    await shot('22-settings');
    await hash('#/c/redirects/new');
    await page.waitFor(`!!document.querySelector('.form') && location.hash === '#/c/redirects/new'`);
    await page.fill('[data-path="from"] input', '/old-test-page');
    await page.fill('[data-path="to"] input', '/en#projects');
    const msg = await save();
    assert(msg.includes('შეიქმნა'), `unexpected toast: ${msg}`);
    const moved = await visitor('/old-test-page');
    assert(moved.status === 301 && moved.headers.get('location') === '/en#projects', `the redirect answered ${moved.status} ${moved.headers.get('location')}`);
    await shot('23-redirect');
  });

  await step('H1 staff accounts: list and add an account', async () => {
    await hash('#/users');
    await page.waitFor(`document.querySelectorAll('.table tbody tr').length === 4`, { label: 'four accounts' });
    await sane('staff accounts');
    await shot('24-users');
    await page.click('.page-head .btn-primary');
    await page.waitFor(`!!document.querySelector('.modal')`);
    await page.fill('.modal input[type=text]', 'ნინო ტესტი');
    await page.fill('.modal input[type=email]', 'nino@grdc.test');
    await shot('25-new-user');
    await page.click('.modal-foot .btn-primary');
    await page.waitFor(`document.querySelectorAll('.table tbody tr').length === 5`, { label: 'five accounts' });
    await page.sleep(200);
    await shot('26-user-created');
    await page.eval(`(document.querySelectorAll('.modal').forEach((m) => m.querySelector('.modal-foot .btn')?.click()), true)`);
  });

  await step('H2 change log', async () => {
    await hash('#/audit');
    await page.waitFor(`document.querySelectorAll('.table tbody tr').length > 5`);
    await sane('change log');
    await shot('27-audit');
  });

  await step('H3 my account', async () => {
    await hash('#/account');
    await page.waitFor(`document.querySelectorAll('form.card').length === 2`);
    await sane('my account');
    await shot('28-account');
  });

  await step('I1 quick find (Cmd+K)', async () => {
    await page.key('k', { meta: true });
    await page.waitFor(`!!document.querySelector('.find-input')`, { label: 'the quick-find box' });
    await page.fill('.find-input', 'kokh');
    await page.waitFor(`document.querySelector('.find-list')?.innerText.includes('Kokhta')`, { label: 'Kokhta in the results' });
    await shot('29-quick-find');
    await page.key('Escape');
  });

  await step('I2 interface language switch', async () => {
    await hash('#/');
    await page.waitFor(`!!document.querySelector('.hero')`);
    await page.click('.top .seg button', { text: 'EN' });
    await page.waitFor(`document.querySelector('.side-nav').innerText.includes('Projects')`, { label: 'English menu' });
    await page.sleep(300);
    await sane('English dashboard');
    await shot('30-english');
    for (const h of ['#/c/projects', '#/c/media', '#/g/seo', '#/strings', '#/translations', '#/users', '#/audit']) {
      await hash(h);
      await page.waitFor(`location.hash === '${h}' && !!document.querySelector('.page-title, .edit-bar')`, { label: h });
      await page.sleep(350);
      await sane(`English ${h}`);
    }
    await hash('#/');
    await page.waitFor(`!!document.querySelector('.hero')`);
    await page.click('.top .seg button', { text: 'KA' });
    await page.waitFor(`document.querySelector('.side-nav').innerText.includes('პროექტები')`);
  });

  await step('I3 phone widths: no page is wider than the screen', async () => {
    const pages = [['#/', '31-mobile-dashboard'], ['#/c/projects', '32-mobile-list'], [`#/c/projects/${projectId}`, '33-mobile-editor'], ['#/c/projects/new', null], ['#/c/records', null], ['#/c/media', '34-mobile-media'],
      [`#/c/media/${mediaId}`, null], ['#/c/redirects', null], ['#/g/company', null], ['#/g/seo', '35-mobile-seo'], ['#/g/settings', null], ['#/strings', '36-mobile-strings'], ['#/translations', null], ['#/users', null], ['#/audit', null], ['#/account', null]];
    for (const [w, hgt] of [[390, 844], [360, 740]]) {
      await page.resize(w, hgt);
      for (const [h, name] of pages) {
        await hash(h);
        await page.waitFor(`location.hash === '${h}' && !!document.querySelector('.hero, .page-title, .edit-bar, form.card')`, { label: h });
        await page.sleep(350);
        if (name && w === 390) await shot(name);
        // The page is measured against the screen itself: a phone browser zooms out to fit overflowing content, which hides it from window.innerWidth.
        const over = await page.eval(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
        const client = await page.eval(`document.documentElement.clientWidth`);
        assert(client === w, `${h}: the layout is ${client}px wide on a ${w}px screen`);
        assert(over <= 0, `${h} is ${over}px wider than a ${w}px screen`);
      }
    }
    await page.resize(1440, 900);
  });

  await step('I4 keyboard and labels: every field in the editor has a label, the page has one main area', async () => {
    await hash(`#/c/projects/${projectId}`);
    await page.waitFor(`!!document.querySelector('.form')`);
    const unlabeled = await page.eval(`[...document.querySelectorAll('.form input:not([type=hidden]), .form textarea, .form select')].filter((el) => !(el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.closest('label'))).map((el) => el.closest('[data-path]')?.dataset.path || el.outerHTML.slice(0, 80))`);
    assert(unlabeled.length === 0, `fields without a label: ${unlabeled.join(', ')}`);
    const nameless = await page.eval(`[...document.querySelectorAll('#app button, #app a')].filter((el) => !(el.innerText.trim() || el.getAttribute('aria-label') || el.title)).map((el) => el.outerHTML.slice(0, 90))`);
    assert(nameless.length === 0, `buttons or links without a name: ${nameless.join(' | ')}`);
    assert((await count('main')) === 1 && (await count('nav[aria-label]')) >= 1, 'the page has no single main area or labelled navigation');
    assert((await page.eval(`document.documentElement.lang`)) === 'ka', 'the admin does not declare its language');
  });

  await step('J1 sign out ends the session', async () => {
    await logout();
    const s = await api('/api/admin/session');
    assert(s.user === null, 'the session is still alive after sign-out');
    const status = await page.eval(`fetch('/api/admin/dashboard', { credentials: 'same-origin' }).then((r) => r.status)`);
    assert(status === 401, `the admin API answered ${status} after sign-out`);
    page.problems.length = 0;
  });

  await step('K1 translator: only the translation can be changed, no publishing', async () => {
    await login('translator');
    await openRecord('projects', 'Lisi');
    await page.waitFor(`document.querySelectorAll('.pair').length > 0`, { label: 'side-by-side for a translator' });
    const en = await page.eval(`document.querySelectorAll('[data-path="text"] textarea')[0].disabled`);
    const ka = await page.eval(`document.querySelectorAll('[data-path="text"] textarea')[1].disabled`);
    assert(en === true && ka === false, `English disabled: ${en}, Georgian disabled: ${ka}`);
    assert(!(await text('.edit-bar')).includes('გამოქვეყნება'), 'a translator sees a publish button');
    assert(await page.eval(`document.querySelector('[data-path="order"] input').disabled`), 'a translator can change the order');
    await page.fill('[data-path="text"] textarea', 'ტბის პირას დაგეგმილი უბანი. მთარგმნელის ვერსია.', { index: 1 });
    const msg = await save();
    assert(msg.includes('შენახულია'), `translator save: ${msg}`);
    await shot('37-translator');
    assert(!(await visitor('/ka')).html.includes('მთარგმნელის ვერსია'), "a translator's change went public without publishing");
    assert(!(await text('.side-nav')).includes('მომხმარებლები'), 'a translator sees the accounts page');
    await logout();
    page.problems.length = 0;
  });

  await step('K2 viewer: read only', async () => {
    await login('viewer');
    await openRecord('projects', 'Lisi');
    assert(!(await text('.edit-bar')).includes('შენახვა'), 'a viewer sees a save button');
    assert(await page.eval(`[...document.querySelectorAll('.form input, .form textarea, .form select')].every((el) => el.disabled)`), 'a viewer has an editable field');
    await shot('38-viewer');
    await hash('#/c/media');
    await page.waitFor(`document.querySelectorAll('.grid-media .media-card').length > 0`);
    assert((await count('.drop input[type=file]')) === 0, 'a viewer sees the upload area');
    await logout();
    page.problems.length = 0;
  });

  await step('K3 editor: content yes, accounts, settings and indexing no', async () => {
    await login('editor');
    const side = await text('.side-nav');
    assert(!side.includes('მომხმარებლები') && !side.includes('ცვლილებების ჟურნალი'), 'an editor sees accounts or the change log');
    await hash('#/g/settings');
    await page.waitFor(`!!document.querySelector('.form') && location.hash === '#/g/settings'`);
    assert(!(await text('.edit-bar')).includes('შენახვა'), 'an editor can save site settings');
    await hash('#/g/seo');
    await page.waitFor(`!!document.querySelector('.form') && location.hash === '#/g/seo'`);
    await page.click('.tab', { text: 'ინდექსაცია' });
    await page.waitFor(`!!document.querySelector('[data-path="indexing"] input')`);
    assert(await page.eval(`document.querySelector('[data-path="indexing"] input').disabled`), 'an editor can switch indexing');
    await logout();
    page.problems.length = 0;
  });
} finally {
  await page.close();
  await new Promise((r) => setTimeout(r, 400));
  try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); } catch { /* Chrome was still writing; the folder is in the system temp directory */ }
  await app.stop();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} steps passed. Screenshots: ${shots}`);
for (const f of failed) console.log(` - ${f.name}: ${f.note}`);
process.exit(failed.length ? 1 : 0);
