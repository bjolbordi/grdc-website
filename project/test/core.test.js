// The rules that do not need a server: field checks, record rules, permissions, wording, SEO blocks.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collections, globals } from '../src/schema/schema.js';
import { normalize, validateFields, diffLeaves, translationStatus, updateTr, isBlank } from '../src/core/fields.js';
import { rules, transforms, heroLines, attentionFor, addDays, zonedDate } from '../src/core/rules.js';
import * as access from '../src/core/access.js';
import * as seo from '../src/core/seo.js';
import { defaultStrings, fillTemplate, stringsFor } from '../src/core/strings.js';
import { slugify, isValidSlug, isReservedSlug, ftsQuery } from '../src/core/translit.js';

const i18n = { locales: ['en', 'ka'], defaultLocale: 'en' };
let seq = 0;
const makeId = () => `id${++seq}`;
const codes = (errors) => errors.map((e) => `${e.path}${e.locale ? `.${e.locale}` : ''}:${e.code}`).sort();

test('schema: every field has a label in both languages and a known type', () => {
  const types = new Set(['text', 'textarea', 'number', 'boolean', 'date', 'select', 'multiselect', 'url', 'email', 'slug', 'tags', 'relation', 'media', 'array', 'blocks', 'group']);
  const walk = (fields, where) => {
    for (const f of fields) {
      assert.ok(types.has(f.type), `${where}.${f.name}: type ${f.type}`);
      assert.ok(f.label?.ka && f.label?.en, `${where}.${f.name}: label`);
      for (const text of [f.label.ka, f.label.en, f.help?.ka, f.help?.en]) assert.ok(!String(text ?? '').includes('—'), `${where}.${f.name}: long dash in admin wording`);
      if (f.options) for (const o of f.options) assert.ok(o.value && o.label?.ka && o.label?.en, `${where}.${f.name}: option`);
      if (f.fields) walk(f.fields, `${where}.${f.name}`);
    }
  };
  for (const def of [...Object.values(collections), ...Object.values(globals)]) {
    walk(def.fields, def.slug);
    const tabs = new Set((def.tabs || []).map((t) => t.key));
    if (tabs.size) for (const f of def.fields) assert.ok(tabs.has(f.tab), `${def.slug}.${f.name}: tab ${f.tab}`);
  }
});

test('fields: unknown keys are dropped, localized values keep only the site languages', () => {
  const data = normalize(collections.projects.fields, { name: { en: ' Lisi ', ka: 'ლისი', de: 'x' }, evil: '<script>', order: '7', hero: 'yes', links: [{ label: { en: 'A' }, url: 'https://example.test', extra: 1 }] }, makeId, i18n.locales);
  assert.deepEqual(Object.keys(data.name).sort(), ['en', 'ka']);
  assert.equal('evil' in data, false);
  assert.equal(data.links.length, 1);
  assert.equal('extra' in data.links[0], false);
  assert.ok(data.links[0].id, 'a list item gets an id');
});

test('fields: a draft may be incomplete, publishing needs the required fields in the source language', () => {
  const def = collections.projects;
  const data = normalize(def.fields, { name: { ka: 'ლისი' } }, makeId, i18n.locales);
  assert.deepEqual(codes(validateFields(def, data, { mode: 'draft', ...i18n })), []);
  assert.deepEqual(codes(validateFields(def, data, { mode: 'publish', ...i18n })), ['image:required', 'name.en:required', 'text.en:required']);
});

test('fields: limits and formats are checked even on a draft', () => {
  const def = collections.projects;
  const data = normalize(def.fields, { name: { en: 'x'.repeat(81) }, order: 100001, icon: 'rocket', slug: 'Not A Slug', links: [{ label: { en: 'Source' }, url: 'javascript:alert(1)' }] }, makeId, i18n.locales);
  const got = codes(validateFields(def, data, { mode: 'draft', ...i18n }));
  assert.ok(got.includes('name.en:tooLong'), got.join());
  assert.ok(got.some((c) => c.startsWith('order:')), got.join());
  assert.ok(got.includes('icon:invalidOption'), got.join());
  assert.ok(got.includes('slug:invalidSlug'), got.join());
  assert.ok(got.some((c) => /^links\..+\.url:invalidUrl$/.test(c)), got.join());
});

