// The content backend through its HTTP API, on a throw-away copy: saving, publishing, versions,
// the bin, uploads, wording, redirects, and what each of them does to the public page.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startApp, client, upload, png, jpeg, webp, gif, pngHeader } from './helpers.mjs';

let app, owner, editor, translator, viewer;
const A = '/api/admin';
const site = async () => (await fetch(`${app.base}/api/public/site`)).json();
const page = async (p) => { const r = await fetch(app.base + p, { redirect: 'manual' }); const html = await r.text(); return { status: r.status, headers: r.headers, html, shown: html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') }; };
const project = async (name) => (await owner.get(`${A}/c/projects?q=${encodeURIComponent(name)}`)).data.items[0];
const full = async (c, collection, id) => (await c.get(`${A}/c/${collection}/${id}`)).data;
const errs = (res) => (res.data?.errors || []).map((e) => `${e.path}${e.locale ? `.${e.locale}` : ''}:${e.code}`).sort();

before(async () => {
  app = await startApp({ users: [
    { email: 'owner@grdc.test', role: 'owner' }, { email: 'editor@grdc.test', role: 'editor' },
    { email: 'translator@grdc.test', role: 'translator', locales: ['ka'] }, { email: 'viewer@grdc.test', role: 'viewer' },
  ] });
  [owner, editor, translator, viewer] = [client(app.base), client(app.base), client(app.base), client(app.base)];
  assert.equal((await owner.login('owner@grdc.test')).status, 200);
  assert.equal((await editor.login('editor@grdc.test')).status, 200);
  assert.equal((await translator.login('translator@grdc.test')).status, 200);
  assert.equal((await viewer.login('viewer@grdc.test')).status, 200);
});
after(async () => { await app.stop(); });

test('the starting content is complete and published', async () => {
  const d = (await owner.get(`${A}/dashboard`)).data;
  assert.deepEqual({ projects: d.counts.projects.live, records: d.counts.records.live, people: d.counts.people.live, media: d.counts.media.total }, { projects: 5, records: 3, people: 3, media: 12 });
  const s = await site();
  assert.deepEqual(s.projects.map((p) => p.name.en), ['Kokhta / Mitarbi', 'Tbilisi Central', 'Lisi Lake', 'Natakhtari', 'Airport Lands']);
  assert.equal(s.records.length, 3);
  assert.equal(s.people.length, 3);
  for (const p of s.projects) {
    assert.ok(p.name.ka && p.text.en && p.text.ka && p.image?.src, `${p.name.en} is incomplete`);
    assert.ok(p.image.alt.en && p.image.alt.ka, `${p.name.en}: the image has no description`);
  }
  assert.equal(d.site.indexable, false);
  assert.deepEqual(d.site.reasons, ['localAddress', 'switchOff']);
  // Nothing in the starting content claims to be confirmed.
  const all = (await owner.get(`${A}/c/projects?limit=50`)).data.items;
  assert.ok(all.every((p) => p.cols['verification.verified'] === false));
  const media = (await owner.get(`${A}/c/media?limit=50`)).data.items;
  assert.ok(media.every((m) => m.cols.rightsCleared === false), 'a starting photo is marked as cleared for use');
});

test('save keeps the change as a draft; publish puts it on the page; unpublish takes the record off', async () => {
  const p = await project('Airport');
  const doc = await full(owner, 'projects', p.id);
  const saved = await owner.put(`${A}/c/projects/${p.id}`, { data: { ...doc.data, text: { ...doc.data.text, en: 'Land near the airport. SAVE-TEST.' } }, baseUpdatedAt: doc.updatedAt });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.dirty, true);
  assert.equal(saved.data.status, 'published');
  assert.ok(!(await page('/en')).shown.includes('SAVE-TEST'), 'a draft reached the page');
  assert.ok(!JSON.stringify(await site()).includes('SAVE-TEST'), 'a draft reached the public data');
  const pub = await owner.post(`${A}/c/projects/${p.id}/publish`);
  assert.equal(pub.status, 200);
  assert.equal(pub.data.dirty, false);
  assert.ok((await page('/en')).shown.includes('SAVE-TEST'));
  assert.ok(!(await page('/ka')).shown.includes('SAVE-TEST'));
  const off = await owner.post(`${A}/c/projects/${p.id}/unpublish`);
  assert.equal(off.data.status, 'draft');
  assert.equal((await site()).projects.length, 4);
  assert.ok(!(await page('/en')).shown.includes('Airport Lands'));
  await owner.put(`${A}/c/projects/${p.id}`, { data: doc.data });
  assert.equal((await owner.post(`${A}/c/projects/${p.id}/publish`)).status, 200);
  assert.equal((await site()).projects.length, 5);
});

test('two people editing the same record: the second save is refused, not silently overwritten', async () => {
  const p = await project('Natakhtari');
  const mine = await full(owner, 'projects', p.id);
  const theirs = await full(editor, 'projects', p.id);
  const first = await editor.put(`${A}/c/projects/${p.id}`, { data: { ...theirs.data, order: 41 }, baseUpdatedAt: theirs.updatedAt });
  assert.equal(first.status, 200);
  const second = await owner.put(`${A}/c/projects/${p.id}`, { data: { ...mine.data, order: 42 }, baseUpdatedAt: mine.updatedAt });
  assert.equal(second.status, 409);
  assert.equal(second.data.error, 'conflict');
  assert.equal((await full(owner, 'projects', p.id)).data.order, 41);
  const back = await full(owner, 'projects', p.id);
  await owner.put(`${A}/c/projects/${p.id}`, { data: { ...back.data, order: 40 }, baseUpdatedAt: back.updatedAt });
  await owner.post(`${A}/c/projects/${p.id}/publish`);
});

test('every save is a version; an earlier version can be brought back', async () => {
  const p = await project('Lisi');
  const start = await full(owner, 'projects', p.id);
  for (const n of [1, 2, 3]) {
    const cur = await full(owner, 'projects', p.id);
    await owner.put(`${A}/c/projects/${p.id}`, { data: { ...cur.data, place: { ...cur.data.place, en: `Tbilisi v${n}` } } });
  }
  const versions = (await owner.get(`${A}/c/projects/${p.id}/versions`)).data.items;
  assert.deepEqual(versions.slice(0, 3).map((v) => v.kind), ['save', 'save', 'save']);
  const v2 = versions[1];
  assert.equal((await owner.get(`${A}/c/projects/${p.id}/versions/${v2.id}`)).data.data.place.en, 'Tbilisi v2');
  const restored = await owner.post(`${A}/c/projects/${p.id}/versions/${v2.id}/restore`);
  assert.equal(restored.status, 200);
  assert.equal(restored.data.data.place.en, 'Tbilisi v2');
  assert.equal(restored.data.dirty, true, 'a restored version waits for publishing like any change');
  assert.ok(!(await page('/en')).shown.includes('Tbilisi v2'));
  assert.equal((await viewer.post(`${A}/c/projects/${p.id}/versions/${v2.id}/restore`)).status, 403);
  assert.equal((await owner.get(`${A}/c/projects/${p.id}/versions/999999`)).status, 404);
  await owner.put(`${A}/c/projects/${p.id}`, { data: start.data });
  await owner.post(`${A}/c/projects/${p.id}/publish`);
  const history = (await owner.get(`${A}/c/projects/${p.id}/history`)).data.items;
  assert.ok(history.some((h) => h.action === 'update' && h.detail?.changed?.includes('place.en')), 'the change log does not name the changed field');
});

test('validation: wrong values are refused with the field named; an incomplete record stays a draft', async () => {
  const bad = await owner.post(`${A}/c/records`, { data: { year: 'x'.repeat(13), title: { en: 'T'.repeat(121) }, url: 'javascript:alert(1)', order: -1 } });
  assert.equal(bad.status, 422);
  assert.deepEqual(errs(bad), ['order:outOfRange', 'source:required', 'title.en:tooLong', 'url:invalidUrl', 'year:tooLong']);
  const draft = await owner.post(`${A}/c/records`, { data: { year: '2001', title: { ka: 'მხოლოდ ქართულად' } } });
  assert.equal(draft.status, 200);
  assert.equal(draft.data.status, 'draft');
  const pub = await owner.post(`${A}/c/records/${draft.data.id}/publish`);
  assert.equal(pub.status, 422);
  assert.deepEqual(errs(pub), ['body.en:required', 'title.en:required']);
  assert.equal((await site()).records.length, 3);
  const withSource = await owner.put(`${A}/c/records/${draft.data.id}`, { data: { ...draft.data.data, title: { en: 'Only a draft', ka: '' }, body: { en: 'Body', ka: '' }, source: 'Civil.ge' } });
  assert.equal(withSource.status, 200);
  assert.deepEqual(errs(await owner.post(`${A}/c/records/${draft.data.id}/publish`)), ['url:required'], 'a source name without its link');
  await owner.post(`${A}/c/records/${draft.data.id}/trash`);
  assert.equal((await owner.post(`${A}/c/records/${draft.data.id}/destroy`)).status, 200);
});

test('a record appears in a language only when it has a title in it', async () => {
  const made = await owner.post(`${A}/c/records`, { data: { year: '2098', title: { en: 'English only entry', ka: '' }, body: { en: 'Text', ka: '' }, order: 5 } });
  assert.equal((await owner.post(`${A}/c/records/${made.data.id}/publish`)).status, 200);
  assert.ok((await page('/en')).shown.includes('English only entry'));
  const ka = await page('/ka');
  assert.ok(!ka.shown.includes('English only entry') && !ka.shown.includes('2098'), 'an untranslated entry is shown on the Georgian page');
  const cur = await full(owner, 'records', made.data.id);
  await owner.put(`${A}/c/records/${made.data.id}`, { data: { ...cur.data, title: { ...cur.data.title, ka: 'ქართული სათაური' }, body: { ...cur.data.body, ka: 'ტექსტი' } } });
  await owner.post(`${A}/c/records/${made.data.id}/publish`);
  assert.ok((await page('/ka')).shown.includes('ქართული სათაური'));
  await owner.post(`${A}/c/records/${made.data.id}/trash`);
  await owner.post(`${A}/c/records/${made.data.id}/destroy`);
});

test('the bin: off the page at once, restorable as it was, and deleted for good only by an owner or admin', async () => {
  const made = await editor.post(`${A}/c/people`, { data: { name: { en: 'Test Person', ka: 'სატესტო პირი' }, title: { en: 'Tester', ka: '' }, order: 90 } });
  assert.equal(made.status, 200);
  await editor.post(`${A}/c/people/${made.data.id}/publish`);
  assert.ok((await page('/en')).shown.includes('Test Person'));
  assert.equal((await editor.post(`${A}/c/people/${made.data.id}/destroy`)).status, 403, 'an editor deleted a record for good');
  assert.equal((await owner.post(`${A}/c/people/${made.data.id}/destroy`)).status, 409, 'a record outside the bin was deleted for good');
  assert.equal((await editor.post(`${A}/c/people/${made.data.id}/trash`)).status, 200);
  assert.ok(!(await page('/en')).shown.includes('Test Person'));
  assert.equal((await owner.get(`${A}/c/people`)).data.total, 3);
  assert.equal((await owner.get(`${A}/c/people?trashed=1`)).data.total, 1);
  assert.equal((await owner.put(`${A}/c/people/${made.data.id}`, { data: made.data.data })).status, 409, 'a record in the bin was edited');
  const back = await editor.post(`${A}/c/people/${made.data.id}/restore`);
  assert.equal(back.status, 200);
  assert.equal(back.data.status, 'published', 'a record comes out of the bin in the state it went in');
  assert.ok((await page('/en')).shown.includes('Test Person'), 'a restored published record is not back on the page');
  await owner.post(`${A}/c/people/${made.data.id}/trash`);
  assert.equal((await owner.post(`${A}/c/people/${made.data.id}/destroy`)).status, 200);
  assert.equal((await owner.get(`${A}/c/people/${made.data.id}`)).status, 404);
});

test('a photo that a record uses cannot be binned', async () => {
  const p = await project('Kokhta');
  const doc = await full(owner, 'projects', p.id);
  const res = await owner.post(`${A}/c/media/${doc.data.image}/trash`);
  assert.equal(res.status, 409);
  assert.equal(res.data.error, 'referenced');
  assert.ok(res.data.references.some((r) => r.id === p.id));
  const refs = (await owner.get(`${A}/c/media/${doc.data.image}/references`)).data.items;
  assert.ok(refs.some((r) => r.collection === 'projects' && r.id === p.id));
  const missing = await owner.put(`${A}/c/projects/${p.id}`, { data: { ...doc.data, image: 'md_doesnotexist0' } });
  assert.equal(missing.status, 422, 'a record may point at a photo that does not exist');
});

test('uploads: photos are accepted by content, described, given a phone copy, and reach the page', async () => {
  const before = (await owner.get(`${A}/c/media`)).data.total;
  const up = await upload(owner, png(1600, 1000), '../../Evil <b>name</b>.png');
  assert.equal(up.status, 200);
  assert.match(up.data.data.url, /^\/media\/[a-f0-9]{20}\.png$/);
  assert.deepEqual([up.data.data.mime, up.data.data.width, up.data.data.height], ['image/png', 1600, 1000]);
  assert.equal(up.data.data.rightsCleared, false, 'an upload starts as cleared for use');
  assert.ok(fs.existsSync(path.join(app.dataDir, 'uploads', up.data.data.filename)));
  assert.deepEqual(fs.readdirSync(app.dataDir).sort(), ['uploads'], 'the upload wrote outside its folder');
  const again = await upload(owner, png(1600, 1000), 'same.png');
  assert.equal(again.data.duplicate, true);
  assert.equal((await owner.get(`${A}/c/media`)).data.total, before + 1);

  const served = await fetch(app.base + up.data.data.url);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(served.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  assert.match(served.headers.get('cache-control'), /immutable/);

  const small = (buf, type = 'image/jpeg') => owner.call('POST', `${A}/media/${up.data.id}/small`, buf, { raw: true, headers: { 'Content-Type': type } });
  assert.deepEqual(errs(await small(jpeg(1600, 1000))), ['file:smallVersionSize'], 'as wide as the original');
  assert.deepEqual(errs(await small(jpeg(300, 188))), ['file:smallVersionSize'], 'too narrow');
  assert.deepEqual(errs(await small(jpeg(1140, 1140))), ['file:smallVersionShape'], 'another shape');
  assert.deepEqual(errs(await small(png(1140, 713), 'image/png')), ['file:unsupportedFile'], 'a PNG as the phone copy');
  const ok = await small(jpeg(1140, 713));
  assert.equal(ok.status, 200);
  assert.match(ok.data.data.smallUrl, /^\/media\/[a-f0-9]{20}-s\.jpg$/);
  assert.equal(ok.data.data.smallWidth, 1140);
  const replaced = await small(webp(1140, 713), 'image/webp');
  assert.match(replaced.data.data.smallUrl, /-s\.webp$/);
  assert.ok(!fs.existsSync(path.join(app.dataDir, 'uploads', path.basename(ok.data.data.smallUrl))), 'the replaced phone copy was left behind');
  const bundled = (await owner.get(`${A}/c/media?q=mitarbi`)).data.items[0];
  assert.deepEqual(errs(await owner.call('POST', `${A}/media/${bundled.id}/small`, jpeg(1140, 708), { raw: true, headers: { 'Content-Type': 'image/jpeg' } })), ['file:notAnUpload']);

  // Its own facts cannot be rewritten through the form; its description can.
  const cur = await full(owner, 'media', up.data.id);
  const edited = await owner.put(`${A}/c/media/${up.data.id}`, { data: { ...cur.data, url: '/static/content.js', filename: 'x.js', mime: 'text/html', width: 1, alt: { en: 'Test picture', ka: 'სატესტო სურათი' }, kind: 'visual', focusX: 30, focusY: 60 } });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.data.url, up.data.data.url);
  assert.equal(edited.data.data.mime, 'image/png');
  assert.equal(edited.data.data.width, 1600);

  const p = await project('Natakhtari');
  const doc = await full(owner, 'projects', p.id);
  await owner.put(`${A}/c/projects/${p.id}`, { data: { ...doc.data, frames: [up.data.id] } });
  await owner.post(`${A}/c/projects/${p.id}/publish`);
  const shown = (await site()).projects.find((x) => x.id === p.id).frames[0];
  assert.deepEqual(shown, { src: up.data.data.url, w: 1600, h: 1000, small: replaced.data.data.smallUrl, smallW: 1140, focus: '30% 60%', alt: { en: 'Test picture', ka: 'სატესტო სურათი' }, kind: 'visual' });
  await owner.put(`${A}/c/projects/${p.id}`, { data: doc.data });
  await owner.post(`${A}/c/projects/${p.id}/publish`);
});

test('uploads: anything that is not a JPEG, PNG or WebP photo of a sane size is refused', async () => {
  const before = (await owner.get(`${A}/c/media`)).data.total;
  const cases = [
    ['an SVG with a script', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'x.svg', 'image/svg+xml', 'unsupportedFile'],
    ['HTML named .png', Buffer.from('<!doctype html><script>alert(1)</script>'), 'x.png', 'image/png', 'unsupportedFile'],
    ['a GIF', gif(), 'x.gif', 'image/gif', 'unsupportedFile'],
    ['a PDF', Buffer.from('%PDF-1.7\n1 0 obj\n'), 'x.pdf', 'application/pdf', 'unsupportedFile'],
    ['an empty file', Buffer.alloc(0), 'x.png', 'image/png', 'required'],
    ['a PNG that claims 20000 x 20000', pngHeader(20000, 20000), 'x.png', 'image/png', 'imageTooLarge'],
    ['a PNG that claims 9000 x 9000', pngHeader(9000, 9000), 'x.png', 'image/png', 'imageTooLarge'],
    ['a PNG with no size', pngHeader(0, 0), 'x.png', 'image/png', 'unreadableImage'],
    ['a JPEG without a size header', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0]), Buffer.alloc(40)]), 'x.jpg', 'image/jpeg', 'unreadableImage'],
  ];
  for (const [what, buf, name, type, code] of cases) {
    const res = await upload(owner, buf, name, type);
    assert.equal(res.status, 422, what);
    assert.deepEqual(errs(res), [`file:${code}`], what);
  }
  assert.equal((await owner.get(`${A}/c/media`)).data.total, before);
  assert.equal((await upload(viewer, png(40, 30))).status, 403);
  assert.equal((await upload(translator, png(40, 30))).status, 403);
  for (const [buf, mime] of [[jpeg(800, 600, 7), 'image/jpeg'], [webp(640, 480), 'image/webp']]) {
    const res = await upload(editor, buf, 'ok', 'application/octet-stream');
    assert.equal(res.status, 200);
    assert.equal(res.data.data.mime, mime, 'the type comes from the content, not from what the browser claims');
    await owner.post(`${A}/c/media/${res.data.id}/trash`);
    await owner.post(`${A}/c/media/${res.data.id}/destroy`);
  }
});

