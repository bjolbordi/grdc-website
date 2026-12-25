// How the React modules reach the browser: the rewriting of imports (src/server/modules.js),
// React itself as served, and the admin page with its modules (src/server/admin-page.js).

import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildVendor, buildModules } from '../src/server/modules.js';
import { ADMIN_CSP } from '../src/server/admin-page.js';
import { startApp } from './helpers.mjs';

const vendor = buildVendor();
const text = (asset) => asset.buf.toString('utf8');
const all = (s, re) => [...s.matchAll(re)].map((m) => m[1]);
// What a module names in "import ... from", "import '...'" and "export ... from".
const IMPORTED = /^(?:import\s+[\w$*\s,{}]+?\s*from\s*|import\s*|export\s*(?:\*(?:\s*as\s+[\w$]+)?|\{[^}'"]*\})\s*from\s*)['"]([^'"]+)['"]/gm;

// A folder of modules made for one test and removed after it.
function folder(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grdc-modules-'));
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  }
  return dir;
}
const build = (files, opts = {}) => {
  const dir = folder(files);
  try { return buildModules(dir, { mount: '/x', entry: 'main.js', vendor, outside: ['/shared/translit.js'], ...opts }); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};

const TREE = {
  'main.js': [
    "import { createElement } from 'react';",
    "import { createPortal } from 'react-dom';",
    "import { createRoot } from 'react-dom/client';",
    "import { a } from './lib/a.js';",
    "import './side.js';",
    "import { slugify } from '/shared/translit.js';",
    "export { b } from './views/deep/b.js';",
    "export * from './lib/a.js';",
    "export * as deep from './views/deep/b.js';",
    'export const start = () => createRoot(document.body).render(createElement("p", null, a, slugify("x"), createPortal(null, document.body)));',
  ].join('\n'),
  'lib/a.js': "import { helper } from '../views/deep/b.js';\nexport const a = helper;\n",
  'views/deep/b.js': "import {\n  useState,\n  useEffect,\n} from 'react';\nexport const b = [useState, useEffect];\nexport const helper = 3;\n",
  'side.js': 'export {};\n',
  'unused.js': 'export const never = 1;\n',
  'look.css': '.x { color: red; }\n',
  'notes.txt': 'not served',
};

describe('modules for the browser', () => {
  test('every import is pointed at a versioned address, from any depth of folder', () => {
    const out = build(TREE);
    const v = out.version;
    assert.match(v, /^[0-9a-f]{12}$/);
    assert.deepEqual([...out.files.keys()].sort(), ['lib/a.js', 'look.css', 'main.js', 'side.js', 'unused.js', 'views/deep/b.js']);
    const main = text(out.files.get('main.js'));
    for (const want of [
      `from '/vendor/react.js?v=${vendor.version}'`, `from '/vendor/react-dom.js?v=${vendor.version}'`, `from '/vendor/react-dom-client.js?v=${vendor.version}'`,
      `import { a } from '/x/lib/a.js?v=${v}'`, `import '/x/side.js?v=${v}'`, "from '/shared/translit.js'",
      `export { b } from '/x/views/deep/b.js?v=${v}'`, `export * from '/x/lib/a.js?v=${v}'`, `export * as deep from '/x/views/deep/b.js?v=${v}'`,
    ]) assert.ok(main.includes(want), `main.js lacks: ${want}\n${main}`);
    assert.ok(text(out.files.get('lib/a.js')).includes(`from '/x/views/deep/b.js?v=${v}'`), 'an import that climbs out of its folder');
    assert.ok(text(out.files.get('views/deep/b.js')).includes(`} from '/vendor/react.js?v=${vendor.version}'`), 'an import written over several lines');
    assert.equal(text(out.files.get('main.js')).split('\n').at(-1), TREE['main.js'].split('\n').at(-1), 'the code itself is served as written');
    assert.equal(out.files.get('look.css').type, 'text/css; charset=utf-8');

    assert.equal(out.entry, `/x/main.js?v=${v}`);
    assert.deepEqual([...out.preload].sort(), [
      '/shared/translit.js', `/vendor/react-bundle.js?v=${vendor.version}`, `/vendor/react-dom-client.js?v=${vendor.version}`, `/vendor/react-dom.js?v=${vendor.version}`, `/vendor/react.js?v=${vendor.version}`,
      `/x/lib/a.js?v=${v}`, `/x/side.js?v=${v}`, `/x/views/deep/b.js?v=${v}`,
    ].sort(), 'what the page fetches ahead: everything the entry reaches, and nothing else');
  });

  test('the version follows the content: the same files give the same version, any change gives another', () => {
    const one = build(TREE).version;
    assert.equal(build(TREE).version, one);
    assert.notEqual(build({ ...TREE, 'unused.js': 'export const never = 2;\n' }).version, one, 'a change in a file');
    assert.notEqual(build({ ...TREE, 'more.js': 'export {};\n' }).version, one, 'a new file');
    const { 'side.js': _gone, ...renamed } = TREE;
    assert.notEqual(build({ ...renamed, 'main.js': TREE['main.js'].replace('./side.js', './side2.js'), 'side2.js': TREE['side.js'] }).version, one, 'a renamed file');
  });

  test('an import the browser could not load stops the build and names the file', () => {
    const refuse = (files, pattern, opts) => assert.throws(() => build({ 'main.js': 'export {};\n', ...files }, opts), pattern);
    refuse({ 'main.js': "import _ from 'lodash';\n" }, /main\.js: import of "lodash" cannot be served/);
    refuse({ 'main.js': "import { x } from './nope.js';\n" }, /main\.js: import of "\.\/nope\.js" cannot be served/);
    refuse({ 'lib/a.js': "import { x } from '../../outside.js';\n" }, /lib\/a\.js: import of "\.\.\/\.\.\/outside\.js" cannot be served/);
    refuse({ 'main.js': "import { x } from '/shared/secret.js';\n" }, /import of "\/shared\/secret\.js" cannot be served/);
    refuse({ 'main.js': "import { x } from 'https://cdn.example.test/x.js';\n" }, /cannot be served/);
    refuse({ 'main.js': "import './look.css';\n", 'look.css': '.x{}' }, /import of "\.\/look\.css" cannot be served/);
    refuse({ 'main.js': "import { x } from 'react/jsx-runtime';\n" }, /import of "react\/jsx-runtime" cannot be served/);
    refuse({ 'main.js': "export const later = () => import('./side.js');\n", 'side.js': 'export {};\n' }, /main\.js: dynamic import is not supported/);
    refuse({ 'main.js': "  import { x } from 'react';\n" }, /main\.js: an import was left as written/);
    refuse({}, /the entry module start\.js is missing/, { entry: 'start.js' });
  });

  test('React is the production build of the official packages, importable by name', () => {
    assert.equal(vendor.kind, 'production');
    assert.equal(vendor.react, JSON.parse(fs.readFileSync(new URL('../node_modules/react/package.json', import.meta.url), 'utf8')).version);
    assert.deepEqual([...vendor.files.keys()], ['react-bundle.js', 'react.js', 'react-dom.js', 'react-dom-client.js']);
    const exported = (name) => all(text(vendor.files.get(name)), /export const \{ ([^}]+) \}/g).join(', ').split(', ');
    for (const name of ['createElement', 'useState', 'useEffect', 'useId', 'Fragment', 'createContext']) assert.ok(exported('react.js').includes(name), `react lacks ${name}`);
    assert.ok(exported('react-dom.js').includes('createPortal'), 'react-dom lacks createPortal');
    for (const name of ['createRoot', 'hydrateRoot']) assert.ok(exported('react-dom-client.js').includes(name), `react-dom/client lacks ${name}`);
    assert.ok(text(vendor.files.get('react.js')).includes('export default React;'));
    const bundle = text(vendor.files.get('react-bundle.js'));
    assert.ok(!bundle.includes('react.development') && bundle.includes('"production"'), 'the development build is in the bundle');
    for (const name of ['react.js', 'react-dom.js', 'react-dom-client.js']) assert.ok(text(vendor.files.get(name)).includes(`'./react-bundle.js?v=${vendor.version}'`), `${name} does not load the one shared bundle`);
  });
});

describe('the admin page and its modules', () => {
  let app;
  before(async () => { app = await startApp(); });
  after(async () => { await app.stop(); });
  const get = (p, headers = {}) => fetch(app.base + p, { redirect: 'manual', headers });

  test('the page is sent with its policy, the versioned entry and everything it will load', async () => {
    const bare = await get('/admin');
    assert.deepEqual([bare.status, bare.headers.get('location')], [302, '/admin/']);
    const res = await get('/admin/');
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-security-policy'), ADMIN_CSP);
    assert.ok(ADMIN_CSP.includes("script-src 'self'") && ADMIN_CSP.includes("style-src 'self'") && !ADMIN_CSP.includes('unsafe'), 'the policy allows inline or built code');
    assert.equal(res.headers.get('cache-control'), 'no-cache');
    const version = app.app.assets.admin;
    assert.equal(res.headers.get('etag'), `"${version}"`);
    assert.equal((await get('/admin/', { 'If-None-Match': `"${version}"` })).status, 304);
    assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'), 'the admin page may be indexed');
    assert.deepEqual(all(html, /<script([^>]*)>/g), [` type="module" src="/admin/app/main.js?v=${version}"`], 'the scripts of the page');
    assert.equal(all(html, /<style[\s>]/g).length + all(html, /\sstyle="/g).length + all(html, /\son[a-z]+="/g).length, 0, 'inline style or inline handler in the page');

    const preload = all(html, /<link rel="modulepreload" href="([^"]+)">/g);
    assert.ok(preload.length > 60, `only ${preload.length} modules are fetched ahead`);
    const known = new Set([...preload, `/admin/app/main.js?v=${version}`]);
    for (const u of known) {
      const r = await get(u);
      assert.equal(r.status, 200, u);
      assert.match(r.headers.get('content-type'), /^text\/javascript/, u);
      if (!u.startsWith('/shared/')) assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable', `${u} is not kept by the browser`);
      if (u.startsWith('/admin/')) assert.equal(r.headers.get('content-security-policy'), ADMIN_CSP, u);
      const code = await r.text();
      // Each module imports only what the page already listed: nothing is discovered late, nothing is missing.
      for (const spec of all(code, IMPORTED)) {
        const at = new URL(spec, `http://admin.test${u}`);
        const target = at.pathname + at.search;
        assert.ok(known.has(target), `${u} imports ${spec}, which the page does not list`);
      }
    }
  });

  test('every admin module on disk is reached from the entry, and none builds markup from text', () => {
    const dir = new URL('../admin/app/', import.meta.url).pathname;
    const files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.js')).map((f) => f.split(path.sep).join('/'));
    const out = buildModules(dir, { mount: '/admin/app', entry: 'main.js', vendor, outside: ['/shared/translit.js', '/shared/fields.js', '/shared/seo.js'] });
    const reached = new Set([out.entry, ...out.preload].filter((u) => u.startsWith('/admin/app/')).map((u) => u.slice('/admin/app/'.length).split('?')[0]));
    assert.deepEqual(files.filter((f) => !reached.has(f)), [], 'modules that nothing imports');
    for (const f of files) {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      for (const bad of ['dangerouslySetInnerHTML', 'innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) assert.ok(!src.includes(bad), `${f} uses ${bad}`);
      assert.ok(!/<[A-Z][A-Za-z]*[\s/>]/.test(src.replace(/\/\/.*$/gm, '').replace(/'[^'\n]*'|`[^`]*`/g, '')), `${f} contains JSX, which no browser can run as written`);
    }
  });

  test('module addresses: without a version they are checked each time; unknown and escaping names do not exist', async () => {
    const plain = await get('/admin/app/main.js');
    assert.deepEqual([plain.status, plain.headers.get('cache-control')], [200, 'no-cache']);
    const stale = await get('/admin/app/main.js?v=000000000000');
    assert.deepEqual([stale.status, stale.headers.get('cache-control')], [200, 'no-cache'], 'an old version is kept for good');
    assert.equal((await get('/admin/app/main.js', { 'If-None-Match': `"${app.app.assets.admin}"` })).status, 304);
    const deep = await get(`/admin/app/views/edit/EditView.js?v=${app.app.assets.admin}`);
    assert.deepEqual([deep.status, deep.headers.get('cache-control')], [200, 'public, max-age=31536000, immutable']);
    assert.match(deep.headers.get('content-encoding') || '', /^(br|gzip)$/, 'a module is sent uncompressed');
    for (const no of ['/admin/app/nope.js', '/admin/app/', '/admin/app/views', '/admin/app/main.js.map', '/admin/app/..%2findex.html', '/admin/app/%2e%2e%2f%2e%2e%2fpackage.json', '/admin/app/views/..%2f..%2f..%2fsrc%2fconfig.js', '/admin/js/main.js', '/admin/js/form.js', '/vendor/react-dom-server.js']) {
      assert.equal((await get(no)).status, 404, no);
    }
    for (const [p, type] of [['/admin/css/admin.css', /^text\/css/], ['/admin/favicon.svg', /^image\/svg\+xml/], [`/vendor/react-dom.js?v=${app.app.assets.vendor}`, /^text\/javascript/]]) {
      const r = await get(p);
      assert.equal(r.status, 200, p);
      assert.match(r.headers.get('content-type'), type, p);
    }
    // The admin is one page: an address inside it that is not a file is that page.
    const inside = await get('/admin/c/projects');
    assert.equal(inside.status, 200);
    assert.ok((await inside.text()).includes('/admin/app/main.js?v='));
  });
});