test('fields: only http, https and mailto-free web addresses pass as links', () => {
  const def = collections.records;
  for (const [url, ok] of [['https://civil.ge/archives/1', true], ['http://example.test/a', true], ['javascript:alert(1)', false], ['data:text/html,x', false], ['//evil.test', false], ['ftp://x.test', false], ['https://', false]]) {
    const data = normalize(def.fields, { year: '2007', title: { en: 'T' }, body: { en: 'B' }, source: 'S', url }, makeId, i18n.locales);
    const bad = codes(validateFields(def, data, { mode: 'publish', ...i18n })).includes('url:invalidUrl');
    assert.equal(!bad, ok, url);
  }
});

test('rules: a confirmation needs its date and basis, and cannot be dated in the future', () => {
  const ctx = { mode: 'publish', today: '2026-12-22', ...i18n, get: () => null };
  assert.deepEqual(codes(rules.people({ verification: { verified: true } }, ctx)), ['verification.basis:required', 'verification.verifiedOn:required']);
  assert.deepEqual(codes(rules.people({ verification: { verified: true, verifiedOn: '2026-12-23', basis: 'client' } }, ctx)), ['verification.verifiedOn:dateInFuture']);
  assert.deepEqual(codes(rules.people({ verification: { verified: true, verifiedOn: '2026-12-22', basis: 'client' } }, ctx)), []);
});

test('rules: project images, chronology sources, redirects, focus point', () => {
  const media = { m1: { width: 900, alt: { en: '' }, decorative: false }, m2: { width: 1600, alt: { en: 'A view' } } };
  const ctx = { mode: 'publish', today: '2026-12-22', ...i18n, get: (_c, id) => media[id] };
  assert.deepEqual(codes(rules.projects({ image: 'm1', hero: true, frames: ['m1'] }, ctx)), ['frames:frameRepeatsMain', 'image:altMissing', 'image:heroImageSmall']);
  assert.deepEqual(codes(rules.projects({ image: 'm2', hero: true, frames: [] }, ctx)), []);
  assert.deepEqual(codes(rules.records({ url: 'https://x.test', source: '' }, ctx)), ['source:required']);
  assert.deepEqual(codes(rules.records({ url: '', source: 'Civil.ge' }, ctx)), ['url:required']);
  assert.deepEqual(codes(rules.redirects({ from: '/admin/x', to: 'javascript:1' }, ctx)), ['from:reservedPath', 'to:invalidUrl']);
  assert.deepEqual(codes(rules.redirects({ from: '/a', to: '//evil.test' }, ctx)), ['to:invalidUrl']);
  assert.deepEqual(codes(rules.redirects({ from: '/a', to: '/a' }, ctx)), ['to:redirectLoop']);
  assert.deepEqual(codes(rules.redirects({ from: '/a?x', to: '/en' }, ctx)), ['from:invalidFormat']);
  assert.deepEqual(codes(rules.media({ decorative: true, focusX: 40, focusY: null }, ctx)), ['focusY:focusNeedsBoth']);
});

test('rules: main heading lines and marks; values are tidied before storing', () => {
  assert.deepEqual(heroLines('Georgian\n\n Reconstruction \r\n*and* Development'), ['Georgian', 'Reconstruction', '*and* Development']);
  const ctx = { mode: 'publish', ...i18n };
  assert.deepEqual(codes(rules.company({ heroTitle: { en: 'a\nb\nc\nd\ne\nf\ng', ka: 'one *two' } }, ctx)), ['heroTitle.en:tooManyLines', 'heroTitle.ka:unpairedMark']);
  const co = transforms.company({ heroTitle: { en: ' a \n\n b ' }, email: 'Info@GRDC.test' });
  assert.equal(co.heroTitle.en, 'a\nb');
  assert.equal(co.email, 'info@grdc.test');
  assert.equal(transforms.redirects({ from: '/old/' }).from, '/old');
});

test('rules: search settings warn, organisation data needs a country once confirmed', () => {
  const ctx = { mode: 'publish', ...i18n, get: () => ({ mime: 'image/jpeg', width: 400, height: 200 }) };
  const got = rules.seo({ title: { en: 'x'.repeat(61), ka: 'სათაური' }, description: { en: 'y'.repeat(161), ka: '' }, shareImage: 'm', organizationConfirmed: true, country: '' }, ctx);
  assert.deepEqual(codes(got), ['country:required', 'description.en:seoDescLong', 'description.ka:seoDescMissing', 'shareImage:shareImageSmall', 'title.en:seoTitleLong']);
  assert.ok(got.filter((e) => e.code !== 'required').every((e) => e.level === 'warning'), 'only the missing country blocks saving');
});