test('page content and wording: a saved change is on the page at the next load, in its language only', async () => {
  const g = (await owner.get(`${A}/g/company`)).data;
  const next = { ...g.data, history: { ...g.data.history, ka: `${g.data.history.ka} სატესტო-დამატება.` }, email: 'Office@GRDC.test' };
  const saved = await editor.put(`${A}/g/company`, { data: next, baseUpdatedAt: g.updatedAt });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.data.email, 'office@grdc.test');
  const ka = await page('/ka');
  assert.ok(ka.shown.includes('სატესტო-დამატება.'));
  assert.ok(ka.shown.includes('mailto:office@grdc.test'));
  assert.ok(!(await page('/en')).shown.includes('სატესტო-დამატება.'));
  assert.equal((await editor.put(`${A}/g/company`, { data: next, baseUpdatedAt: g.updatedAt })).status, 409, 'a stale copy of the page content was saved');
  assert.deepEqual(errs(await owner.put(`${A}/g/company`, { data: { ...next, email: 'not-an-address', heroTitle: { en: '', ka: 'ერთი *ორი' } } })), ['email:invalidEmail', 'heroTitle.en:required', 'heroTitle.ka:unpairedMark']);
  assert.equal((await owner.put(`${A}/g/company`, { data: g.data })).status, 200);

  const str = await editor.put(`${A}/strings`, { strings: { 'nav.team': { en: 'People', ka: 'ადამიანები' }, 'no.such.key': { en: 'x', ka: 'y' } } });
  assert.equal(str.status, 200);
  assert.deepEqual(Object.keys(str.data.overrides), ['nav.team']);
  assert.equal((await site()).t.en['nav.team'], 'People');
  assert.ok((await page('/ka')).shown.includes('ადამიანები'));
  assert.deepEqual(errs(await editor.put(`${A}/strings`, { strings: { 'nav.team': { en: '<b>Team</b>', ka: 'გუნდი' } } })), ['nav.team.en:noMarkup']);
  assert.deepEqual(errs(await editor.put(`${A}/strings`, { strings: { 'nav.team': { en: 'x'.repeat(501), ka: 'გუნდი' } } })), ['nav.team.en:tooLong']);
  assert.equal((await translator.put(`${A}/strings`, { strings: { 'nav.team': { en: 'People', ka: 'გუნდელები' } } })).status, 200, 'a translator changes the wording of their language');
  assert.equal((await translator.put(`${A}/strings`, { strings: { 'nav.team': { en: 'Staff', ka: 'გუნდელები' } } })).status, 403, 'a translator changed the source wording');
  assert.equal((await viewer.put(`${A}/strings`, { strings: {} })).status, 403);
  assert.equal((await owner.put(`${A}/strings`, { strings: {} })).status, 200);
  assert.equal((await site()).t.en['nav.team'], 'Team');
});

