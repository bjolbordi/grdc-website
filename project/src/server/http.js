// A small HTTP layer on Node's built-in server: routing, JSON bodies with a
// size limit, sessions and CSRF for the admin API, static files, compression,
// security headers. No npm packages.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { HttpError } from './content.js';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.xml': 'application/xml; charset=utf-8',
};

const COMPRESSIBLE = /^(text\/|application\/(json|javascript|xml|ld\+json)|image\/svg)/;
const COMPRESSIBLE_EXT = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.xml']);

// Which encoding this browser takes, best first.
export function pickEncoding(req) {
  const accept = String(req.headers['accept-encoding'] || '');
  if (/\bbr\b/.test(accept)) return 'br';
  if (/\bgzip\b/.test(accept)) return 'gzip';
  return null;
}

export function compress(buf, encoding, quality = 5) {
  if (encoding === 'br') return zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: quality, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } });
  return zlib.gzipSync(buf, { level: 6 });
}

// A reply that is not plain JSON.
export class Reply {
  constructor(status, body = '', headers = {}) {
    this.status = status;
    this.body = body;
    this.headers = headers;
  }
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export class App {
  constructor({ cfg, db, content, auth, pub }) {
    this.cfg = cfg;
    this.content = content;
    this.auth = auth;
    this.pub = pub;
    this.routes = [];
    this.db = db;
    this.server = http.createServer((req, res) => this.handle(req, res));
    this.server.requestTimeout = 30000;
    this.server.headersTimeout = 15000;
  }

  // opts: { auth: staff session required, cors: readable from the visitor site's origin, write: also needs CSRF }
  on(method, pattern, handler, opts = {}) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    this.routes.push({ method, re, keys, handler, opts });
  }