test('rules: what needs attention', () => {
  const opts = { settings: { verificationStaleMonths: 12 }, today: '2026-12-22', defaultLocale: 'en' };
  assert.deepEqual(attentionFor('projects', { verification: { verified: false } }, opts).map((a) => a.code), ['unverified']);
  assert.deepEqual(attentionFor('projects', { verification: { verified: true, verifiedOn: '2025-01-01', reviewOn: '2026-12-01' } }, opts).map((a) => a.code), ['staleVerification', 'reviewDue']);
  assert.deepEqual(attentionFor('media', { alt: { en: '' }, rightsCleared: false }, opts).map((a) => a.code), ['altMissing', 'rightsOpen']);
  assert.deepEqual(attentionFor('media', { decorative: true, rightsCleared: true }, opts), []);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(zonedDate(new Date('2026-12-22T21:30:00Z'), 'Asia/Tbilisi'), '2026-12-23');
});

test('access: who may do what', () => {
  const u = (role, locales = []) => ({ id: role, role, active: true, locales });
  const p = collections.projects;
  const table = { owner: [1, 1, 1, 1, 1], admin: [1, 1, 1, 1, 1], editor: [1, 1, 1, 1, 0], translator: [0, 1, 0, 0, 0], viewer: [0, 0, 0, 0, 0] };
  for (const [role, [create, update, publish, trash, destroy]] of Object.entries(table)) {
    assert.equal(access.canCreate(u(role), p), !!create, `${role} create`);
    assert.equal(access.canUpdate(u(role), p), !!update, `${role} update`);
    assert.equal(access.canPublish(u(role), p, {}), !!publish, `${role} publish`);
    assert.equal(access.canTrash(u(role), p), !!trash, `${role} trash`);
    assert.equal(access.canDestroy(u(role)), !!destroy, `${role} destroy`);
  }
  assert.equal(access.canPublish(u('editor'), p, { editorCanPublish: false }), false);
  assert.equal(access.canPublish(u('translator'), p, { translatorCanPublish: true }), true);
  assert.equal(access.canUpdate(u('editor'), collections.redirects), false, 'redirects are for admins');
  assert.equal(access.canUpdate(u('editor'), globals.settings), false, 'settings are for admins');
  assert.equal(access.canRead({ role: 'owner', active: false }), false, 'a switched-off account can do nothing');
  assert.equal(access.canRead({ role: 'superuser', active: true }), false, 'an unknown role can do nothing');
  assert.equal(access.canManageUser(u('admin'), 'owner'), false);
  assert.equal(access.canManageUser(u('admin'), 'admin'), false);
  assert.equal(access.canManageUser(u('admin'), 'editor'), true);
  assert.equal(access.canManageUser(u('editor'), 'viewer'), false);
});

test('access: a translator changes translations of their languages only; restricted fields stay restricted', () => {
  const def = collections.projects;
  const prev = normalize(def.fields, { name: { en: 'Lisi', ka: 'ლისი' }, order: 1, verification: { verified: false } }, makeId, i18n.locales);
  const change = (patch) => diffLeaves(def.fields, prev, normalize(def.fields, { ...structuredClone(prev), ...patch }, makeId, i18n.locales));
  const tr = { role: 'translator', active: true, locales: ['ka'] };
  assert.deepEqual(access.deniedChanges(tr, def, change({ name: { en: 'Lisi', ka: 'ლისის ტბა' } }), i18n), []);
  assert.equal(access.deniedChanges(tr, def, change({ name: { en: 'Lisi Lake', ka: 'ლისი' } }), i18n)[0].code, 'translatorOnlyTranslations');
  assert.equal(access.deniedChanges(tr, def, change({ order: 2 }), i18n)[0].code, 'translatorOnlyTranslations');
  assert.equal(access.deniedChanges({ ...tr, locales: [] }, def, change({ name: { en: 'Lisi', ka: 'x' } }), i18n).length, 1, 'no language assigned, no change');
  const seoDef = globals.seo;
  const before = normalize(seoDef.fields, { indexing: false }, makeId, i18n.locales);
  const after = normalize(seoDef.fields, { indexing: true }, makeId, i18n.locales);
  assert.equal(access.deniedChanges({ role: 'editor', active: true }, seoDef, diffLeaves(seoDef.fields, before, after), i18n)[0].code, 'fieldForbidden');
  assert.deepEqual(access.deniedChanges({ role: 'admin', active: true }, seoDef, diffLeaves(seoDef.fields, before, after), i18n), []);
});