test('translations: a changed source text marks the translation as outdated; confirming or rewriting clears it', async () => {
  const p = await project('Tbilisi Central');
  const doc = await full(owner, 'projects', p.id);
  assert.equal(doc.trState.ka, 'ok');
  const changed = await owner.put(`${A}/c/projects/${p.id}`, { data: { ...doc.data, type: { ...doc.data.type, en: 'Station and shopping centre' } } });
  assert.equal(changed.data.trState.ka, 'outdated');
  assert.deepEqual(changed.data.translation.ka.fields.filter((f) => f.status !== 'ok').map((f) => `${f.path}:${f.status}`), ['type:outdated']);
  const matrix = (await owner.get(`${A}/translations?state=outdated`)).data;
  assert.ok(matrix.items.some((i) => i.id === p.id));
  // The translator sees the same record and may fix only the Georgian text.
  const mine = await full(translator, 'projects', p.id);
  assert.equal((await translator.put(`${A}/c/projects/${p.id}`, { data: { ...mine.data, order: 1 } })).status, 403);
  assert.equal((await translator.put(`${A}/c/projects/${p.id}`, { data: { ...mine.data, type: { ...mine.data.type, en: 'Changed by a translator' } } })).status, 403);
  const fixed = await translator.put(`${A}/c/projects/${p.id}`, { data: { ...mine.data, type: { ...mine.data.type, ka: 'სადგური და მოლი (მთარგმნელის ვერსია)' } } });
  assert.equal(fixed.status, 200);
  assert.equal(fixed.data.trState.ka, 'ok');
  assert.equal((await translator.post(`${A}/c/projects/${p.id}/publish`)).status, 403);
  assert.ok(!(await page('/ka')).shown.includes('მთარგმნელის ვერსია'), "a translator's text went public without publishing");
  await owner.put(`${A}/c/projects/${p.id}`, { data: doc.data });
  await owner.post(`${A}/c/projects/${p.id}/publish`);
});

