// React and the application's own modules as the browser loads them.
//
// Nothing is compiled on disk. React comes from the official packages in node_modules; for the
// browser its files are wrapped, unchanged, into one module at start. The modules of the public
// page (web/app) and of the admin (admin/app) are served as written, with each import pointed
// at the address the browser fetches it from. Every address carries a version, so a browser
// keeps a file for good and never mixes two versions.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { HttpError } from './content.js';
import { Reply, compress, pickEncoding } from './http.js';

const require = createRequire(import.meta.url);
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);
const IDENT = /^[A-Za-z_$][\w$]*$/;
const JS = 'text/javascript; charset=utf-8';

// One file in three forms: as it is, and compressed for the two encodings browsers take.
function asset(body, type) {
  const buf = Buffer.from(body);
  return { type, buf, br: compress(buf, 'br', 9), gzip: compress(buf, 'gzip') };
}

// What application modules may import by name, and the file each name is served as.
const VENDOR = { react: ['React', 'react.js'], 'react-dom': ['ReactDOM', 'react-dom.js'], 'react-dom/client': ['ReactDOMClient', 'react-dom-client.js'] };

// React for the browser: the package's own files, unchanged, inside a small module registry.
export function buildVendor() {
  const kind = process.env.NODE_ENV === 'development' ? 'development' : 'production';
  const react = require('react/package.json').version;
  const dir = (pkg) => path.dirname(require.resolve(`${pkg}/package.json`));
  const files = {
    scheduler: path.join(dir('scheduler'), 'cjs', `scheduler.${kind}.js`),
    react: path.join(dir('react'), 'cjs', `react.${kind}.js`),
    'react-dom': path.join(dir('react-dom'), 'cjs', `react-dom.${kind}.js`),
    'react-dom/client': path.join(dir('react-dom'), 'cjs', `react-dom-client.${kind}.js`),
  };
  const parts = Object.entries(files).map(([name, file]) =>
    `${JSON.stringify(name)}: function (exports, module, require) {\n${fs.readFileSync(file, 'utf8')}\n}`);
  const bundle = `// React ${react} (${kind} build) from the official react, react-dom and scheduler packages (MIT licence).
// Generated at server start by src/server/modules.js; the package files below are unchanged.
const process = { env: { NODE_ENV: ${JSON.stringify(kind)} } };
const modules = {\n${parts.join(',\n')}\n};
const loaded = {};
function load(name) {
  if (loaded[name]) return loaded[name].exports;
  if (!modules[name]) throw new Error('module not in the bundle: ' + name);
  const module = loaded[name] = { exports: {} };
  modules[name].call(module.exports, module.exports, module, load);
  return module.exports;
}
${Object.entries(VENDOR).map(([name, [binding]]) => `export const ${binding} = load(${JSON.stringify(name)});`).join('\n')}
`;
  const version = sha(bundle);
  // A small module per package name, so "import { useState } from 'react'" works as written.
  const reExport = (name, withDefault) => {
    const [binding] = VENDOR[name];
    const names = Object.keys(require(name)).filter((k) => IDENT.test(k) && k !== 'default');
    return `import { ${binding} } from './react-bundle.js?v=${version}';\n${withDefault ? `export default ${binding};\n` : ''}export const { ${names.join(', ')} } = ${binding};\n`;
  };
  return {
    version, kind, react,
    files: new Map([
      ['react-bundle.js', asset(bundle, JS)],
      ['react.js', asset(reExport('react', true), JS)],
      ['react-dom.js', asset(reExport('react-dom', true), JS)],
      ['react-dom-client.js', asset(reExport('react-dom/client', false), JS)],
    ]),
  };
}

// Every .js and .css file under dir, as paths with "/" ("views/edit/EditView.js"), in a fixed order.
function listFiles(dir, rel = '') {
  const out = [];
  const entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of entries) {
    const child = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory() && /^[\w-]+$/.test(e.name)) out.push(...listFiles(dir, child));
    else if (e.isFile() && /^[\w.-]+\.(js|css)$/.test(e.name)) out.push(child);
  }
  return out;
}