test('translations: a changed source text marks the translation as outdated until it is rewritten or confirmed', () => {
  const def = collections.people;
  const a = normalize(def.fields, { name: { en: 'Bob', ka: 'ბობ' }, title: { en: 'Founder', ka: '' } }, makeId, i18n.locales);
  let tr = updateTr(def.fields, null, a, {}, i18n);
  const state = (data) => Object.fromEntries(translationStatus(def.fields, data, tr, i18n).ka.fields.map((f) => [f.path, f.status]));
  assert.deepEqual(state(a), { name: 'ok', title: 'missing' });
  const b = structuredClone(a); b.name.en = 'Bob Meijer';
  tr = updateTr(def.fields, a, b, tr, i18n);
  assert.equal(state(b).name, 'outdated');
  const c = structuredClone(b); c.name.ka = 'ბობ მეიერი';
  tr = updateTr(def.fields, b, c, tr, i18n);
  assert.equal(state(c).name, 'ok');
  assert.equal(isBlank('  '), true);
});

test('wording: defaults exist in both languages, placeholders are filled, staff wording wins', () => {
  for (const [key, v] of Object.entries(defaultStrings)) {
    assert.ok(v.en && v.ka, `${key} is missing a language`);
    assert.ok(!/[<>]/.test(v.en + v.ka), `${key} carries markup`);
    assert.ok(!(v.en + v.ka).includes('—'), `${key} carries a long dash`);
  }
  assert.ok(defaultStrings['form.ready'].en.includes('{email}') && defaultStrings['form.ready'].ka.includes('{email}'));
  assert.equal(fillTemplate('Write to {email}, {other}', { email: 'a@b.test' }), 'Write to a@b.test, {other}');
  const s = stringsFor('ka', { 'nav.team': { en: 'People', ka: '' } });
  assert.equal(s['nav.team'], defaultStrings['nav.team'].ka, 'an empty override falls back to the default');
  assert.equal(stringsFor('en', { 'nav.team': { en: 'People', ka: '' } })['nav.team'], 'People');
});