test('redirects: an old address answers with the new one', async () => {
  assert.equal((await editor.post(`${A}/c/redirects`, { data: { from: '/old', to: '/en' } })).status, 403, 'redirects are for admins');
  const made = await owner.post(`${A}/c/redirects`, { data: { from: '/lang/ge/', to: '/ka', code: '301' } });
  assert.equal(made.status, 200);
  assert.equal(made.data.data.from, '/lang/ge');
  for (const from of ['/lang/ge', '/lang/ge/']) {
    const r = await page(from);
    assert.equal(r.status, 301, from);
    assert.equal(r.headers.get('location'), '/ka');
  }
  const temp = await owner.post(`${A}/c/redirects`, { data: { from: '/en/old-project', to: '/en#projects', code: '302' } });
  assert.equal((await page('/en/old-project')).status, 302);
  assert.deepEqual(errs(await owner.post(`${A}/c/redirects`, { data: { from: '/lang/ge', to: '/en' } })), ['from:notUnique']);
  assert.deepEqual(errs(await owner.post(`${A}/c/redirects`, { data: { from: '/api/admin/session', to: '/en' } })), ['from:reservedPath']);
  assert.deepEqual(errs(await owner.post(`${A}/c/redirects`, { data: { from: 'no-slash', to: 'javascript:alert(1)' } })), ['from:invalidFormat', 'to:invalidUrl']);
  assert.deepEqual(errs(await owner.post(`${A}/c/redirects`, { data: { from: '/ka', to: '/lang/ge' } })), ['to:redirectLoop']);
  for (const d of [made, temp]) { await owner.post(`${A}/c/redirects/${d.data.id}/trash`); await owner.post(`${A}/c/redirects/${d.data.id}/destroy`); }
  assert.equal((await page('/lang/ge')).status, 404);
});

