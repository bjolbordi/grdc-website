// The admin API. Every route needs a staff session; every write also needs
// the session's CSRF token. What a person may do is decided in the content
// service and in core/access.js, never here.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { collections, globals, sidebar, BASES, routes } from '../schema/schema.js';
import { ROLES } from '../config.js';
import { nowIso, newId } from '../db/db.js';
import * as access from '../core/access.js';
import { defaultStrings } from '../core/strings.js';
import { HttpError } from './content.js';
import { Reply } from './http.js';

// ------------------------------------------------------------ image sniffing

function jpegSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; }
    if ((marker >= 0xc0 && marker <= 0xcf) && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    i += 2 + b.readUInt16BE(i + 2);
  }
  return {};
}

function webpSize(b) {
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X' && b.length >= 30) return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (kind === 'VP8 ' && b.length >= 30) return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L' && b.length >= 25) {
    const n = b.readUInt32LE(21);
    return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 };
  }
  return {};
}

// The file's real type, read from its first bytes. The name and the browser's claim are ignored.
// Photos only: JPEG, PNG and WebP. SVG (a document that can carry script) and GIF are refused.
export function sniffImage(b) {
  if (b.length >= 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg', ...jpegSize(b) };
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return { ext: 'png', mime: 'image/png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length >= 16 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp', ...webpSize(b) };
  return null;
}

// An upload is kept only when it is one of the accepted photo types, its size can be read,
// and it is not so large in pixels that opening it would exhaust a browser.
export function checkImage(buf, cfg) {
  if (!buf.length) return { error: 'required' };
  const info = sniffImage(buf);
  if (!info) return { error: 'unsupportedFile' };
  if (!(info.width > 0) || !(info.height > 0)) return { error: 'unreadableImage' };
  if (info.width * info.height > cfg.maxImagePixels || info.width > 12000 || info.height > 12000) return { error: 'imageTooLarge' };
  return { info };
}

// ------------------------------------------------------------------- routes

export function registerAdmin(app) {
  const { content, auth, cfg, pub } = app;
  const A = (method, p, fn) => app.on(method, '/api/admin' + p, fn, { auth: true });
  const cookie = (token, maxAge) =>
    `grdc_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${cfg.secureCookies ? '; Secure' : ''}`;
  const publicConfig = () => ({
    locales: cfg.locales, defaultLocale: cfg.defaultLocale, timezone: cfg.timezone, siteUrl: cfg.siteUrl,
    minPasswordLength: cfg.minPasswordLength, maxUploadBytes: cfg.maxUploadBytes, publicPreview: cfg.publicPreview,
  });

  // ---- session

  app.on('GET', '/api/admin/session', (ctx) => {
    ctx.res.setHeader('Cache-Control', 'no-store');
    return { needsSetup: auth.userCount() === 0, user: ctx.user, csrf: ctx.session?.csrf || null, config: publicConfig() };
  }, { session: true });

  const signIn = (ctx, email, password) => {
    const s = auth.login(email, password);
    ctx.res.setHeader('Set-Cookie', cookie(s.token, cfg.sessionHours * 3600));
    ctx.res.setHeader('Cache-Control', 'no-store');
    return { user: s.user, csrf: s.csrf, config: publicConfig() };
  };

  app.on('POST', '/api/admin/setup', async (ctx) => {
    if (!app.allow(`setup:${ctx.ip}`, 10, 600000)) throw new HttpError(429, 'tooManyRequests');
    const body = await ctx.json();
    auth.setup(body);
    return signIn(ctx, body.email, body.password);
  }, { sameOrigin: true });

  app.on('POST', '/api/admin/login', async (ctx) => {
    if (!app.allow(`login:${ctx.ip}`, 20, 600000)) throw new HttpError(429, 'tooManyRequests');
    const body = await ctx.json();
    return signIn(ctx, body.email, body.password);
  }, { sameOrigin: true });

  A('POST', '/logout', (ctx) => {
    auth.logout(ctx.token);
    ctx.res.setHeader('Set-Cookie', cookie('', 0));
    return { ok: true };
  });

  // ---- what the admin needs to draw itself

  A('GET', '/schema', (ctx) => {
    const settings = content.settings();
    const u = ctx.user;
    return {
      collections, globals, sidebar, bases: BASES, roles: ROLES, config: { ...publicConfig(), siteName: content.getGlobal('seo').siteName || 'GRDC' },
      routes: Object.fromEntries(Object.entries(routes).map(([k, fn]) => [k, fn('{locale}', '{slug}')])),
      defaultStrings,
      permissions: {
        collections: Object.fromEntries(Object.values(collections).map((d) => [d.slug, access.permissionsFor(u, d, settings)])),
        globals: Object.fromEntries(Object.values(globals).map((d) => [d.slug, { update: access.canUpdate(u, d), fullWrite: access.writeRoles(d).includes(u.role) }])),
        users: ['owner', 'admin'].includes(u.role),
        audit: access.canViewAudit(u),
        strings: ['owner', 'admin', 'editor', 'translator'].includes(u.role),
        stringsFull: ['owner', 'admin', 'editor'].includes(u.role),
        manageRoles: ROLES.filter((r) => access.canManageUser(u, r)),
      },
    };
  });

  A('GET', '/dashboard', () => ({ ...content.dashboard(), site: pub.status() }));
  A('GET', '/search', (ctx) => ({ items: content.quickFind(ctx.query.q || '', 12) }));

  // ---- collections

  const listArgs = (q) => ({
    q: q.q || '', sort: q.sort || null, page: q.page, limit: q.limit, trashed: q.trashed === '1', locale: q.locale || null,
    filters: Object.fromEntries(Object.entries(q).filter(([k]) => k.startsWith('f.')).map(([k, v]) => [k.slice(2), v])),
  });

  A('GET', '/c/:collection', (ctx) => content.list(ctx.params.collection, listArgs(ctx.query)));
  A('POST', '/c/:collection', async (ctx) => {
    const body = await ctx.json();
    return content.create(ctx.params.collection, body.data || {}, ctx.user);
  });
  A('POST', '/c/:collection/bulk', async (ctx) => {
    const body = await ctx.json();
    return content.bulk(ctx.params.collection, body.ids, body.action, ctx.user);
  });
  A('GET', '/c/:collection/:id', (ctx) => content.get(ctx.params.collection, ctx.params.id, ctx.user));
  A('PUT', '/c/:collection/:id', async (ctx) => {
    const body = await ctx.json();
    return content.save(ctx.params.collection, ctx.params.id, body.data || {}, ctx.user, { baseUpdatedAt: body.baseUpdatedAt || null, reviewed: body.reviewed || null });
  });
  // What still stands between this record and the site, without changing anything.
  A('GET', '/c/:collection/:id/check', (ctx) => {
    const def = content.def(ctx.params.collection);
    const doc = content.get(ctx.params.collection, ctx.params.id, ctx.user);
    const errors = content.validate(def, doc.data, 'publish');
    return { errors: errors.filter((e) => e.level !== 'warning' && e.level !== 'info'), warnings: errors.filter((e) => e.level === 'warning') };
  });
  A('GET', '/c/:collection/:id/references', (ctx) => {
    content.def(ctx.params.collection);
    return { items: content.references(ctx.params.id) };
  });
  A('GET', '/c/:collection/:id/versions', (ctx) => {
    content.def(ctx.params.collection);
    return { items: content.versions(`${ctx.params.collection}:${ctx.params.id}`) };
  });
  A('GET', '/c/:collection/:id/versions/:vid', (ctx) => {
    content.def(ctx.params.collection);
    return content.version(`${ctx.params.collection}:${ctx.params.id}`, ctx.params.vid);
  });
  A('POST', '/c/:collection/:id/versions/:vid/restore', (ctx) => content.restoreVersion(ctx.params.collection, ctx.params.id, ctx.params.vid, ctx.user));
  A('GET', '/c/:collection/:id/history', (ctx) => {
    content.def(ctx.params.collection);
    return { items: content.db.prepare('SELECT at, user_name AS userName, action, detail FROM audit WHERE target = ? ORDER BY id DESC LIMIT 50')
      .all(`${ctx.params.collection}:${ctx.params.id}`).map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null })) };
  });
  A('POST', '/c/:collection/:id/:action', async (ctx) => {
    const { collection, id, action } = ctx.params;
    if (['publish', 'unpublish', 'trash', 'restore', 'destroy', 'duplicate'].includes(action)) return content[action](collection, id, ctx.user);
    if (action === 'schedule') {
      const body = await ctx.json();
      return content.schedule(collection, id, body.at ?? null, ctx.user);
    }
    throw new HttpError(404, 'notFound');
  });

  // ---- globals, strings, translations

  A('GET', '/g/:key', (ctx) => content.getGlobalFull(ctx.params.key, ctx.user));
  A('PUT', '/g/:key', async (ctx) => {
    const body = await ctx.json();
    return content.saveGlobal(ctx.params.key, body.data || {}, ctx.user, { baseUpdatedAt: body.baseUpdatedAt || null, reviewed: body.reviewed || null });
  });
  A('GET', '/g/:key/versions', (ctx) => {
    content.globalDef(ctx.params.key);
    return { items: content.versions(`global:${ctx.params.key}`) };
  });
  A('GET', '/strings', () => ({ defaults: defaultStrings, overrides: content.getStrings() }));
  A('PUT', '/strings', async (ctx) => {
    const body = await ctx.json();
    return { defaults: defaultStrings, overrides: content.saveStrings(body.strings || {}, ctx.user) };
  });
  A('GET', '/translations', (ctx) => content.translationMatrix(ctx.query));

  // ---- media upload: one file per request, sent as the request body

  const uploadsDir = path.join(cfg.dataDir, 'uploads');
  const fail = (code, extra = {}) => { throw new HttpError(422, 'invalid', { errors: [{ path: 'file', code, ...extra }] }); };
  // The file name is the hash of the content, so nothing a person types ever becomes a path.
  const store = (buf, info, suffix = '') => {
    const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 20);
    const filename = `${hash}${suffix}.${info.ext}`;
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(uploadsDir, filename), buf, { flag: 'w', mode: 0o644 });
    return filename;
  };

  A('POST', '/media', async (ctx) => {
    const def = collections.media;
    if (!access.canCreate(ctx.user, def)) throw new HttpError(403, 'forbidden');
    if (!app.allow(`upload:${ctx.user.id}`, 120, 600000)) throw new HttpError(429, 'tooManyRequests');
    const buf = await ctx.raw(cfg.maxUploadBytes);
    const { info, error } = checkImage(buf, cfg);
    if (error) fail(error);
    const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 20);
    const filename = `${hash}.${info.ext}`;
    const existing = content.db.prepare("SELECT id FROM docs WHERE collection = 'media' AND json_extract(data, '$.filename') = ? AND deleted_at IS NULL").get(filename);
    if (existing) return { ...content.get('media', existing.id, ctx.user), duplicate: true };
    store(buf, info);
    const original = String(ctx.query.filename || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/[^\p{L}\p{N} .()]/gu, '').trim().slice(0, 120);
    const doc = content.create('media', {
      filename, url: `/media/${filename}`, mime: info.mime, size: buf.length,
      width: info.width, height: info.height, alt: {}, credit: '', decorative: false, rightsCleared: false,
    }, ctx.user, { system: true });
    content.audit(ctx.user, 'upload', `media:${doc.id}`, original || filename);
    return { ...content.get('media', doc.id, ctx.user), originalName: original };
  });

  // A smaller copy of an uploaded photo for phones. The admin makes it in the browser and sends it
  // here; it is checked like any upload and must be narrower than the photo it belongs to.
  A('POST', '/media/:id/small', async (ctx) => {
    const def = collections.media;
    if (!access.canCreate(ctx.user, def)) throw new HttpError(403, 'forbidden');
    const row = content.row('media', ctx.params.id);
    if (!row || row.deleted_at) throw new HttpError(404, 'notFound');
    const cur = JSON.parse(row.data);
    if (!/^\/media\/[\w.-]+$/.test(cur.url || '')) fail('notAnUpload');
    const buf = await ctx.raw(Math.min(cfg.maxUploadBytes, 3 * 1024 * 1024));
    const { info, error } = checkImage(buf, cfg);
    if (error) fail(error);
    if (!['jpg', 'webp'].includes(info.ext)) fail('unsupportedFile');
    if (info.width < 320 || info.width > 1600 || (cur.width && info.width >= cur.width)) fail('smallVersionSize');
    const ratio = cur.width && cur.height ? Math.abs(info.width / info.height - cur.width / cur.height) : 0;
    if (ratio > 0.02) fail('smallVersionShape');
    const old = /^\/media\/([\w.-]+)$/.exec(cur.smallUrl || '')?.[1];
    const filename = store(buf, info, '-s');
    if (old && old !== filename) fs.rmSync(path.join(uploadsDir, old), { force: true });
    return content.setReadOnly('media', ctx.params.id, { smallUrl: `/media/${filename}`, smallWidth: info.width }, ctx.user);
  });

  // ---- staff accounts

  A('GET', '/users', (ctx) => ({ items: auth.listUsers(ctx.user) }));
  A('POST', '/users', async (ctx) => auth.createUser(ctx.user, await ctx.json()));
  A('PUT', '/users/:id', async (ctx) => {
    if (ctx.params.id === ctx.user.id) throw new HttpError(403, 'cannotChangeSelf');
    return auth.updateUser(ctx.user, ctx.params.id, await ctx.json());
  });
  A('POST', '/users/:id/password', async (ctx) => {
    if (ctx.params.id === ctx.user.id) throw new HttpError(403, 'cannotChangeSelf');
    const body = await ctx.json();
    const out = auth.setPassword(ctx.user, ctx.params.id, body.password);
    auth.revokeSessions(ctx.params.id);
    content.audit(ctx.user, 'userPassword', `user:${ctx.params.id}`, '');
    return out;
  });
  A('PUT', '/me', async (ctx) => {
    const body = await ctx.json();
    return auth.updateUser(ctx.user, ctx.user.id, { name: body.name, uiLang: body.uiLang });
  });
  A('POST', '/me/password', async (ctx) => {
    const body = await ctx.json();
    const out = auth.setPassword(ctx.user, ctx.user.id, body.password, { current: body.current });
    auth.revokeSessions(ctx.user.id, ctx.token);
    content.audit(ctx.user, 'ownPassword', `user:${ctx.user.id}`, '');
    return out;
  });

  // ---- saved list views

  A('GET', '/views', (ctx) => ({
    items: content.db.prepare('SELECT id, collection, name, query, shared, user_id AS userId FROM views WHERE collection = ? AND (user_id = ? OR shared = 1) ORDER BY shared DESC, name')
      .all(String(ctx.query.collection || ''), ctx.user.id).map((v) => ({ ...v, query: JSON.parse(v.query), shared: !!v.shared, mine: v.userId === ctx.user.id })),
  }));
  A('POST', '/views', async (ctx) => {
    const body = await ctx.json();
    content.def(body.collection);
    const name = String(body.name || '').trim().slice(0, 60);
    if (!name) throw new HttpError(422, 'invalid', { errors: [{ path: 'name', code: 'required' }] });
    const query = JSON.stringify(body.query && typeof body.query === 'object' ? body.query : {});
    if (query.length > 4000) throw new HttpError(422, 'invalid', { errors: [{ path: 'query', code: 'tooLong' }] });
    const shared = body.shared === true && ['owner', 'admin'].includes(ctx.user.role);
    const id = newId('vw');
    content.db.prepare('INSERT INTO views (id, user_id, collection, name, query, shared, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, ctx.user.id, body.collection, name, query, shared ? 1 : 0, nowIso());
    return { id, name, shared };
  });
  A('DELETE', '/views/:id', (ctx) => {
    const v = content.db.prepare('SELECT * FROM views WHERE id = ?').get(ctx.params.id);
    if (!v) throw new HttpError(404, 'notFound');
    if (v.user_id !== ctx.user.id && !['owner', 'admin'].includes(ctx.user.role)) throw new HttpError(403, 'forbidden');
    content.db.prepare('DELETE FROM views WHERE id = ?').run(ctx.params.id);
    return { ok: true };
  });

  // ---- audit trail

  A('GET', '/audit', (ctx) => {
    if (!access.canViewAudit(ctx.user)) throw new HttpError(403, 'forbidden');
    const where = [];
    const params = [];
    if (ctx.query.action) { where.push('action = ?'); params.push(ctx.query.action); }
    if (ctx.query.user) { where.push('user_name = ?'); params.push(ctx.query.user); }
    if (ctx.query.q) { where.push("(title LIKE ? ESCAPE '\\' OR target LIKE ? ESCAPE '\\')"); const like = `%${String(ctx.query.q).replace(/[\\%_]/g, '\\$&')}%`; params.push(like, like); }
    const sql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
    const limit = Math.min(Number(ctx.query.limit) || 50, 200);
    const page = Math.max(Number(ctx.query.page) || 1, 1);
    return {
      total: content.db.prepare(`SELECT COUNT(*) AS n FROM audit${sql}`).get(...params).n, page, limit,
      items: content.db.prepare(`SELECT id, at, user_name AS userName, action, target, title, detail FROM audit${sql} ORDER BY id DESC LIMIT ? OFFSET ?`)
        .all(...params, limit, (page - 1) * limit).map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null })),
      actions: content.db.prepare('SELECT DISTINCT action FROM audit ORDER BY action').all().map((r) => r.action),
      users: content.db.prepare('SELECT DISTINCT user_name AS n FROM audit WHERE user_name IS NOT NULL ORDER BY n').all().map((r) => r.n),
    };
  });

  // ---- what the public page would receive, for the person editing

  A('GET', '/preview/site', () => pub.payload(true));
  A('GET', '/seo', (ctx) => pub.seoFor(pub.locale(ctx.query.locale)));
  A('GET', '/sitemap', () => ({ entries: pub.sitemapEntries(), robots: pub.robots(), status: pub.status() }));
  A('GET', '/export', (ctx) => {
    if (!['owner', 'admin'].includes(ctx.user.role)) throw new HttpError(403, 'forbidden');
    const docs = content.db.prepare('SELECT id, collection, status, data, published, created_at, updated_at, published_at, deleted_at FROM docs ORDER BY collection, id').all()
      .map((r) => ({ ...r, data: JSON.parse(r.data), published: r.published ? JSON.parse(r.published) : null }));
    const globs = content.db.prepare('SELECT key, data, updated_at FROM globals').all().map((r) => ({ ...r, data: JSON.parse(r.data) }));
    content.audit(ctx.user, 'export', 'all', '');
    return new Reply(200, JSON.stringify({ exportedAt: nowIso(), docs, globals: globs }, null, 1), {
      'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="grdc-${content.today()}.json"`,
    });
  });
}
