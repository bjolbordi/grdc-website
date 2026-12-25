// The public page as a browser, a search engine and a link preview receive it: addresses,
// languages, metadata, indexing rules, sitemap, caching, and the React files it loads.
// "https://grdc.example.test" stands in for a real address; .test names can never exist.

import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { startApp, client } from './helpers.mjs';

const A = '/api/admin';
const REAL = 'https://grdc.example.test';
const get = async (app, p, headers = {}) => {
  const r = await fetch(app.base + p, { redirect: 'manual', headers });
  const html = await r.text();
  return { status: r.status, headers: r.headers, html, shown: html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '') };
};
const meta = (html, name) => (new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(html) || [])[1];
const all = (html, re) => [...html.matchAll(re)].map((m) => m.slice(1));
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const jsonLd = (html) => all(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g).map(([j]) => JSON.parse(j));
async function owner(app) {
  const c = client(app.base);
  assert.equal((await c.login('owner@grdc.test')).status, 200);
  return c;
}
const USERS = [{ email: 'owner@grdc.test', role: 'owner' }];

describe('on a local address (as now): everything works, nothing is offered to search engines', () => {
  let app;
  before(async () => { app = await startApp({ users: USERS }); });
  after(async () => { await app.stop(); });

  test('addresses: one page per language, the bare address and the old "?lang=" form lead to it', async () => {
    for (const [from, code, to] of [['/', 302, '/en'], ['/?lang=ka', 302, '/ka'], ['/?lang=en', 302, '/en'], ['/?lang=de', 302, '/en'], ['/en/', 301, '/en'], ['/ka/', 301, '/ka'], ['/ka/?utm=1', 301, '/ka?utm=1']]) {
      const r = await get(app, from);
      assert.deepEqual([r.status, r.headers.get('location')], [code, to], from);
    }
    for (const p of ['/en', '/ka']) assert.equal((await get(app, p)).status, 200, p);
    for (const p of ['/de', '/EN', '/en/projects', '/ka/x/y', '/index.html', '/nope']) {
      const r = await get(app, p);
      assert.equal(r.status, 404, p);
    }
  });

  test('the not-found page is a real page in the language of the address, kept out of search engines', async () => {
    const en = await get(app, '/nope');
    assert.match(en.headers.get('content-type'), /^text\/html/);
    assert.equal(en.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(en.headers.get('cache-control'), 'no-store');
    assert.ok(en.html.includes('<html lang="en">') && en.html.includes('<title>Page not found | GRDC</title>') && en.html.includes('href="/en"'));
    assert.equal(meta(en.html, 'robots'), 'noindex, nofollow');
    const ka = await get(app, '/ka/nope');
    assert.ok(ka.html.includes('<html lang="ka">') && ka.html.includes('გვერდი ვერ მოიძებნა') && ka.html.includes('href="/ka"'));
    const file = await get(app, '/nope.jpg');
    assert.deepEqual([file.status, file.headers.get('content-type')], [404, 'application/json; charset=utf-8'], 'a missing file is answered with a page');
  });

  test('each language has its own title, description, language tag and text', async () => {
    const en = await get(app, '/en');
    const ka = await get(app, '/ka');
    assert.ok(en.html.startsWith('<!doctype html>\n<html lang="en">'));
    assert.ok(ka.html.startsWith('<!doctype html>\n<html lang="ka">'));
    assert.equal(en.headers.get('content-language'), 'en');
    assert.equal(ka.headers.get('content-language'), 'ka');
    assert.equal(/<title>([^<]*)<\/title>/.exec(en.html)[1], 'GRDC | Georgian Reconstruction and Development Company');
    assert.equal(/<title>([^<]*)<\/title>/.exec(ka.html)[1], 'GRDC | საქართველოს რეკონსტრუქციისა და განვითარების კომპანია');
    const [de, dk] = [meta(en.html, 'description'), meta(ka.html, 'description')];
    assert.ok(de.startsWith('Explore GRDC’s real estate investment') && [...de].length <= 160);
    assert.ok(/[ა-ჰ]/.test(dk) && !/[A-Za-z]{6,}/.test(dk.replace(/GRDC/g, '')) && [...dk].length <= 160, `Georgian description: ${dk}`);
    assert.ok(/[ა-ჰ]{4}/.test(ka.shown) && ka.shown.includes('ლისის ტბა') && !ka.shown.includes('Lisi Lake'));
    assert.ok(en.shown.includes('Lisi Lake') && !/[ა-ჰ]{4}/.test(en.shown.replace(/<a[^>]*hreflang="ka"[\s\S]*?<\/a>|<button[^>]*lang="ka"[\s\S]*?<\/button>/g, '').replace(/ქართული|ქარ/g, '')), 'Georgian text on the English page');
    for (const page of [en, ka]) {
      assert.equal(all(page.shown, /<h1[\s>]/g).length, 1, 'one main heading');
      assert.equal(all(page.html, /<title>/g).length, 1);
      assert.equal(all(page.html, /<meta name="description"/g).length, 1);
      assert.equal(all(page.html, /<link rel="canonical"/g).length, 1);
      assert.ok(page.html.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
      assert.ok(page.html.includes('<meta charset="utf-8">'));
    }
  });

  test('search engines are told to stay out, three ways, and no sitemap is offered', async () => {
    for (const p of ['/en', '/ka']) {
      const r = await get(app, p);
      assert.equal(meta(r.html, 'robots'), 'noindex, nofollow', p);
      assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow', p);
      assert.equal(all(r.html, /<link rel="alternate" hreflang/g).length, 0, `${p}: language alternates on a hidden page`);
      assert.equal(meta(r.html, 'google-site-verification'), undefined);
      assert.equal(/<link rel="canonical" href="([^"]*)"/.exec(r.html)[1], `${app.base}${p}`);
    }
    const robots = await get(app, '/robots.txt');
    assert.deepEqual([robots.status, robots.html, robots.headers.get('content-type')], [200, 'User-agent: *\nDisallow: /\n', 'text/plain; charset=utf-8']);
    const map = await get(app, '/sitemap.xml');
    assert.equal(map.headers.get('content-type'), 'application/xml; charset=utf-8');
    assert.ok(map.html.includes('<urlset') && !map.html.includes('<url>'));
  });

  test('link previews: title, description, address, site name, language and a described image of known size', async () => {
    const en = (await get(app, '/en')).html;
    const ka = (await get(app, '/ka')).html;
    assert.deepEqual(['og:type', 'og:site_name', 'og:locale', 'og:locale:alternate', 'twitter:card'].map((k) => meta(en, k)), ['website', 'GRDC', 'en_GB', 'ka_GE', 'summary_large_image']);
    assert.deepEqual(['og:locale', 'og:locale:alternate'].map((k) => meta(ka, k)), ['ka_GE', 'en_GB']);
    assert.equal(meta(en, 'og:title'), 'GRDC | Georgian Reconstruction and Development Company');
    assert.equal(meta(en, 'og:url'), `${app.base}/en`);
    assert.equal(meta(en, 'twitter:title'), meta(en, 'og:title'));
    assert.equal(meta(en, 'og:description'), meta(en, 'description'));
    assert.equal(meta(en, 'og:image'), `${app.base}/static/photos/mitarbi.jpg`);
    assert.deepEqual([meta(en, 'og:image:type'), meta(en, 'og:image:width'), meta(en, 'og:image:height')], ['image/jpeg', '1742', '1082']);
    assert.equal(meta(en, 'og:image:alt'), 'A row of mountain residences along a winding forest road');
    assert.ok(/[ა-ჰ]/.test(meta(ka, 'og:image:alt')));
    const img = await fetch(meta(en, 'og:image'));
    assert.deepEqual([img.status, img.headers.get('content-type')], [200, 'image/jpeg'], 'the preview image does not load');
  });

  test('structured data names the site only; the organisation is not described until staff confirm its data', async () => {
    const ld = jsonLd((await get(app, '/en')).html);
    assert.deepEqual(ld, [{ '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${app.base}/#website`, url: `${app.base}/en`, name: 'GRDC', inLanguage: 'en' }]);
    assert.deepEqual(jsonLd((await get(app, '/ka')).html)[0].inLanguage, 'ka');
  });

  test('the page is complete without JavaScript: text, links, images with descriptions, the letter form', async () => {
    const { shown } = await get(app, '/en');
    for (const text of ['Kokhta / Mitarbi', 'Tbilisi Central', 'Lisi Lake', 'Natakhtari', 'Airport Lands', 'Ruud Van Heel', 'Levan Karalashvili', 'Bob Meijer']) assert.ok(shown.includes(text), text);
    assert.equal(all(shown, /<section[\s>]/g).length >= 4, true);
    for (const id of ['company', 'projects', 'team', 'contact']) assert.ok(new RegExp(`id="${id}"`).test(shown), `section ${id}`);
    assert.ok(/<a href="#main" class="skip">/.test(shown) && /id="main"/.test(shown), 'skip link');
    assert.ok(/<a[^>]*href="mailto:[^"]+@[^"]+"/.test(shown), 'the email link');
    // The language switch is a pair of buttons, as in the approved design; the other language is offered to
    // search engines through the alternates in the head and the sitemap (checked below on an open site).
    assert.deepEqual(all(shown, /<button[^>]*lang="(en|ka)"[^>]*aria-pressed="(true|false)"/g), [['en', 'true'], ['ka', 'false']], 'the language buttons');
    const imgs = all(shown, /<img\b([^>]*)>/g).map(([a]) => a);
    assert.ok(imgs.length >= 8);
    for (const a of imgs) {
      assert.ok(/\salt="/.test(a), `image without alt: ${a.slice(0, 80)}`);
      // No width and height attributes, as in the approved page: the stylesheet gives every picture its box
      // (aspect-ratio or a filled frame). That the page does not jump while loading is measured in the browser test.
    }
    assert.ok(all(shown, /<img\b[^>]*fetchPriority="high"/gi).length === 1 || all(shown, /fetchpriority="high"/gi).length >= 1, 'the first image is not marked as the important one');
    assert.ok(all(shown, /loading="lazy"/g).length >= 5, 'images below the first screen are not lazy');
    for (const field of ['sender', 'reply', 'message']) assert.ok(new RegExp(`<label[^>]*for="${field}"`).test(shown) && new RegExp(`id="${field}"`).test(shown), `form field ${field} and its label`);
    const outside = all(shown, /<a[^>]*href="(https?:\/\/[^"]+)"/g).map(([u]) => unescape(u));
    assert.ok(outside.length >= 2 && outside.every((u) => !u.startsWith(app.base)));
  });

  test('the data inside the page is the public data, and nothing more', async () => {
    const html = (await get(app, '/en')).html;
    const inPage = JSON.parse(/<script type="application\/json" id="grdc-data">([\s\S]*?)<\/script>/.exec(html)[1]);
    const api = await (await fetch(`${app.base}/api/public/site`)).json();
    assert.deepEqual(inPage, api);
    assert.deepEqual(Object.keys(api).sort(), ['defaultLocale', 'email', 'head', 'locales', 'page', 'paths', 'people', 'projects', 'records', 't']);
    assert.deepEqual(api.paths, { en: '/en', ka: '/ka' });
  });

  test('React: the page is rendered on the server and its script files come from this site only', async () => {
    const html = (await get(app, '/en')).html;
    assert.ok(/<div id="root"><link rel="preload" as="image"|<div id="root"><a href="#main"/.test(html), 'the page body is not rendered on the server');
    assert.equal(app.app.assets.build, 'production');
    assert.match(app.app.assets.react, /^19\./);
    const srcs = [...all(html, /<script[^>]*\ssrc="([^"]+)"/g), ...all(html, /<link rel="(?:modulepreload|stylesheet)" href="([^"]+)"/g)].map(([u]) => u);
    assert.ok(srcs.length >= 10 && srcs.every((u) => u.startsWith('/') && !u.startsWith('//')), `a file from elsewhere: ${srcs.join(' ')}`);
    assert.equal(all(html, /<script(?![^>]*type="application\/(?:ld\+)?json")(?![^>]*\ssrc=)[^>]*>/g).length, 0, 'an inline script');
    assert.equal(all(html, /<style[\s>]/g).length, 0, 'an inline style sheet');
    for (const u of srcs) {
      const r = await fetch(app.base + u);
      assert.equal(r.status, 200, u);
      assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable', `${u} is not kept by the browser`);
      if (u.endsWith('.css') || u.includes('.css?')) continue;
      const code = await r.text();
      assert.match(r.headers.get('content-type'), /^text\/javascript/);
      const bare = all(code, /^\s*import\s[^'"]*?from\s*['"]([^'"]+)['"]/gm).map(([s]) => s).filter((s) => !s.startsWith('/') && !s.startsWith('./'));
      assert.deepEqual(bare, [], `${u} imports something a browser cannot find`);
      assert.ok(!/\beval\(|new Function\(/.test(code) || u.includes('react-bundle'), `${u} builds code from text`);
    }
    const bundle = await fetch(`${app.base}/vendor/react-bundle.js?v=${app.app.assets.vendor}`, { headers: { 'Accept-Encoding': 'br' } });
    assert.equal(bundle.headers.get('content-encoding'), 'br');
    const size = Number(bundle.headers.get('content-length'));
    assert.ok(size > 50000 && size < 140000, `React as sent: ${size} bytes`);
    assert.ok(!(await (await fetch(`${app.base}/vendor/react-bundle.js`)).text()).includes('react.development'), 'the development build of React is served');
    assert.equal((await fetch(`${app.base}/app/client.js`)).headers.get('cache-control'), 'no-cache', 'a file asked for without its version is kept for good');
    assert.equal((await fetch(`${app.base}/app/nothing.js`)).status, 404);
  });

  test('caching: a browser asks each time and gets "not changed" until content changes', async () => {
    const first = await get(app, '/en');
    const tag = first.headers.get('etag');
    assert.ok(tag && first.headers.get('cache-control') === 'no-cache');
    const again = await get(app, '/en', { 'If-None-Match': tag });
    assert.deepEqual([again.status, again.html], [304, '']);
    assert.notEqual((await get(app, '/ka')).headers.get('etag'), null);
    const c = await owner(app);
    const co = (await c.get(`${A}/g/company`)).data;
    await c.put(`${A}/g/company`, { data: { ...co.data, footerNote: { ...co.data.footerNote, en: 'Changed footer line.' } } });
    const changed = await get(app, '/en', { 'If-None-Match': tag });
    assert.equal(changed.status, 200);
    assert.ok(changed.shown.includes('Changed footer line.'));
    assert.notEqual(changed.headers.get('etag'), tag);
    await c.put(`${A}/g/company`, { data: co.data });
    for (const [p, type] of [['/robots.txt', 'text/plain'], ['/sitemap.xml', 'application/xml'], ['/api/public/site', 'application/json']]) {
      const r = await get(app, p);
      assert.ok(r.headers.get('etag') && r.headers.get('content-type').startsWith(type), p);
      assert.equal((await get(app, p, { 'If-None-Match': r.headers.get('etag') })).status, 304, p);
    }
  });

  test('the page is sent compressed', async () => {
    for (const enc of ['br', 'gzip']) {
      const u = new URL(app.base);
      const http = await import('node:http');
      const res = await new Promise((resolve, reject) => {
        http.get({ host: u.hostname, port: u.port, path: '/ka', headers: { 'Accept-Encoding': enc } }, (r) => { const chunks = []; r.on('data', (c) => chunks.push(c)); r.on('end', () => resolve({ headers: r.headers, body: Buffer.concat(chunks) })); }).on('error', reject);
      });
      assert.equal(res.headers['content-encoding'], enc);
      assert.match(res.headers.vary, /Accept-Encoding/);
      const text = (enc === 'br' ? zlib.brotliDecompressSync(res.body) : zlib.gunzipSync(res.body)).toString('utf8');
      const bytes = Buffer.byteLength(text);
      assert.ok(text.includes('<html lang="ka">') && res.body.length < bytes / 3, `${enc}: ${res.body.length} of ${bytes} bytes`);
    }
  });
});

describe('on a real HTTPS address', () => {
  let app, c;
  before(async () => { app = await startApp({ users: USERS, siteUrl: REAL }); c = await owner(app); });
  after(async () => { await app.stop(); });
  const setSeo = async (patch) => {
    const cur = (await c.get(`${A}/g/seo`)).data;
    const res = await c.put(`${A}/g/seo`, { data: { ...cur.data, ...patch } });
    assert.equal(res.status, 200, JSON.stringify(res.data));
  };

  test('the site stays hidden until the indexing switch is turned on', async () => {
    assert.deepEqual((await c.get(`${A}/sitemap`)).data.status, { siteUrl: REAL, indexable: false, reasons: ['switchOff'], organizationConfirmed: false });
    const en = await get(app, '/en');
    assert.equal(meta(en.html, 'robots'), 'noindex, nofollow');
    assert.equal(en.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal((await get(app, '/robots.txt')).html, 'User-agent: *\nDisallow: /\n');
    assert.equal(/<link rel="canonical" href="([^"]*)"/.exec(en.html)[1], `${REAL}/en`);
    assert.equal(meta(en.html, 'og:image'), `${REAL}/static/photos/mitarbi.jpg`);
  });

  test('with the switch on: index, canonical per language, language alternates, sitemap and robots', async () => {
    await setSeo({ indexing: true, googleVerification: 'abcDEF123456_-test' });
    assert.equal((await c.get(`${A}/sitemap`)).data.status.indexable, true);
    for (const [p, other] of [['/en', '/ka'], ['/ka', '/en']]) {
      const r = await get(app, p);
      assert.equal(meta(r.html, 'robots'), 'index, follow', p);
      assert.equal(r.headers.get('x-robots-tag'), null, p);
      assert.equal(/<link rel="canonical" href="([^"]*)"/.exec(r.html)[1], `${REAL}${p}`);
      assert.deepEqual(all(r.html, /<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g), [['en', `${REAL}/en`], ['ka', `${REAL}/ka`], ['x-default', `${REAL}/en`]], p);
      assert.equal(meta(r.html, 'og:url'), `${REAL}${p}`);
      assert.equal(meta(r.html, 'google-site-verification'), 'abcDEF123456_-test');
      assert.ok(r.html.includes(`"paths":{"en":"/en","ka":"/ka"}`) && other);
    }
    assert.equal((await get(app, '/robots.txt')).html, `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${REAL}/sitemap.xml\n`);
    const map = (await get(app, '/sitemap.xml')).html;
    assert.deepEqual(all(map, /<loc>([^<]+)<\/loc>/g).flat(), [`${REAL}/en`, `${REAL}/ka`]);
    assert.equal(all(map, /<xhtml:link rel="alternate" hreflang="([^"]+)"/g).flat().join(','), 'en,ka,x-default,en,ka,x-default');
    assert.equal(all(map, /<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/g).length, 2);
    // Pages that must never be indexed stay out whatever the switch says.
    const lost = await get(app, '/nope');
    assert.equal(lost.headers.get('x-robots-tag'), 'noindex, nofollow');
    const admin = await get(app, '/admin/');
    assert.ok(!/index, follow/.test(admin.html));
  });

  test('a staff preview is never indexable, even on the open site', async () => {
    const cookie = [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const r = await get(app, '/en?preview=1', { Cookie: cookie });
    assert.equal(meta(r.html, 'robots'), 'noindex, nofollow');
    assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(all(r.html, /<link rel="alternate" hreflang/g).length, 0);
    assert.ok(r.html.includes('"paths":{"en":"/en?preview=1","ka":"/ka?preview=1"}'), 'switching language leaves the preview');
  });

  test('organisation data appears as structured data only once it is marked as confirmed, and only what is filled in', async () => {
    assert.equal(jsonLd((await get(app, '/en')).html).length, 1);
    const cur = (await c.get(`${A}/g/seo`)).data;
    const refused = await c.put(`${A}/g/seo`, { data: { ...cur.data, organizationConfirmed: true } });
    assert.deepEqual(refused.data.errors.map((e) => `${e.path}:${e.code}`), ['country:required']);
    await setSeo({ organizationConfirmed: true, country: 'GE', locality: { en: 'Tbilisi', ka: 'თბილისი' }, sameAs: [{ url: 'https://social.example.test/grdc' }] });
    const [site, org] = jsonLd((await get(app, '/ka')).html);
    assert.deepEqual(site.publisher, { '@id': `${REAL}/#organization` });
    const co = (await c.get(`${A}/g/company`)).data.data;
    assert.deepEqual(org, { '@context': 'https://schema.org', '@type': 'Organization', '@id': `${REAL}/#organization`, name: co.name.ka, url: `${REAL}/ka`, email: co.email,
      address: { '@type': 'PostalAddress', addressLocality: 'თბილისი', addressCountry: 'GE' }, sameAs: ['https://social.example.test/grdc'] });
    assert.ok(!('foundingDate' in org) && !('legalName' in org) && !('telephone' in org), 'structured data states something nobody entered');
    assert.deepEqual((await c.put(`${A}/g/seo`, { data: { ...cur.data, foundingYear: '1850' } })).data.errors.map((e) => e.code), ['invalidFormat']);
    await setSeo({ organizationConfirmed: false });
    assert.equal(jsonLd((await get(app, '/en')).html).length, 1);
  });

  test('a sharing image and sharing texts chosen by staff replace the defaults', async () => {
    const media = (await c.get(`${A}/c/media?q=tbilisicentrali`)).data.items[0];
    await setSeo({ shareImage: media.id, shareTitle: { en: 'GRDC, shared', ka: '' }, shareDescription: { en: 'A short text for link previews.', ka: '' } });
    const en = (await get(app, '/en')).html;
    assert.equal(meta(en, 'og:image'), `${REAL}${media.cols.url}`);
    assert.equal(meta(en, 'og:title'), 'GRDC, shared');
    assert.equal(meta(en, 'og:description'), 'A short text for link previews.');
    assert.equal(/<title>([^<]*)<\/title>/.exec(en)[1], 'GRDC | Georgian Reconstruction and Development Company', 'the sharing title replaced the page title');
    const ka = (await get(app, '/ka')).html;
    assert.equal(meta(ka, 'og:title'), /<title>([^<]*)<\/title>/.exec(ka)[1], 'a language without its own sharing title uses its page title');
    await setSeo({ shareImage: null, shareTitle: { en: '', ka: '' }, shareDescription: { en: '', ka: '' } });
  });

  test('an unpublished project is in neither the page, the public data nor the preview image', async () => {
    const first = (await c.get(`${A}/c/projects`)).data.items[0];
    await c.post(`${A}/c/projects/${first.id}/unpublish`);
    const en = await get(app, '/en');
    assert.ok(!en.html.includes('Kokhta / Mitarbi'));
    assert.equal(meta(en.html, 'og:image'), `${REAL}/static/photos/tbilisicentrali.jpg`, 'the preview image still shows an unpublished project');
    await c.post(`${A}/c/projects/${first.id}/publish`);
    assert.equal(meta((await get(app, '/en')).html, 'og:image'), `${REAL}/static/photos/mitarbi.jpg`);
  });
});

describe('other reasons to stay hidden', () => {
  test('an address without HTTPS is not opened to search engines', async () => {
    const app = await startApp({ users: USERS, siteUrl: 'http://grdc.example.test' });
    try {
      const c = await owner(app);
      const cur = (await c.get(`${A}/g/seo`)).data;
      await c.put(`${A}/g/seo`, { data: { ...cur.data, indexing: true } });
      assert.deepEqual((await c.get(`${A}/sitemap`)).data.status.reasons, ['notHttps']);
      assert.equal(meta((await get(app, '/en')).html, 'robots'), 'noindex, nofollow');
      assert.equal((await get(app, '/robots.txt')).html, 'User-agent: *\nDisallow: /\n');
    } finally { await app.stop(); }
  });

  test('preview mode shows drafts to everyone and is therefore never indexable', async () => {
    const app = await startApp({ users: USERS, siteUrl: REAL, publicPreview: true });
    try {
      const c = await owner(app);
      const cur = (await c.get(`${A}/g/seo`)).data;
      await c.put(`${A}/g/seo`, { data: { ...cur.data, indexing: true } });
      await c.post(`${A}/c/records`, { data: { year: '2095', title: { en: 'Draft seen in preview mode', ka: '' }, body: { en: 'Text', ka: '' } } });
      const en = await get(app, '/en');
      assert.ok(en.shown.includes('Draft seen in preview mode'));
      assert.equal(meta(en.html, 'robots'), 'noindex, nofollow');
      assert.equal(en.headers.get('x-robots-tag'), 'noindex, nofollow');
      assert.deepEqual((await c.get(`${A}/sitemap`)).data.status.reasons, ['previewMode']);
      assert.ok(!(await get(app, '/sitemap.xml')).html.includes('<url>'));
    } finally { await app.stop(); }
  });
});

test('the premium look is a stylesheet added on request; the design as delivered stays the default', async () => {
  const app = await startApp();
  try {
    const plain = await get(app, '/en');
    const premium = await get(app, '/en?design=premium');
    const sheet = /<link rel="stylesheet" href="(\/app\/premium\.css\?v=[0-9a-f]+)">/;
    assert.ok(!sheet.test(plain.html));
    assert.ok(sheet.test(premium.html));
    assert.equal((await fetch(app.base + sheet.exec(premium.html)[1])).status, 200);
    // Nothing but the stylesheet differs in what is drawn, and the public address stays the plain one.
    const drawn = (html) => /<div id="root">([\s\S]*?)<\/div>\n<script/.exec(html)[1];
    assert.equal(drawn(premium.html), drawn(plain.html));
    assert.ok(premium.html.includes(`<link rel="canonical" href="${app.base}/en">`));
    assert.ok(premium.html.includes('"/ka?design=premium"'), 'switching language would drop the look');
    assert.notEqual(premium.headers.get('etag'), plain.headers.get('etag'));
    assert.ok(!sheet.test((await get(app, '/en?design=anything')).html));
  } finally { await app.stop(); }
  const chosen = await startApp({ design: 'premium' });
  try {
    assert.ok((await get(chosen, '/ka')).html.includes('/app/premium.css'));
    assert.ok(!(await get(chosen, '/ka?design=original')).html.includes('/app/premium.css'));
  } finally { await chosen.stop(); }
});
