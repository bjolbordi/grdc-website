// The admin as the browser receives it: one page (admin/index.html), its stylesheet and icon,
// and its React modules (admin/app), served like those of the public page.

import fs from 'node:fs';
import path from 'node:path';
import { Reply } from './http.js';
import { buildModules, serveBuilt } from './modules.js';

// Scripts, styles and data from this origin only; nothing inline.
export const ADMIN_CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data: blob:", "font-src 'self'",
  "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

// What the admin's modules use from the shared core (served by registerStatic in http.js).
const SHARED = ['/shared/translit.js', '/shared/fields.js', '/shared/seo.js'];
// How admin/index.html names its entry module. The page is sent with the version added.
const ENTRY_TAG = '<script type="module" src="/admin/app/main.js"></script>';

const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

export function registerAdminPage(app, vendor) {
  const adminDir = path.join(app.cfg.root, 'admin');
  const bundle = buildModules(path.join(adminDir, 'app'), { mount: '/admin/app', entry: 'main.js', vendor, outside: SHARED });
  app.assets = { ...app.assets, admin: bundle.version };
  const secure = { 'Content-Security-Policy': ADMIN_CSP };
  const modules = serveBuilt(bundle.files, bundle.version, { name: (ctx) => ctx.params.rest.slice('app/'.length), headers: secure });

  const template = fs.readFileSync(path.join(adminDir, 'index.html'), 'utf8');
  if (!template.includes(ENTRY_TAG)) throw new Error('admin/index.html does not load /admin/app/main.js');
  const page = template.replace(ENTRY_TAG, [
    ...bundle.preload.map((u) => `<link rel="modulepreload" href="${escAttr(u)}">`),
    `<script type="module" src="${escAttr(bundle.entry)}"></script>`,
  ].join('\n  '));
  const pageTag = `"${bundle.version}"`;
  const sendPage = (ctx) => {
    const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ETag: pageTag, ...secure };
    return ctx.req.headers['if-none-match'] === pageTag ? new Reply(304, null, headers) : new Reply(200, page, headers);
  };

  // Exactly "/admin": routes made with on() also accept a trailing slash, which would send "/admin/" to itself.
  app.routes.push({ method: 'GET', re: /^\/admin$/, keys: [], opts: {}, handler: () => new Reply(302, '', { Location: '/admin/' }) });
  // The admin is one page; anything under /admin/ that is not a file is that page.
  app.routes.push({
    method: 'GET', re: /^\/admin\/(.*)$/, keys: ['rest'], opts: {},
    handler: (ctx) => {
      const rel = ctx.params.rest;
      if (rel.startsWith('app/')) return modules(ctx);
      if (rel && rel !== 'index.html' && /\.[a-z0-9]+$/i.test(rel)) { app.file(ctx, adminDir, rel, { headers: secure }); return undefined; }
      return sendPage(ctx);
    },
  });
}