test('settings: when editors may not publish, they cannot', async () => {
  const s = (await owner.get(`${A}/g/settings`)).data;
  assert.equal((await editor.put(`${A}/g/settings`, { data: { ...s.data, editorCanPublish: true } })).status, 403);
  await owner.put(`${A}/g/settings`, { data: { ...s.data, editorCanPublish: false } });
  const p = await project('Lisi');
  assert.equal((await editor.post(`${A}/c/projects/${p.id}/publish`)).status, 403);
  assert.equal((await editor.put(`${A}/c/projects/${p.id}`, { data: (await full(editor, 'projects', p.id)).data })).status, 200, 'an editor can still save');
  await owner.put(`${A}/g/settings`, { data: s.data });
  assert.equal((await editor.post(`${A}/c/projects/${p.id}/publish`)).status, 200);
});

test('a record scheduled for publishing goes out when its time comes', async () => {
  const made = await owner.post(`${A}/c/records`, { data: { year: '2097', title: { en: 'Scheduled entry', ka: 'დაგეგმილი ჩანაწერი' }, body: { en: 'Text', ka: 'ტექსტი' } } });
  assert.deepEqual(errs(await owner.post(`${A}/c/records/${made.data.id}/schedule`, { at: '2020-01-01T00:00:00Z' })), ['publishAt:invalidDate']);
  const at = new Date(Date.now() + 1200).toISOString();
  assert.equal((await owner.post(`${A}/c/records/${made.data.id}/schedule`, { at })).status, 200);
  app.tick();
  assert.ok(!(await page('/en')).shown.includes('Scheduled entry'), 'published before its time');
  await new Promise((r) => setTimeout(r, 1400));
  app.tick();
  assert.ok((await page('/en')).shown.includes('Scheduled entry'));
  await owner.post(`${A}/c/records/${made.data.id}/trash`);
  await owner.post(`${A}/c/records/${made.data.id}/destroy`);
});