  listen() {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.cfg.port, this.cfg.host, () => resolve(this.server.address()));
    });
  }

  close() {
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  // Count an attempt for a key ("login:1.2.3.4"); true while under the limit.
  // May this key try once more? Counted in the database, so a restart does not give a fresh count.
  // Nothing older than the longest window in use (ten minutes) is kept.
  allow(key, max, windowMs) {
    const now = Date.now();
    this.db.prepare('DELETE FROM throttle WHERE at <= ?').run(now - 3600000);
    const used = this.db.prepare('SELECT COUNT(*) AS n FROM throttle WHERE key = ? AND at > ?').get(key, now - windowMs).n;
    if (used >= max) return false;
    this.db.prepare('INSERT INTO throttle (key, at) VALUES (?, ?)').run(key, now);
    return true;
  }

  baseHeaders(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=(), payment=(), usb=()');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    // Only meaningful over HTTPS, so it is sent only when the deployment says it is on HTTPS.
    if (this.cfg.secureCookies) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  send(res, status, body, headers = {}) {
    if (res.writableEnded) return;
    for (const [k, v] of Object.entries(headers)) if (v != null) res.setHeader(k, v);
    if (body == null || status === 304 || status === 204) { res.writeHead(status); res.end(); return; }
    let buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
    const type = String(res.getHeader('Content-Type') || '');
    if (buf.length > 1024 && COMPRESSIBLE.test(type) && !res.getHeader('Content-Encoding')) {
      res.setHeader('Vary', [res.getHeader('Vary'), 'Accept-Encoding'].filter(Boolean).join(', '));
      const enc = pickEncoding(res.req);
      if (enc) { buf = compress(buf, enc); res.setHeader('Content-Encoding', enc); }
    }
    res.setHeader('Content-Length', buf.length);
    res.writeHead(status);
    res.end(res.req.method === 'HEAD' ? undefined : buf);
  }

  json(res, status, data, headers = {}) {
    this.send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  }

  sameOrigin(req) {
    const origin = req.headers.origin;
    if (origin) {
      try { if (new URL(origin).host !== req.headers.host) return false; } catch { return false; }
    }
    const site = req.headers['sec-fetch-site'];
    return !site || site === 'same-origin' || site === 'none';
  }

  readBody(req, max) {
    return new Promise((resolve, reject) => {
      const declared = Number(req.headers['content-length'] || 0);
      if (declared > max) { req.resume(); reject(new HttpError(413, 'tooLarge', { max })); return; }
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > max) { reject(new HttpError(413, 'tooLarge', { max })); req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  async handle(req, res) {
    this.baseHeaders(res);
    let url;
    try {
      url = new URL(req.url, 'http://local');
    } catch {
      this.json(res, 400, { error: 'badRequest' });
      return;
    }
    const pathname = url.pathname.replace(/\/{2,}/g, '/');
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const ctx = {
      req, res, url, path: pathname, method,
      query: Object.fromEntries(url.searchParams),
      params: {},
      ip: (this.cfg.trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '',
      cookies: Object.fromEntries(String(req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p.length >= 2).map(([k, ...v]) => [k, v.join('=')])),
      session: null, user: null,
      json: async () => {
        if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'jsonRequired');
        const buf = await this.readBody(req, this.cfg.maxJsonBytes);
        if (!buf.length) return {};
        try {
          const v = JSON.parse(buf.toString('utf8'));
          if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
          return v;
        } catch {
          throw new HttpError(400, 'badJson');
        }
      },
      raw: (max) => this.readBody(req, max),
    };
    try {
      let allowed = false;
      for (const r of this.routes) {
        const m = r.re.exec(pathname);
        if (!m) continue;
        if (r.method !== method && !(method === 'OPTIONS' && r.opts.cors)) { allowed = true; continue; }
        r.keys.forEach((k, i) => { ctx.params[k] = m[i + 1] == null ? '' : decodeURIComponent(m[i + 1]); });
        await this.run(r, ctx);
        return;
      }
      if (allowed) throw new HttpError(405, 'methodNotAllowed');
      if (method === 'GET' && !pathname.startsWith('/api/')) {
        const rd = this.pub.redirectFor(pathname);
        if (rd) { this.send(res, rd.code, '', { Location: rd.to, 'Cache-Control': 'no-cache' }); return; }
        // A person who followed a dead link gets a page, not a line of JSON.
        if (this.notFoundPage && !/\.[a-z0-9]{1,5}$/i.test(pathname)) {
          const out = this.notFoundPage(ctx);
          this.send(res, out.status, out.body, out.headers);
          return;
        }
      }
      throw new HttpError(404, 'notFound');
    } catch (err) {
      this.fail(res, err, pathname);
    }
  }

  fail(res, err, pathname) {
    if (res.headersSent) { res.destroy(); return; }
    if (err instanceof HttpError) {
      this.json(res, err.status, { error: err.code, ...err.extra }, { 'Cache-Control': 'no-store' });
      return;
    }
    if (err instanceof URIError) { this.json(res, 400, { error: 'badRequest' }); return; }
    console.error(`[error] ${pathname}`, err);
    this.json(res, 500, { error: 'internal' }, { 'Cache-Control': 'no-store' });
  }

  async run(route, ctx) {
    const { req, res } = ctx;
    const { opts } = route;
    if (opts.cors) {
      const origin = req.headers.origin;
      if (origin && (this.cfg.publicOrigins || []).includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
      if (req.method === 'OPTIONS') {
        this.send(res, 204, null, { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' });
        return;
      }
    }
    const token = ctx.cookies.grdc_session;
    if (opts.auth || opts.session) {
      ctx.session = this.auth.session(token);
      ctx.user = ctx.session?.user || null;
      ctx.token = token;
    }
    if (opts.auth) {
      res.setHeader('Cache-Control', 'no-store');
      if (!ctx.user) throw new HttpError(401, 'unauthenticated');
    }
    const writes = ctx.method !== 'GET';
    if (writes && (opts.auth || opts.sameOrigin)) {
      if (!this.sameOrigin(req)) throw new HttpError(403, 'crossOrigin');
      if (opts.auth && !safeEqual(req.headers['x-csrf-token'], ctx.session.csrf)) throw new HttpError(403, 'badCsrf');
    }
    const out = await route.handler(ctx);
    if (res.writableEnded || res.headersSent) return;
    if (out instanceof Reply) this.send(res, out.status, out.body, out.headers);
    else this.json(res, 200, out ?? { ok: true });
  }

  // Public answers change only when content is written. A browser may keep its copy but must ask
  // each time whether it is still current (a 304 costs almost nothing), so a change made in the
  // admin is on the site at the very next page load.
  cached(ctx, build, type = 'application/json; charset=utf-8') {
    const tag = `W/"r${this.content.revision()}-${this.content.today()}-${this.cfg.publicPreview ? 'p' : 'l'}"`;
    const headers = { ETag: tag, 'Cache-Control': 'no-cache' };
    if (ctx.req.headers['if-none-match'] === tag) return new Reply(304, null, headers);
    const body = build();
    return new Reply(200, typeof body === 'string' ? body : JSON.stringify(body), { 'Content-Type': type, ...headers });
  }

  // Serve one file from under baseDir. `rel` comes from the URL and is not trusted.
  file(ctx, baseDir, rel, { cache = 'no-cache', headers = {} } = {}) {
    const root = path.resolve(baseDir);
    const full = path.resolve(root, '.' + path.sep + rel);
    if (full !== root && !full.startsWith(root + path.sep)) throw new HttpError(404, 'notFound');
    let stat;
    try { stat = fs.statSync(full); } catch { throw new HttpError(404, 'notFound'); }
    if (!stat.isFile()) throw new HttpError(404, 'notFound');
    const ext = path.extname(full).toLowerCase();
    const { res, req } = ctx;
    const enc = COMPRESSIBLE_EXT.has(ext) && stat.size > 1024 ? pickEncoding(req) : null;
    const etag = `"${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}${enc ? `-${enc}` : ''}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', cache);
    if (COMPRESSIBLE_EXT.has(ext)) res.setHeader('Vary', 'Accept-Encoding');
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    if (req.headers['if-none-match'] === etag) { res.writeHead(304); res.end(); return; }
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    if (enc) res.setHeader('Content-Encoding', enc); else res.setHeader('Content-Length', stat.size);
    res.writeHead(200);
    if (req.method === 'HEAD') { res.end(); return; }
    const src = fs.createReadStream(full).on('error', () => res.destroy());
    if (!enc) { src.pipe(res); return; }
    const z = enc === 'br' ? zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }) : zlib.createGzip({ level: 6 });
    src.pipe(z).on('error', () => res.destroy()).pipe(res);
  }

  // Files every part of the application may ask for: the health check, the code shared with the
  // browser, and uploaded photos.
  registerStatic() {
    const coreDir = path.join(this.cfg.root, 'src', 'core');
    const uploads = path.join(this.cfg.dataDir, 'uploads');
    const shared = new Set(['translit.js', 'fields.js', 'seo.js']);

    this.on('GET', '/healthz', () => ({ ok: true, revision: this.content.revision() }));
    this.on('GET', '/shared/:file', (ctx) => {
      if (!shared.has(ctx.params.file)) throw new HttpError(404, 'notFound');
      this.file(ctx, coreDir, ctx.params.file);
    });
    this.on('GET', '/media/:file', (ctx) => {
      // Uploads are photos named by their content hash. Anything else under this address does not exist.
      if (!/^[a-f0-9]{20}(-s)?\.(jpg|png|webp)$/.test(ctx.params.file)) throw new HttpError(404, 'notFound');
      this.file(ctx, uploads, ctx.params.file, {
        cache: 'public, max-age=31536000, immutable',
        headers: { 'Content-Security-Policy': "default-src 'none'; sandbox" },
      });
    });
  }
}
