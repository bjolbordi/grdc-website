// Shared by the tests: a throw-away copy of the whole application. The database is in memory
// (or a file in a temporary folder when a test needs one), uploads go to a temporary folder,
// accounts are made up and exist only in that copy. Nothing touches the project's own data.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { config } from '../src/config.js';
import { seed } from '../src/seed/seed.js';
import { start } from '../src/server/main.js';

export const PASSWORD = 'local-test-only-9471';

// `dataDir` reuses a folder left by an earlier copy (a restart on the same data); `halt()` stops the
// copy and leaves its folder, `stop()` also removes the folder.
export async function startApp({ seeded = true, onDisk = false, users = [], dataDir = null, ...overrides } = {}) {
  dataDir ||= fs.mkdtempSync(path.join(os.tmpdir(), 'grdc-test-'));
  const cfg = { ...config, host: '127.0.0.1', port: 0, dataDir, publicPreview: false, secureCookies: false, trustProxy: false, ...overrides };
  const file = onDisk ? path.join(dataDir, 'grdc.sqlite') : ':memory:';
  const running = await start(cfg, file, { prepare: seeded ? (db) => seed(db, cfg, { log: () => {} }) : null });
  const base = `http://127.0.0.1:${running.address.port}`;
  if (!overrides.siteUrl) cfg.siteUrl = base;
  for (const u of users) running.auth.insertUser({ name: u.role, locales: [], uiLang: 'en', password: PASSWORD, ...u });
  return {
    ...running, cfg, base, dataDir, file,
    halt: () => running.stop(),
    async stop() {
      await running.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

// A browser reduced to what the tests need: cookies, the CSRF header, JSON in and out.
export function client(base) {
  const jar = new Map();
  let csrf = null;
  const call = async (method, url, body, { headers = {}, raw = false, redirect = 'manual' } = {}) => {
    const h = { ...headers };
    if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (csrf && method !== 'GET' && !('X-CSRF-Token' in h)) h['X-CSRF-Token'] = csrf;
    let payload;
    if (body !== undefined && !raw) { h['Content-Type'] ??= 'application/json'; payload = JSON.stringify(body); }
    if (raw) payload = body;
    const res = await fetch(base + url, { method, headers: h, body: payload, redirect });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const at = pair.indexOf('=');
      const [k, v] = [pair.slice(0, at), pair.slice(at + 1)];
      if (v === '' || /Max-Age=0/i.test(line)) jar.delete(k); else jar.set(k, v);
    }
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, text, data, setCookie: res.headers.getSetCookie() };
  };
  return {
    jar,
    get csrf() { return csrf; },
    set csrf(v) { csrf = v; },
    get: (url, opts) => call('GET', url, undefined, opts),
    post: (url, body = {}, opts) => call('POST', url, body, opts),
    put: (url, body = {}, opts) => call('PUT', url, body, opts),
    del: (url, opts) => call('DELETE', url, undefined, opts),
    call,
    async login(email, password = PASSWORD) {
      const res = await call('POST', '/api/admin/login', { email, password });
      if (res.status === 200) csrf = res.data.csrf;
      return res;
    },
  };
}

// The hand-built page, served read-only from the design folder, for comparing against.
// edit(name, text) may change a text file on its way out; the folder itself is never written.
export function serveFolder(dir, edit = null) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
  const root = path.resolve(dir);
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const full = path.resolve(root, '.' + (rel === '/' ? '/index.html' : rel));
    if (!full.startsWith(root + path.sep) || full.includes(`${path.sep}project${path.sep}`) || !fs.existsSync(full) || !fs.statSync(full).isFile()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    if (edit && /\.(js|html|css)$/.test(full)) { res.end(edit(path.basename(full), fs.readFileSync(full, 'utf8'))); return; }
    fs.createReadStream(full).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    base: `http://127.0.0.1:${server.address().port}`,
    stop: () => new Promise((done) => server.close(done)),
  })));
}

// Read a PNG (8-bit RGB or RGBA, as Chrome writes screenshots) into raw pixels.
export function decodePng(buf) {
  let at = 8;
  let width = 0, height = 0, channels = 0;
  const idat = [];
  while (at < buf.length) {
    const len = buf.readUInt32BE(at);
    const type = buf.toString('latin1', at + 4, at + 8);
    const body = buf.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[12] !== 0) throw new Error('unsupported PNG');
      channels = { 2: 3, 6: 4 }[body[9]];
      if (!channels) throw new Error('unsupported PNG colour type');
    } else if (type === 'IDAT') idat.push(body);
    at += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[row + x - channels] : 0;
      const b = y ? out[row - stride + x] : 0;
      const c = y && x >= channels ? out[row - stride + x - channels] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[row + x] = v & 255;
    }
  }
  return { width, height, channels, data: out };
}

// How many pixels differ between two screenshots, and where.
export function diffPixels(a, b, tolerance = 2) {
  if (a.width !== b.width || a.height !== b.height) return { sameSize: false, a: `${a.width}x${a.height}`, b: `${b.width}x${b.height}` };
  let count = 0, top = Infinity, bottom = -1, left = Infinity, right = -1;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      const i = (y * a.width + x) * a.channels;
      const j = (y * b.width + x) * b.channels;
      if (Math.abs(a.data[i] - b.data[j]) > tolerance || Math.abs(a.data[i + 1] - b.data[j + 1]) > tolerance || Math.abs(a.data[i + 2] - b.data[j + 2]) > tolerance) {
        count++;
        if (y < top) top = y; if (y > bottom) bottom = y; if (x < left) left = x; if (x > right) right = x;
      }
    }
  }
  return { sameSize: true, count, total: a.width * a.height, box: count ? { left, top, right, bottom } : null };
}

// ------------------------------------------------------------ made-up images
// Small files of each accepted type, built here so that no real photo is needed by the tests.

export function png(w, h, [r, g, b] = [23, 36, 32]) {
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

// Only the first bytes of a PNG, claiming a size: what a file that lies about itself looks like.
export function pngHeader(w, h) {
  const b = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(b);
  b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
}

// The frame of a JPEG with its size header (no picture data; enough for a server that reads sizes, not for a browser).
export function jpeg(w, h, salt = 0) {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]);
  const com = Buffer.from([0xff, 0xfe, 0x00, 0x04, salt >> 8, salt & 255]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, com, sof, Buffer.from([0xff, 0xd9])]);
}

export function webp(w, h) {
  const b = Buffer.alloc(30);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(22, 4); b.write('WEBP', 8, 'latin1'); b.write('VP8X', 12, 'latin1'); b.writeUInt32LE(10, 16);
  b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3);
  return b;
}

export const gif = () => Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.from([10, 0, 10, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255, 0x3b])]);

// Send a file the way the admin does: the bytes are the request body.
export const upload = (c, buf, name = 'photo.png', type = 'image/png') =>
  c.call('POST', `/api/admin/media?filename=${encodeURIComponent(name)}`, buf, { raw: true, headers: { 'Content-Type': type } });