test('lists: search in both scripts, filters, sorting, bulk actions', async () => {
  for (const [q, name] of [['lisi', 'Lisi Lake'], ['ლისი', 'Lisi Lake'], ['natax', 'Natakhtari'], ['ნატახტარი', 'Natakhtari'], ['lisis tba', 'Lisi Lake'], ['აირპორტ', 'Airport Lands']]) {
    const items = (await owner.get(`${A}/c/projects?q=${encodeURIComponent(q)}`)).data.items;
    assert.ok(items.some((i) => i.title === name), `"${q}" does not find ${name}`);
  }
  assert.equal((await owner.get(`${A}/c/projects?f.hero=1`)).data.total, 2);
  assert.equal((await owner.get(`${A}/c/projects?f.status=draft`)).data.total, 0);
  assert.equal((await owner.get(`${A}/c/media?f.kind=portrait`)).data.total, 3);
  assert.equal((await owner.get(`${A}/c/media?f.rightsCleared=0`)).data.total, (await owner.get(`${A}/c/media`)).data.total);
  assert.deepEqual((await owner.get(`${A}/c/projects?sort=-order`)).data.items.map((i) => i.cols.order), [50, 40, 30, 20, 10]);
  assert.equal((await owner.get(`${A}/c/nothing`)).status, 404);
  const found = (await owner.get(`${A}/search?q=kokh`)).data.items;
  assert.ok(found.some((i) => i.title === 'Kokhta / Mitarbi'));
  const ids = (await owner.get(`${A}/c/records`)).data.items.slice(0, 2).map((i) => i.id);
  // A bulk action answers per record: what a person may not do is refused for each of them.
  const refused = await viewer.post(`${A}/c/records/bulk`, { ids, action: 'unpublish' });
  assert.deepEqual([refused.data.ok, refused.data.failed.map((f) => f.code)], [[], ['forbidden', 'forbidden']]);
  assert.equal((await site()).records.length, 3);
  const off = await editor.post(`${A}/c/records/bulk`, { ids, action: 'unpublish' });
  assert.deepEqual(off.data.ok, ids);
  assert.equal((await site()).records.length, 1);
  await editor.post(`${A}/c/records/bulk`, { ids, action: 'publish' });
  assert.equal((await site()).records.length, 3);
  assert.deepEqual((await owner.post(`${A}/c/records/bulk`, { ids, action: 'explode' })).data.failed.map((f) => f.code), ['unknownAction', 'unknownAction']);
});

test('export: a full copy for owners and admins, without accounts or sessions', async () => {
  assert.equal((await editor.get(`${A}/export`)).status, 403);
  const res = await owner.get(`${A}/export`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-disposition'), /^attachment; filename="grdc-\d{4}-\d{2}-\d{2}\.json"$/);
  assert.ok(res.data.docs.length >= 24 && res.data.globals.length >= 3);
  assert.ok(!/pass_hash|pass_salt|token_hash|csrf/.test(res.text), 'the export carries account secrets');
});