// "import ... from '<spec>'", "import '<spec>'" and "export ... from '<spec>'" at the start of a line.
const IMPORT = /^(import\s+[\w$*\s,{}]+?\s*from\s*|import\s*|export\s*(?:\*(?:\s*as\s+[\w$]+)?|\{[^}'"]*\})\s*from\s*)(['"])([^'"]+)\2/gm;

// The modules under dir, each import written as the address the browser loads it from.
//   mount    where the folder is served ("/app", "/admin/app")
//   entry    the module the page starts with
//   vendor   React as built by buildVendor()
//   outside  addresses the modules may import as they are ("/shared/seo.js")
// An import of anything else stops the server from starting: it could not work in the browser.
export function buildModules(dir, { mount, entry, vendor, outside = [] }) {
  const where = path.basename(path.dirname(dir)) + '/' + path.basename(dir);
  const sources = new Map(listFiles(dir).map((name) => [name, fs.readFileSync(path.join(dir, name), 'utf8')]));
  const version = sha([vendor.version, ...[...sources].map(([n, s]) => `${n}\n${s}`)].join('\n'));
  const point = (spec, from) => {
    if (VENDOR[spec]) return `/vendor/${VENDOR[spec][1]}?v=${vendor.version}`;
    if (outside.includes(spec)) return spec;
    if (/^\.\.?\//.test(spec)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
      if (sources.has(target) && target.endsWith('.js')) return `${mount}/${target}?v=${version}`;
    }
    throw new Error(`${where}/${from}: import of "${spec}" cannot be served to the browser`);
  };
  const files = new Map();
  const imports = new Map();
  for (const [name, src] of sources) {
    if (name.endsWith('.css')) { files.set(name, asset(src, 'text/css; charset=utf-8')); continue; }
    const seen = [];
    const body = src.replace(IMPORT, (m, pre, q, spec) => {
      const url = point(spec, name);
      seen.push(url);
      return `${pre}${q}${url}${q}`;
    });
    if (/\bimport\s*\(/.test(src)) throw new Error(`${where}/${name}: dynamic import is not supported`);
    if (/^\s*(import|export)\b[^\n]*\bfrom\s*['"][^/]/m.test(body)) throw new Error(`${where}/${name}: an import was left as written`);
    files.set(name, asset(body, JS));
    imports.set(name, seen);
  }
  if (!imports.has(entry)) throw new Error(`${where}: the entry module ${entry} is missing`);
  // Everything the entry reaches, so the browser can fetch all of it at once.
  const reach = new Set();
  const walk = (url) => {
    if (reach.has(url)) return;
    reach.add(url);
    if (!url.startsWith(`${mount}/`)) return;
    for (const next of imports.get(url.slice(mount.length + 1).split('?')[0]) || []) walk(next);
  };
  const entryUrl = `${mount}/${entry}?v=${version}`;
  walk(entryUrl);
  if ([...reach].some((u) => u.startsWith('/vendor/'))) reach.add(`/vendor/react-bundle.js?v=${vendor.version}`);
  return { version, files, entry: entryUrl, preload: [...reach].filter((u) => u !== entryUrl) };
}

// A route handler for generated files: kept for good under their version, checked each time without one.
//   name(ctx)  which file of the set the request means
export function serveBuilt(files, version, { name = (ctx) => ctx.params.file, headers: extra = {} } = {}) {
  return (ctx) => {
    const file = files.get(name(ctx));
    if (!file) throw new HttpError(404, 'notFound');
    const current = ctx.query.v === version;
    const etag = `"${version}"`;
    const headers = { ETag: etag, Vary: 'Accept-Encoding', 'Cache-Control': current ? 'public, max-age=31536000, immutable' : 'no-cache', ...extra };
    if (ctx.req.headers['if-none-match'] === etag) return new Reply(304, null, headers);
    const enc = file.buf.length > 1024 ? pickEncoding(ctx.req) : null;
    return new Reply(200, enc ? file[enc] : file.buf, { 'Content-Type': file.type, ...(enc ? { 'Content-Encoding': enc } : {}), ...headers });
  };
}
