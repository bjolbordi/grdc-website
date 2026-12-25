// The visitor site. The page is a React application (web/app): the server renders it to HTML for
// the language of the address, with the full <head> search engines and link previews read, and
// the browser then runs the same components on that HTML.
//
// Nothing is compiled on disk: how React and the page's modules reach the browser is in
// modules.js. The stylesheet and the bundled photos are design files and are served, unchanged,
// from config.designDir.

import './env.js';
import fs from 'node:fs';
import path from 'node:path';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { App as Page } from '../../web/app/App.js';
import { routes } from '../schema/schema.js';
import { makeS } from '../core/strings.js';
import { HttpError } from './content.js';
import { Reply } from './http.js';
import { buildModules, serveBuilt } from './modules.js';

// Scripts and styles are files from this origin only. Photos carry their focus point as a style
// attribute, which is the one inline thing allowed.
export const SITE_CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "style-src-attr 'unsafe-inline'", "img-src 'self' data:", "font-src 'self'",
  "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// JSON that is safe inside a <script> element.
export const jsonForScript = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
  .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const DESIGN_FILE = /^(style\.css|(photos|mobile)\/[A-Za-z0-9][\w-]*\.(jpg|jpeg|png|webp))$/;

// vendor: React as built for the browser (see modules.js); the admin uses the same one.
export function registerSite(app, vendor) {
  const { pub, cfg, content } = app;
  const webDir = path.join(cfg.root, 'web');
  const bundle = buildModules(path.join(webDir, 'app'), { mount: '/app', entry: 'client.js', vendor });
  app.assets = { ...app.assets, vendor: vendor.version, app: bundle.version, react: vendor.react, build: vendor.kind };

  // The stylesheet belongs to the design work and may change while the server runs.
  let stamp = { at: 0, value: '' };
  const designVersion = () => {
    const now = Date.now();
    if (now - stamp.at < 2000) return stamp.value;
    let value = '0';
    try {
      const st = fs.statSync(path.join(cfg.designDir, 'style.css'));
      value = `${st.size.toString(36)}${Math.round(st.mtimeMs).toString(36)}`;
    } catch { /* reported by the page as a missing stylesheet */ }
    stamp = { at: now, value };
    return value;
  };

  const staffPreview = (ctx) => !cfg.publicPreview && ctx.query.preview === '1' && !!ctx.user;
  const isPreview = (ctx) => cfg.publicPreview || staffPreview(ctx);

  // Which look to draw: the design as it is, or with the premium layer (web/app/premium.css) over it.
  // An address may ask for one ("?design=premium", "?design=original"); else the configuration decides.
  const askedDesign = (ctx) => (ctx.query.design === 'premium' || ctx.query.design === 'original' ? ctx.query.design : null);

  // ------------------------------------------------------------------ head

  function headHtml(seoData) {
    const m = seoData.meta;
    const img = m.og.image;
    const tags = [
      `<title>${esc(m.title)}</title>`,
      `<meta name="description" content="${esc(m.description)}">`,
      `<meta name="robots" content="${esc(m.robots)}">`,
      `<link rel="canonical" href="${esc(m.canonical)}">`,
      ...Object.entries(m.alternates || {}).map(([l, href]) => `<link rel="alternate" hreflang="${esc(l)}" href="${esc(href)}">`),
      `<meta property="og:type" content="${esc(m.og.type)}">`,
      `<meta property="og:title" content="${esc(m.og.title)}">`,
      `<meta property="og:description" content="${esc(m.og.description)}">`,
      `<meta property="og:url" content="${esc(m.og.url)}">`,
      `<meta property="og:site_name" content="${esc(m.og.siteName)}">`,
      `<meta property="og:locale" content="${esc(m.og.locale)}">`,
      ...m.og.alternateLocales.map((l) => `<meta property="og:locale:alternate" content="${esc(l)}">`),
      ...(img ? [
        `<meta property="og:image" content="${esc(img.url)}">`,
        img.type ? `<meta property="og:image:type" content="${esc(img.type)}">` : '',
        img.width ? `<meta property="og:image:width" content="${esc(img.width)}">` : '',
        img.height ? `<meta property="og:image:height" content="${esc(img.height)}">` : '',
        `<meta property="og:image:alt" content="${esc(img.alt?.[seoData.locale] || '')}">`,
        '<meta name="twitter:card" content="summary_large_image">',
      ] : ['<meta name="twitter:card" content="summary">']),
      `<meta name="twitter:title" content="${esc(m.og.title)}">`,
      `<meta name="twitter:description" content="${esc(m.og.description)}">`,
      m.verification ? `<meta name="google-site-verification" content="${esc(m.verification)}">` : '',
      '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
      ...seoData.jsonLd.map((ld) => `<script type="application/ld+json">${jsonForScript(ld)}</script>`),
    ];
    return tags.filter(Boolean).join('\n');
  }

  // ------------------------------------------------------------------ page

  function render(locale, preview, seoData, staff = false, asked = null) {
    let data = pub.payload(preview);
    // A member of staff stays in the preview when switching language.
    // The same holds for a look asked for in the address.
    const query = [staff ? 'preview=1' : '', asked ? `design=${asked}` : ''].filter(Boolean).join('&');
    if (query) data = { ...data, paths: Object.fromEntries(cfg.locales.map((l) => [l, `${routes.home(l)}?${query}`])) };
    const premium = (asked || cfg.design) === 'premium';
    const body = pub.memo(`ssr:${locale}:${preview}`, () => renderToString(h(Page, { data, initialLang: locale })));
    return `<!doctype html>
<html lang="${esc(locale)}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${headHtml(seoData)}
<link rel="stylesheet" href="/static/style.css?v=${designVersion()}">
<link rel="stylesheet" href="/app/app.css?v=${bundle.version}">
<link rel="stylesheet" href="/app/mobile.css?v=${bundle.version}">${premium ? `\n<link rel="stylesheet" href="/app/premium.css?v=${bundle.version}">` : ''}
${bundle.preload.map((u) => `<link rel="modulepreload" href="${esc(u)}">`).join('\n')}
<script type="module" src="${esc(bundle.entry)}"></script>
</head><body id="top"><div id="root">${body}</div>
<script type="application/json" id="grdc-data">${jsonForScript(data)}</script>
</body></html>
`;
  }

  function notFoundHtml(locale) {
    const S = makeS(locale, content.getStrings());
    const name = pub.siteName();
    return `<!doctype html>
<html lang="${esc(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(S('page.notFound.title'))} | ${esc(name)}</title><meta name="robots" content="noindex, nofollow">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/static/style.css?v=${designVersion()}"><link rel="stylesheet" href="/app/app.css?v=${bundle.version}">
</head><body><main class="lost"><p class="label">404</p><h1>${esc(S('page.notFound.title'))}</h1>
<p>${esc(S('page.notFound.text'))}</p><p><a class="cta" href="${esc(routes.home(locale))}">${esc(S('page.notFound.home'))}</a></p></main></body></html>
`;
  }

  const htmlHeaders = (locale, extra = {}) => ({
    'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': SITE_CSP, 'Content-Language': locale,
    ...(pub.indexable() ? {} : { 'X-Robots-Tag': 'noindex, nofollow' }), ...extra,
  });
  const lost = (locale) => new Reply(404, notFoundHtml(locale), htmlHeaders(locale, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' }));
  const moved = (code, to) => new Reply(code, '', { Location: to, 'Cache-Control': 'no-cache' });

  const localeRe = new RegExp(`^/(${cfg.locales.join('|')})(/.*)?$`);
  app.routes.push({
    method: 'GET', re: localeRe, keys: ['locale', 'rest'], opts: { session: true },
    handler: (ctx) => {
      const locale = ctx.params.locale;
      const tail = ctx.params.rest || '';
      const search = ctx.url.search || '';
      // One address per page: no trailing slash.
      if (tail === '/') return moved(301, `${routes.home(locale)}${search}`);
      if (tail) {
        const rd = pub.redirectFor(ctx.path);
        return rd ? moved(rd.code, rd.to) : lost(locale);
      }
      const staff = staffPreview(ctx);
      const preview = isPreview(ctx);
      const asked = askedDesign(ctx);
      const seoData = pub.seoFor(locale, preview);
      if (staff) {
        // A member of staff looking at unpublished work: personal, never cached, never indexed.
        return new Reply(200, render(locale, true, seoData, true, asked), htmlHeaders(locale, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' }));
      }
      const tag = `W/"p${content.revision()}-${content.today()}-${bundle.version}-${designVersion()}-${cfg.publicPreview ? 'p' : 'l'}-${asked || cfg.design}"`;
      const headers = htmlHeaders(locale, { ETag: tag, 'Cache-Control': 'no-cache' });
      if (ctx.req.headers['if-none-match'] === tag) return new Reply(304, null, headers);
      return new Reply(200, render(locale, preview, seoData, false, asked), headers);
    },
  });

  app.notFoundPage = () => lost(cfg.defaultLocale);

  // The bare address goes to the default language. The hand-built page chose its language with "?lang=".
  app.on('GET', '/', (ctx) => moved(302, routes.home(cfg.locales.includes(ctx.query.lang) ? ctx.query.lang : cfg.defaultLocale)));

  app.on('GET', '/sitemap.xml', (ctx) => app.cached(ctx, () => pub.sitemap(), 'application/xml; charset=utf-8'));
  app.on('GET', '/robots.txt', (ctx) => app.cached(ctx, () => pub.robots(), 'text/plain; charset=utf-8'));
  // The same content the page is built from, for anything that wants to read it as data.
  app.on('GET', '/api/public/site', (ctx) => app.cached(ctx, () => pub.payload(cfg.publicPreview)));

  for (const name of ['/favicon.svg', '/favicon.ico']) {
    app.on('GET', name, (ctx) => app.file(ctx, webDir, 'favicon.svg', { cache: 'public, max-age=86400' }));
  }

  app.on('GET', '/vendor/:file', serveBuilt(vendor.files, vendor.version));
  app.on('GET', '/app/:file', serveBuilt(bundle.files, bundle.version));

  // Design files: the stylesheet and the photos that came with the page. Nothing else in that folder is served.
  app.routes.push({
    method: 'GET', re: /^\/static\/(.+)$/, keys: ['rest'], opts: {},
    handler: (ctx) => {
      const rel = ctx.params.rest;
      if (!DESIGN_FILE.test(rel)) throw new HttpError(404, 'notFound');
      app.file(ctx, cfg.designDir, rel, { cache: rel === 'style.css' && ctx.query.v === designVersion() ? 'public, max-age=31536000, immutable' : 'no-cache' });
    },
  });
}