test('slugs: Georgian names become Latin slugs; reserved and malformed ones are refused', () => {
  assert.equal(slugify('ლისის ტბა'), 'lisis-tba');
  assert.equal(slugify('Kokhta / Mitarbi'), 'kokhta-mitarbi');
  assert.equal(isValidSlug('lisi-lake'), true);
  for (const bad of ['Lisi', 'a b', '-a', 'a-', 'a--b', '../x', '']) assert.equal(isValidSlug(bad), false, bad);
  assert.deepEqual([isReservedSlug('admin'), isReservedSlug('admin', 'top'), isReservedSlug('ka', 'top'), isReservedSlug('lisi-lake', 'top')], [false, true, true, false]);
  // Whatever is typed, the search expression is made only of quoted words: typed operators become plain words.
  const safe = /^(\("[\p{L}\p{N}]+"\*( OR "[\p{L}\p{N}]+"\*)*\)( AND (?=\())?)*$/u;
  for (const typed of ['a" OR (b* NEAR c)', 'NOT x', 'title : x', '"""', '^x -y', 'ნატახტარი', "x'); DROP TABLE docs;--"]) assert.match(ftsQuery(typed), safe, typed);
  assert.ok(ftsQuery('a" OR (b* NEAR c)').includes('"near"*'), 'a typed operator is searched for as a word');
});

test('seo: metadata of an indexable and of a hidden site', () => {
  const base = { siteUrl: 'https://grdc.example.test', locale: 'ka', locales: ['en', 'ka'], defaultLocale: 'en', routeFn: (l) => `/${l}`, siteName: 'GRDC', title: 'GRDC | სათაური', description: 'აღწერა '.repeat(40) };
  const open = seo.buildMeta({ ...base, indexable: true });
  assert.equal(open.canonical, 'https://grdc.example.test/ka');
  assert.equal(open.robots, 'index, follow');
  assert.deepEqual(open.alternates, { en: 'https://grdc.example.test/en', ka: 'https://grdc.example.test/ka', 'x-default': 'https://grdc.example.test/en' });
  assert.ok([...open.description].length <= 160 && open.description.endsWith('…'));
  assert.equal(open.og.locale, 'ka_GE');
  assert.deepEqual(open.og.alternateLocales, ['en_GB']);
  assert.equal(open.og.title, 'GRDC | სათაური');
  const hidden = seo.buildMeta({ ...base, indexable: false, shareTitle: 'Shared', shareDescription: 'Short' });
  assert.equal(hidden.robots, 'noindex, nofollow');
  assert.deepEqual(hidden.alternates, {});
  assert.equal(hidden.og.title, 'Shared');
  assert.equal(hidden.og.description, 'Short');
  assert.equal(seo.buildMeta({ ...base, title: ' ', indexable: false }).title, 'GRDC');
});

test('seo: structured data carries only what is filled in', () => {
  const site = seo.websiteJsonLd({ siteUrl: 'https://grdc.example.test', url: 'https://grdc.example.test/en', name: 'GRDC', locale: 'en' });
  assert.deepEqual(Object.keys(site).sort(), ['@context', '@id', '@type', 'inLanguage', 'name', 'url']);
  const org = seo.organizationJsonLd({ siteUrl: 'https://grdc.example.test', url: 'https://grdc.example.test/en', name: 'GRDC', legalName: '', email: 'info@grdc.test', foundingYear: '', address: { street: '', locality: '', postalCode: '', country: 'GE' }, sameAs: ['', null] });
  assert.deepEqual(Object.keys(org).sort(), ['@context', '@id', '@type', 'address', 'email', 'name', 'url'], 'empty fields are left out');
  assert.deepEqual(org.address, { '@type': 'PostalAddress', addressCountry: 'GE' }, 'the address holds only the part that is filled in');
  assert.equal('address' in seo.organizationJsonLd({ siteUrl: 'https://grdc.example.test', url: 'u', name: 'GRDC', address: { street: '', locality: '', postalCode: '', country: '' } }), false, 'an empty address is left out');
  const full = seo.organizationJsonLd({ siteUrl: 'https://grdc.example.test', url: 'u', name: 'GRDC', foundingYear: '2004', address: { street: '1 Test St', locality: 'Tbilisi', country: 'GE' }, sameAs: ['https://example.test/grdc'] });
  assert.equal(full.foundingDate, '2004');
  assert.equal(full.address.addressLocality, 'Tbilisi');
  assert.deepEqual(full.sameAs, ['https://example.test/grdc']);
});

test('seo: sitemap and robots', () => {
  const xml = seo.sitemapXml([{ loc: 'https://grdc.example.test/en?a=1&b=2', lastmod: '2026-12-22T10:00:00.000Z', alternates: { en: 'https://grdc.example.test/en', ka: 'https://grdc.example.test/ka' } }]);
  assert.ok(xml.includes('<loc>https://grdc.example.test/en?a=1&amp;b=2</loc>'));
  assert.ok(xml.includes('<lastmod>2026-12-22</lastmod>'));
  assert.ok(xml.includes('<xhtml:link rel="alternate" hreflang="ka" href="https://grdc.example.test/ka"/>'));
  assert.ok(seo.sitemapXml([]).includes('<urlset') && !seo.sitemapXml([]).includes('<url>'));
  assert.equal(seo.robotsTxt('https://grdc.example.test', { blockAll: true }), 'User-agent: *\nDisallow: /\n');
  const open = seo.robotsTxt('https://grdc.example.test');
  assert.ok(open.includes('Disallow: /admin') && open.includes('Disallow: /api/') && open.includes('Sitemap: https://grdc.example.test/sitemap.xml'));
  assert.equal(seo.clip('alpha beta gamma delta', 18), 'alpha beta gamma…', 'a long text is cut at a word');
  assert.equal(seo.clip('  short   text ', 18), 'short text');
  assert.deepEqual(seo.seoHealth({ title: { en: 'T' }, description: { en: 'short' }, locales: ['en', 'ka'] }).map((n) => n.code), ['descShort']);
});
