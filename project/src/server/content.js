// The content service: every write to a record goes through here, so the rules
// (permissions, validation, translation bookkeeping, search index, versions,
// audit trail) are applied in one place.

import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { collections, globals, routes } from '../schema/schema.js';
import { nowIso, newId, itemId, tx, getMeta, setMeta } from '../db/db.js';
import {
  normalize, validateFields, diffLeaves, translationStatus, updateTr, availableLocales, titleOf,
  displayName, relationRefs, getPath, isBlank,
} from '../core/fields.js';
import { rules, transforms, passesPublicGate, attentionFor, zonedDate } from '../core/rules.js';
import { searchKeys, ftsQuery, slugify, sortKey, isValidSlug, isReservedSlug } from '../core/translit.js';
import * as access from '../core/access.js';
import { defaultStrings } from '../core/strings.js';

export class HttpError extends Error {
  constructor(status, code, extra = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const SYSTEM = { id: 'system', name: 'system', role: 'owner', active: true, locales: [] };

const blocking = (errors) => errors.filter((e) => e.level !== 'warning' && e.level !== 'info');

export class Content {
  constructor(db, cfg = config) {
    this.db = db;
    this.cfg = cfg;
    this.i18n = { locales: cfg.locales, defaultLocale: cfg.defaultLocale };
    this.sortCols = cfg.locales.map((l) => `sort_${l}`);
    this._settings = null;
  }

  today() {
    return zonedDate(new Date(), this.cfg.timezone);
  }

  // The name comes from the address, so only the schema's own entries count (not "constructor" or "__proto__").
  def(collection) {
    const d = Object.hasOwn(collections, collection) ? collections[collection] : null;
    if (!d) throw new HttpError(404, 'unknownCollection');
    return d;
  }

  audit(user, action, target, title = '', detail = null) {
    this.db.prepare('INSERT INTO audit (at, user_id, user_name, action, target, title, detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(nowIso(), user?.id ?? null, user?.name ?? null, action, target ?? null, title ?? '', detail ? JSON.stringify(detail) : null);
  }

  bumpRevision() {
    setMeta(this.db, 'revision', Number(getMeta(this.db, 'revision', '0')) + 1);
  }

  revision() {
    return Number(getMeta(this.db, 'revision', '0'));
  }

  // ---------------------------------------------------------------- globals

  globalDef(key) {
    const d = Object.hasOwn(globals, key) ? globals[key] : null;
    if (!d) throw new HttpError(404, 'unknownGlobal');
    return d;
  }

  getGlobal(key) {
    const def = this.globalDef(key);
    const row = this.db.prepare('SELECT data FROM globals WHERE key = ?').get(key);
    return normalize(def.fields, row ? JSON.parse(row.data) : {}, itemId, this.cfg.locales);
  }

  settings() {
    if (!this._settings) this._settings = this.getGlobal('settings');
    return this._settings;
  }

  getGlobalFull(key, user) {
    const def = this.globalDef(key);
    const row = this.db.prepare('SELECT * FROM globals WHERE key = ?').get(key);
    const data = this.getGlobal(key);
    const tr = row ? JSON.parse(row.tr) : {};
    return {
      key, data,
      updatedAt: row?.updated_at ?? null,
      updatedBy: row?.updated_by ?? null,
      translation: translationStatus(def.fields, data, tr, this.i18n),
      warnings: this.validateGlobal(def, key, data).filter((e) => e.level === 'warning'),
      permissions: { update: access.canUpdate(user, def), fullWrite: access.writeRoles(def).includes(user.role) },
      refs: this.refTitles(relationRefs(def.fields, data).flatMap((r) => r.ids)),
    };
  }

  validateGlobal(def, key, data) {
    const errors = validateFields({ ...def, drafts: false }, data, { mode: 'publish', ...this.i18n });
    if (rules[key]) errors.push(...rules[key](data, this.ruleCtx('publish')));
    this.checkRefs(def, data, errors);
    return errors;
  }

  saveGlobal(key, input, user, { baseUpdatedAt = null, reviewed = null } = {}) {
    const def = this.globalDef(key);
    if (!access.canUpdate(user, def)) throw new HttpError(403, 'forbidden');
    return tx(this.db, () => {
      const row = this.db.prepare('SELECT * FROM globals WHERE key = ?').get(key);
      if (baseUpdatedAt && row && row.updated_at !== baseUpdatedAt) throw new HttpError(409, 'conflict', { updatedAt: row.updated_at, updatedBy: row.updated_by });
      const prev = this.getGlobal(key);
      const next = normalize(def.fields, input, itemId, this.cfg.locales);
      transforms[key]?.(next);
      const changes = diffLeaves(def.fields, prev, next);
      const denied = access.deniedChanges(user, def, changes, this.i18n);
      if (denied.length) throw new HttpError(403, 'fieldForbidden', { denied });
      const errors = blocking(this.validateGlobal(def, key, next));
      if (errors.length) throw new HttpError(422, 'invalid', { errors });
      const tr = updateTr(def.fields, prev, next, row ? JSON.parse(row.tr) : {}, this.i18n, reviewed);
      const now = nowIso();
      this.db.prepare(`INSERT INTO globals (key, data, tr, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (key) DO UPDATE SET data = excluded.data, tr = excluded.tr, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
        .run(key, JSON.stringify(next), JSON.stringify(tr), now, user.name);
      this.addVersion(`global:${key}`, 'save', key, next, user);
      this.audit(user, 'update', `global:${key}`, def.label[this.cfg.defaultLocale], { changed: changes.map((c) => c.path + (c.locale ? `.${c.locale}` : '')).slice(0, 30) });
      this.bumpRevision();
      if (key === 'settings') {
        this._settings = null;
        this.reindex();
      }
      return this.getGlobalFull(key, user);
    });
  }

  // Staff wording for the visitor site: only what differs from the defaults is stored.
  getStrings() {
    const row = this.db.prepare("SELECT data FROM globals WHERE key = 'strings'").get();
    return row ? JSON.parse(row.data) : {};
  }

  saveStrings(input, user) {
    const full = ['owner', 'admin', 'editor'].includes(user.role);
    if (!full && user.role !== 'translator') throw new HttpError(403, 'forbidden');
    const prev = this.getStrings();
    const next = {};
    const errors = [];
    for (const [key, value] of Object.entries(input || {})) {
      if (!Object.hasOwn(defaultStrings, key) || !value || typeof value !== 'object') continue;
      for (const loc of this.cfg.locales) {
        const text = typeof value[loc] === 'string' ? value[loc] : '';
        if ([...text].length > 500) errors.push({ path: key, locale: loc, code: 'tooLong', max: 500 });
        if (/[<>]/.test(text)) errors.push({ path: key, locale: loc, code: 'noMarkup' });
        const before = prev[key]?.[loc] ?? defaultStrings[key]?.[loc] ?? '';
        if (text === before) continue;
        if (!full && (loc === this.cfg.defaultLocale || !(user.locales || []).includes(loc))) {
          throw new HttpError(403, 'fieldForbidden', { denied: [{ path: key, locale: loc, code: 'translatorOnlyTranslations' }] });
        }
      }
      const differs = this.cfg.locales.some((loc) => (value[loc] ?? '') !== (defaultStrings[key]?.[loc] ?? ''));
      if (differs) next[key] = Object.fromEntries(this.cfg.locales.map((loc) => [loc, typeof value[loc] === 'string' ? value[loc] : '']));
    }
    if (errors.length) throw new HttpError(422, 'invalid', { errors });
    const now = nowIso();
    this.db.prepare(`INSERT INTO globals (key, data, tr, updated_at, updated_by) VALUES ('strings', ?, '{}', ?, ?)
      ON CONFLICT (key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
      .run(JSON.stringify(next), now, user.name);
    this.addVersion('global:strings', 'save', 'strings', next, user);
    this.audit(user, 'update', 'global:strings', 'strings');
    this.bumpRevision();
    return next;
  }

  // ------------------------------------------------------------------- docs

  row(collection, id) {
    return this.db.prepare('SELECT * FROM docs WHERE id = ? AND collection = ?').get(id, collection);
  }

  toDoc(row) {
    return {
      id: row.id, collection: row.collection, slug: row.slug, title: row.title,
      status: row.status, dirty: !!row.dirty, isPublic: !!row.is_public,
      data: JSON.parse(row.data), published: row.published ? JSON.parse(row.published) : null,
      tr: JSON.parse(row.tr), trState: JSON.parse(row.tr_state), attention: row.attention,
      publishAt: row.publish_at, createdAt: row.created_at, updatedAt: row.updated_at,
      publishedAt: row.published_at, deletedAt: row.deleted_at, createdBy: row.created_by, updatedBy: row.updated_by,
    };
  }

  dataOf(collection, id) {
    const row = this.db.prepare('SELECT data FROM docs WHERE id = ? AND collection = ? AND deleted_at IS NULL').get(id, collection);
    return row ? JSON.parse(row.data) : null;
  }

  ruleCtx(mode) {
    return {
      mode, settings: this.settings(), today: this.today(), ...this.i18n,
      get: (c, id) => this.dataOf(c, id),
      findRedirect: (from) => {
        const r = this.db.prepare("SELECT data FROM docs WHERE collection = 'redirects' AND slug = ? AND deleted_at IS NULL").get(from);
        return r ? JSON.parse(r.data) : null;
      },
    };
  }

  validate(def, data, mode) {
    const errors = validateFields(def, data, { mode, ...this.i18n });
    if (rules[def.slug]) errors.push(...rules[def.slug](data, this.ruleCtx(mode)));
    this.checkRefs(def, data, errors);
    return errors;
  }

  checkRefs(def, data, errors) {
    const stmt = this.db.prepare('SELECT 1 FROM docs WHERE id = ? AND collection = ? AND deleted_at IS NULL');
    for (const ref of relationRefs(def.fields, data)) {
      if (ref.ids.some((id) => !stmt.get(id, ref.relationTo))) errors.push({ path: ref.path, code: 'missingReference' });
    }
  }

  slugTaken(collection, slug, excludeId) {
    return !!this.db.prepare('SELECT 1 FROM docs WHERE collection = ? AND slug = ? AND deleted_at IS NULL AND id != ?').get(collection, slug, excludeId ?? '');
  }

  uniqueSlug(collection, base, excludeId) {
    const scope = collections[collection]?.fields.find((f) => f.type === 'slug')?.reserved;
    let slug = base;
    let n = 1;
    while (isReservedSlug(slug, scope) || this.slugTaken(collection, slug, excludeId)) slug = `${base}-${++n}`;
    return slug;
  }

  // The value kept in the indexed, unique `slug` column: the slug field, or the field marked unique.
  slugColumn(def, data) {
    if (def.fields.some((f) => f.type === 'slug')) return data.slug || null;
    const u = def.fields.find((f) => f.unique);
    return u ? data[u.name] || null : null;
  }

  prepareSlug(def, data, id, errors) {
    if (def.fields.some((f) => f.type === 'slug')) {
      if (isBlank(data.slug)) {
        const src = def.slugFrom ? data[def.slugFrom] : null;
        const text = src && typeof src === 'object'
          ? src.en || src[this.cfg.defaultLocale] || Object.values(src).find(Boolean) || ''
          : src || '';
        const base = slugify(text);
        if (base) data.slug = this.uniqueSlug(def.slug, base, id);
      } else if (isValidSlug(data.slug) && this.slugTaken(def.slug, data.slug, id)) {
        errors.push({ path: 'slug', code: 'slugTaken' });
      }
      return;
    }
    const u = def.fields.find((f) => f.unique);
    if (u && !isBlank(data[u.name]) && this.slugTaken(def.slug, data[u.name], id)) errors.push({ path: u.name, code: 'notUnique' });
  }

  derive(def, data, published, tr) {
    const title = titleOf(def, data, this.i18n).slice(0, 300);
    const sorts = this.cfg.locales.map((loc) => sortKey(loc, displayName(def, data, loc, this.i18n) || title).slice(0, 200));
    const settings = this.settings();
    const isPublic = published != null && def.public && passesPublicGate(def.slug, published, settings) ? 1 : 0;
    const status = translationStatus(def.fields, data, tr, this.i18n);
    const trState = Object.fromEntries(Object.entries(status).map(([loc, s]) => [loc, s.state]));
    const attention = attentionFor(def.slug, data, { settings, today: this.today(), defaultLocale: this.cfg.defaultLocale }).length;
    return { title, sorts, isPublic, trState, attention };
  }

  writeSearch(def, id, data, published, isPublic, title) {
    this.db.prepare('DELETE FROM search WHERE ref = ?').run(id);
    const collect = (source) => {
      const texts = [];
      for (const p of def.search || []) {
        const v = getPath(source, p);
        if (Array.isArray(v)) texts.push(...v);
        else if (v && typeof v === 'object') texts.push(...Object.values(v));
        else if (v) texts.push(v);
      }
      return texts;
    };
    const insert = this.db.prepare('INSERT INTO search (ref, collection, scope, title, keys) VALUES (?, ?, ?, ?, ?)');
    insert.run(id, def.slug, 'admin', title, searchKeys([...collect(data), data.slug || '']));
    if (!isPublic || !published) return;
    for (const loc of availableLocales(def, published, this.i18n)) {
      const shown = displayName(def, published, loc, this.i18n);
      const texts = [shown, ...collect(published)];
      insert.run(id, def.slug, loc, shown, searchKeys(texts));
    }
  }

  // Write one record with everything derived from it.
  persist(def, s, isNew) {
    const d = this.derive(def, s.data, s.published, s.tr);
    const common = [
      this.slugColumn(def, s.data), d.title, s.status, s.dirty ? 1 : 0, d.isPublic,
      JSON.stringify(s.data), s.published ? JSON.stringify(s.published) : null,
      JSON.stringify(s.tr), JSON.stringify(d.trState), d.attention, s.publishAt ?? null,
    ];
    if (isNew) {
      this.db.prepare(`INSERT INTO docs (id, collection, slug, title, status, dirty, is_public, data, published, tr, tr_state, attention, publish_at,
        created_at, updated_at, published_at, deleted_at, created_by, updated_by, ${this.sortCols.join(', ')})
        VALUES (?, ?, ${Array(common.length + 6 + this.sortCols.length).fill('?').join(', ')})`)
        .run(s.id, def.slug, ...common, s.createdAt, s.updatedAt, s.publishedAt ?? null, s.deletedAt ?? null, s.createdBy ?? null, s.updatedBy ?? null, ...d.sorts);
    } else {
      this.db.prepare(`UPDATE docs SET slug = ?, title = ?, status = ?, dirty = ?, is_public = ?, data = ?, published = ?, tr = ?, tr_state = ?, attention = ?, publish_at = ?,
        updated_at = ?, published_at = ?, deleted_at = ?, updated_by = ?, ${this.sortCols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`)
        .run(...common, s.updatedAt, s.publishedAt ?? null, s.deletedAt ?? null, s.updatedBy ?? null, ...d.sorts, s.id);
    }
    if (s.deletedAt) this.db.prepare('DELETE FROM search WHERE ref = ?').run(s.id);
    else this.writeSearch(def, s.id, s.data, s.published, d.isPublic, d.title);
    return d;
  }

  addVersion(ref, kind, title, data, user) {
    this.db.prepare('INSERT INTO versions (ref, kind, title, data, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)')
      .run(ref, kind, String(title ?? '').slice(0, 300), JSON.stringify(data), nowIso(), user?.name ?? null);
    this.db.prepare('DELETE FROM versions WHERE ref = ? AND id NOT IN (SELECT id FROM versions WHERE ref = ? ORDER BY id DESC LIMIT ?)')
      .run(ref, ref, this.cfg.versionsPerDoc);
  }

  afterWrite() {
    this.bumpRevision();
  }

  get(collection, id, user) {
    const def = this.def(collection);
    const row = this.row(collection, id);
    if (!row) throw new HttpError(404, 'notFound');
    const doc = this.toDoc(row);
    const settings = this.settings();
    return {
      ...doc,
      translation: translationStatus(def.fields, doc.data, doc.tr, this.i18n),
      availableLocales: availableLocales(def, doc.data, this.i18n),
      warnings: this.validate(def, doc.data, 'draft').filter((e) => e.level === 'warning'),
      attentionItems: attentionFor(collection, doc.data, { settings, today: this.today(), defaultLocale: this.cfg.defaultLocale }),
      permissions: user ? access.permissionsFor(user, def, settings) : null,
      refs: this.refTitles(relationRefs(def.fields, doc.data).flatMap((r) => r.ids)),
    };
  }

  refTitles(ids) {
    const out = {};
    const unique = [...new Set(ids)].slice(0, 400);
    if (!unique.length) return out;
    const rows = this.db.prepare(`SELECT id, collection, title, deleted_at, data FROM docs WHERE id IN (${unique.map(() => '?').join(', ')})`).all(...unique);
    for (const r of rows) {
      out[r.id] = { title: r.title, collection: r.collection, deleted: !!r.deleted_at };
      if (r.collection === 'media') {
        const m = JSON.parse(r.data);
        out[r.id].url = m.url;
        out[r.id].alt = m.alt?.[this.cfg.defaultLocale] || '';
      }
    }
    return out;
  }

  create(collection, input, user, { system = false } = {}) {
    const def = this.def(collection);
    if (!system && !access.canCreate(user, def)) throw new HttpError(403, 'forbidden');
    return tx(this.db, () => {
      const id = newId(def.prefix);
      const data = normalize(def.fields, input, itemId, this.cfg.locales);
      transforms[collection]?.(data);
      const errors = [];
      this.prepareSlug(def, data, id, errors);
      if (!system) {
        const blank = normalize(def.fields, {}, itemId, this.cfg.locales);
        const denied = access.deniedChanges(user, def, diffLeaves(def.fields, blank, data), this.i18n);
        if (denied.length) throw new HttpError(403, 'fieldForbidden', { denied });
      }
      errors.push(...this.validate(def, data, def.drafts ? 'draft' : 'publish'));
      if (blocking(errors).length) throw new HttpError(422, 'invalid', { errors: blocking(errors) });
      const now = nowIso();
      const live = !def.drafts;
      this.persist(def, {
        id, data, published: live ? data : null, tr: updateTr(def.fields, null, data, {}, this.i18n),
        status: live ? 'published' : 'draft', dirty: false, createdAt: now, updatedAt: now,
        publishedAt: live ? now : null, createdBy: user.name, updatedBy: user.name,
      }, true);
      this.addVersion(`${collection}:${id}`, 'create', titleOf(def, data, this.i18n), data, user);
      this.audit(user, 'create', `${collection}:${id}`, titleOf(def, data, this.i18n));
      this.afterWrite(def, id, data);
      return this.get(collection, id, system ? null : user);
    });
  }

  save(collection, id, input, user, { baseUpdatedAt = null, reviewed = null } = {}) {
    const def = this.def(collection);
    if (!access.canUpdate(user, def)) throw new HttpError(403, 'forbidden');
    return tx(this.db, () => {
      const row = this.row(collection, id);
      if (!row) throw new HttpError(404, 'notFound');
      if (row.deleted_at) throw new HttpError(409, 'inTrash');
      if (baseUpdatedAt && baseUpdatedAt !== row.updated_at) throw new HttpError(409, 'conflict', { updatedAt: row.updated_at, updatedBy: row.updated_by });
      const cur = this.toDoc(row);
      const next = normalize(def.fields, input, itemId, this.cfg.locales);
      for (const f of def.fields) if (f.readOnly) next[f.name] = cur.data[f.name];
      transforms[collection]?.(next);
      const errors = [];
      this.prepareSlug(def, next, id, errors);
      const changes = diffLeaves(def.fields, cur.data, next);
      const denied = access.deniedChanges(user, def, changes, this.i18n);
      if (denied.length) throw new HttpError(403, 'fieldForbidden', { denied });
      errors.push(...this.validate(def, next, def.drafts ? 'draft' : 'publish'));
      if (blocking(errors).length) throw new HttpError(422, 'invalid', { errors: blocking(errors) });
      const live = !def.drafts;
      const now = nowIso();
      this.persist(def, {
        ...cur, data: next, published: live ? next : cur.published,
        tr: updateTr(def.fields, cur.data, next, cur.tr, this.i18n, reviewed),
        status: live ? 'published' : cur.status,
        dirty: !live && cur.published != null && JSON.stringify(next) !== JSON.stringify(cur.published),
        updatedAt: now, publishedAt: live ? now : cur.publishedAt, updatedBy: user.name,
      }, false);
      if (changes.length || reviewed) {
        this.addVersion(`${collection}:${id}`, 'save', titleOf(def, next, this.i18n), next, user);
        this.audit(user, 'update', `${collection}:${id}`, titleOf(def, next, this.i18n), { changed: changes.map((c) => c.path + (c.locale ? `.${c.locale}` : '')).slice(0, 30) });
      }
      if (live) this.afterWrite(def, id, next);
      return this.get(collection, id, user);
    });
  }

  publish(collection, id, user) {
    const def = this.def(collection);
    if (!access.canPublish(user, def, this.settings())) throw new HttpError(403, 'forbidden');
    return tx(this.db, () => {
      const row = this.row(collection, id);
      if (!row) throw new HttpError(404, 'notFound');
      if (row.deleted_at) throw new HttpError(409, 'inTrash');
      const cur = this.toDoc(row);
      const errors = blocking(this.validate(def, cur.data, 'publish'));
      if (errors.length) throw new HttpError(422, 'invalid', { errors });
      const now = nowIso();
      this.persist(def, { ...cur, published: cur.data, status: 'published', dirty: false, publishAt: null, updatedAt: now, publishedAt: now, updatedBy: user.name }, false);
      const title = titleOf(def, cur.data, this.i18n);
      this.addVersion(`${collection}:${id}`, 'publish', title, cur.data, user);
      this.audit(user, 'publish', `${collection}:${id}`, title);
      const oldSlug = cur.published?.slug;
      if (oldSlug && oldSlug !== cur.data.slug && routes[collection]) {
        for (const loc of this.cfg.locales) this.upsertRedirect(routes[collection](loc, oldSlug), routes[collection](loc, cur.data.slug));
      }
      this.afterWrite(def, id, cur.data);
      return this.get(collection, id, user);
    });
  }

  unpublish(collection, id, user) {
    const def = this.def(collection);
    if (!access.canPublish(user, def, this.settings())) throw new HttpError(403, 'forbidden');
    return tx(this.db, () => {
      const row = this.row(collection, id);
      if (!row) throw new HttpError(404, 'notFound');
      const cur = this.toDoc(row);
      this.persist(def, { ...cur, published: null, status: 'draft', dirty: false, publishAt: null, updatedAt: nowIso(), updatedBy: user.name }, false);
      this.audit(user, 'unpublish', `${collection}:${id}`, cur.title);
      this.afterWrite(def, id, cur.data);
      return this.get(collection, id, user);
    });
  }

  schedule(collection, id, at, user) {
    const def = this.def(collection);
    if (!access.canPublish(user, def, this.settings())) throw new HttpError(403, 'forbidden');
    if (at != null && (Number.isNaN(Date.parse(at)) || Date.parse(at) < Date.now() - 60000)) throw new HttpError(422, 'invalid', { errors: [{ path: 'publishAt', code: 'invalidDate' }] });
    const row = this.row(collection, id);
    if (!row) throw new HttpError(404, 'notFound');
    this.db.prepare('UPDATE docs SET publish_at = ? WHERE id = ?').run(at ? new Date(at).toISOString() : null, id);
    this.audit(user, at ? 'schedule' : 'unschedule', `${collection}:${id}`, row.title, at ? { at } : null);
    return this.get(collection, id, user);
  }

  // Called on a timer: publish what is due. A record that no longer passes validation is left as a draft.
  publishDue() {
    const due = this.db.prepare('SELECT id, collection, title FROM docs WHERE publish_at IS NOT NULL AND publish_at <= ? AND deleted_at IS NULL').all(nowIso());
    for (const d of due) {
      try {
        this.publish(d.collection, d.id, SYSTEM);
      } catch (err) {
        this.db.prepare('UPDATE docs SET publish_at = NULL WHERE id = ?').run(d.id);
        this.audit(SYSTEM, 'scheduleFailed', `${d.collection}:${d.id}`, d.title, { code: err.code, errors: err.extra?.errors });
      }
    }
    return due.length;
  }

  upsertRedirect(from, to) {
    const def = collections.redirects;
    const loop = this.db.prepare("SELECT id FROM docs WHERE collection = 'redirects' AND slug = ? AND deleted_at IS NULL").get(to);
    if (loop) this.db.prepare('DELETE FROM docs WHERE id = ?').run(loop.id);
    const existing = this.db.prepare("SELECT * FROM docs WHERE collection = 'redirects' AND slug = ? AND deleted_at IS NULL").get(from);
    const now = nowIso();
    if (existing) {
      const cur = this.toDoc(existing);
      const data = { ...cur.data, to };
      this.persist(def, { ...cur, data, published: data, updatedAt: now, updatedBy: 'system' }, false);
    } else {
      const data = normalize(def.fields, { from, to, code: '301', auto: true }, itemId, this.cfg.locales);
      this.persist(def, { id: newId(def.prefix), data, published: data, tr: {}, status: 'published', dirty: false, createdAt: now, updatedAt: now, publishedAt: now, createdBy: 'system', updatedBy: 'system' }, true);
    }
    // Earlier redirects that pointed at the old address now point at the new one.
    this.db.prepare("UPDATE docs SET data = json_set(data, '$.to', ?), published = json_set(published, '$.to', ?) WHERE collection = 'redirects' AND json_extract(data, '$.to') = ? AND deleted_at IS NULL").run(to, to, from);
  }

  // Records (and globals) that point at this one.
  references(id) {
    const needle = `"${id}"`;
    const docs = this.db.prepare('SELECT id, collection, title FROM docs WHERE deleted_at IS NULL AND id != ? AND instr(data, ?) > 0 LIMIT 50').all(id, needle);
    const globs = this.db.prepare("SELECT key FROM globals WHERE key != 'strings' AND instr(data, ?) > 0").all(needle);
    return [...docs.map((d) => ({ collection: d.collection, id: d.id, title: d.title })), ...globs.map((g) => ({ global: g.key, title: globals[g.key]?.label[this.cfg.defaultLocale] || g.key }))];
  }

  trash(collection, id, user) {
    const def = this.def(collection);
    if (!access.canTrash(user, def)) throw new HttpError(403, 'forbidden');
    return tx(this.db, () => {
      const row = this.row(collection, id);
      if (!row) throw new HttpError(404, 'notFound');
      if (row.deleted_at) return { id, deleted: true };
      const references = this.references(id);
      if (references.length) throw new HttpError(409, 'referenced', { references });
      const cur = this.toDoc(row);
      this.persist(def, { ...cur, deletedAt: nowIso(), updatedBy: user.name }, false);
      this.db.prepare('UPDATE docs SET is_public = 0 WHERE id = ?').run(id);
      this.audit(user, 'trash', `${collection}:${id}`, cur.title);
      this.bumpRevision();
      return { id, deleted: true };
    });
  }

  restore(collection, id, user) {
    const def = this.def(collection);
    if (!access.canTrash(user, def)) throw new HttpError(403, 'forbidden');
    return tx(this.db, () => {
      const row = this.row(collection, id);
      if (!row) throw new HttpError(404, 'notFound');
      const cur = this.toDoc(row);
      if (cur.data.slug && this.slugTaken(collection, cur.data.slug, id)) {
        cur.data.slug = this.uniqueSlug(collection, cur.data.slug, id);
        if (cur.published) cur.published.slug = cur.data.slug;
      }
      this.persist(def, { ...cur, deletedAt: null, updatedAt: nowIso(), updatedBy: user.name }, false);
      this.audit(user, 'restore', `${collection}:${id}`, cur.title);
      this.bumpRevision();
      return this.get(collection, id, user);
    });
  }

  destroy(collection, id, user) {
    this.def(collection);
    if (!access.canDestroy(user)) throw new HttpError(403, 'forbidden');
    return tx(this.db, () => {
      const row = this.row(collection, id);
      if (!row) throw new HttpError(404, 'notFound');
      if (!row.deleted_at) throw new HttpError(409, 'notInTrash');
      this.db.prepare('DELETE FROM docs WHERE id = ?').run(id);
      this.db.prepare('DELETE FROM versions WHERE ref = ?').run(`${collection}:${id}`);
      this.db.prepare('DELETE FROM search WHERE ref = ?').run(id);
      if (collection === 'media') {
        // Only files that were uploaded here are removed; the photos that ship with the design are not ours to delete.
        const m = JSON.parse(row.data);
        for (const url of [m.url, m.smallUrl]) {
          const file = /^\/media\/([\w.-]+)$/.exec(String(url || ''))?.[1];
          if (file) fs.rmSync(path.join(this.cfg.dataDir, 'uploads', file), { force: true });
        }
      }
      this.audit(user, 'destroy', `${collection}:${id}`, row.title);
      return { id, destroyed: true };
    });
  }

  duplicate(collection, id, user) {
    const def = this.def(collection);
    const row = this.row(collection, id);
    if (!row) throw new HttpError(404, 'notFound');
    const data = JSON.parse(row.data);
    data.slug = null;
    if (data.verification) data.verification = {};
    const tf = def.fields.find((f) => f.name === def.titleField);
    if (tf && !tf.localized && typeof data[def.titleField] === 'string') data[def.titleField] += ' (copy)';
    else if (tf?.localized && data[def.titleField]?.[this.cfg.defaultLocale]) data[def.titleField][this.cfg.defaultLocale] += this.cfg.defaultLocale === 'ka' ? ' (ასლი)' : ' (copy)';
    const u = def.fields.find((f) => f.unique);
    if (u) data[u.name] = null;
    return this.create(collection, data, user);
  }

  // Change fields that people may not edit by hand (file facts of a photo). Used by the upload routes only.
  setReadOnly(collection, id, patch, user) {
    const def = this.def(collection);
    return tx(this.db, () => {
      const row = this.row(collection, id);
      if (!row || row.deleted_at) throw new HttpError(404, 'notFound');
      const cur = this.toDoc(row);
      const allowed = new Set(def.fields.filter((f) => f.readOnly).map((f) => f.name));
      const next = { ...cur.data };
      for (const [k, v] of Object.entries(patch)) if (allowed.has(k)) next[k] = v;
      const live = !def.drafts;
      this.persist(def, { ...cur, data: next, published: live ? next : cur.published, updatedAt: nowIso(), updatedBy: user.name }, false);
      this.audit(user, 'update', `${collection}:${id}`, cur.title, { changed: Object.keys(patch) });
      this.bumpRevision();
      return this.get(collection, id, user);
    });
  }

  bulk(collection, ids, action, user) {
    const ok = [];
    const failed = [];
    for (const id of (ids || []).slice(0, 200)) {
      try {
        if (!['publish', 'unpublish', 'trash', 'restore', 'destroy'].includes(action)) throw new HttpError(400, 'unknownAction');
        this[action](collection, id, user);
        ok.push(id);
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
        failed.push({ id, code: err.code, ...err.extra });
      }
    }
    return { ok, failed };
  }

  versions(ref) {
    return this.db.prepare('SELECT id, kind, title, created_at AS createdAt, created_by AS createdBy FROM versions WHERE ref = ? ORDER BY id DESC').all(ref);
  }

  version(ref, versionId) {
    const v = this.db.prepare('SELECT * FROM versions WHERE id = ? AND ref = ?').get(Number(versionId), ref);
    if (!v) throw new HttpError(404, 'notFound');
    return { id: v.id, kind: v.kind, title: v.title, createdAt: v.created_at, createdBy: v.created_by, data: JSON.parse(v.data) };
  }

  restoreVersion(collection, id, versionId, user) {
    const v = this.version(`${collection}:${id}`, versionId);
    const def = this.def(collection);
    const data = { ...v.data };
    if (def.fields.some((f) => f.type === 'slug')) data.slug = this.dataOf(collection, id)?.slug ?? data.slug;
    return this.save(collection, id, data, user);
  }

  // ------------------------------------------------------------------ lists

  fieldByPath(def, p) {
    let fields = def.fields;
    let field = null;
    for (const seg of String(p).split('.')) {
      field = fields.find((f) => f.name === seg);
      if (!field) return null;
      fields = field.fields || [];
    }
    return field;
  }

  list(collection, { q = '', filters = {}, sort = null, page = 1, limit = 25, trashed = false, locale = null } = {}) {
    const def = this.def(collection);
    const where = ['collection = ?', trashed ? 'deleted_at IS NOT NULL' : 'deleted_at IS NULL'];
    const params = [collection];
    for (const [key, raw] of Object.entries(filters || {})) {
      const value = String(raw ?? '');
      if (value === '' || !(def.filters || []).includes(key)) continue;
      if (key === 'status') {
        if (value === 'draft') where.push("status = 'draft'");
        else if (value === 'published') where.push("status = 'published' AND dirty = 0");
        else if (value === 'changed') where.push("status = 'published' AND dirty = 1");
      } else if (key === 'translation') {
        const [loc, state] = value.split(':');
        if (this.cfg.locales.includes(loc) && ['missing', 'outdated', 'ok', 'none'].includes(state)) {
          where.push(`COALESCE(json_extract(tr_state, '$.${loc}'), 'none') = ?`);
          params.push(state);
        }
      } else if (key === 'noAlt') {
        if (value === '1') where.push(`COALESCE(json_extract(data, '$.alt.${this.cfg.defaultLocale}'), '') = '' AND COALESCE(json_extract(data, '$.decorative'), 0) = 0`);
      } else {
        const field = this.fieldByPath(def, key);
        if (!field || !/^[\w.]+$/.test(key)) continue;
        const expr = `json_extract(data, '$.${key}')`;
        if (field.type === 'boolean') {
          where.push(value === '1' ? `${expr} = 1` : `COALESCE(${expr}, 0) = 0`);
        } else if (field.type === 'multiselect' || field.many) {
          where.push(`EXISTS (SELECT 1 FROM json_each(data, '$.${key}') WHERE value = ?)`);
          params.push(value);
        } else {
          where.push(`${expr} = ?`);
          params.push(value);
        }
      }
    }
    const match = ftsQuery(q);
    if (match) {
      where.push("id IN (SELECT ref FROM search WHERE search MATCH ? AND scope = 'admin' AND collection = ?)");
      params.push(match, collection);
    }
    const sortKeyName = String(sort || def.list?.sort || '-updatedAt');
    const desc = sortKeyName.startsWith('-');
    const name = desc ? sortKeyName.slice(1) : sortKeyName;
    let order;
    if (name === 'title') order = `sort_${this.cfg.locales.includes(locale) ? locale : this.cfg.defaultLocale}`;
    else if (name === 'updatedAt') order = 'updated_at';
    else if (name === 'createdAt') order = 'created_at';
    else if (/^\w+$/.test(name) && def.fields.some((f) => f.name === name)) order = `json_extract(data, '$.${name}')`;
    else order = 'updated_at';
    const lim = Math.min(Math.max(Number(limit) || 25, 1), 200);
    const off = (Math.max(Number(page) || 1, 1) - 1) * lim;
    const sqlWhere = where.join(' AND ');
    const total = this.db.prepare(`SELECT COUNT(*) AS n FROM docs WHERE ${sqlWhere}`).get(...params).n;
    const rows = this.db.prepare(`SELECT * FROM docs WHERE ${sqlWhere} ORDER BY ${order} ${desc ? 'DESC' : 'ASC'}, id ASC LIMIT ? OFFSET ?`).all(...params, lim, off);
    const columns = (def.list?.columns || []).filter((c) => this.fieldByPath(def, c));
    const titleIsLocalized = !!def.fields.find((f) => f.name === def.titleField)?.localized;
    const refIds = [];
    const items = rows.map((r) => {
      const data = JSON.parse(r.data);
      const cols = {};
      for (const c of columns) {
        const v = getPath(data, c);
        cols[c] = v ?? null;
        const f = this.fieldByPath(def, c);
        if (f.type === 'relation' || f.type === 'media') refIds.push(...[].concat(v || []));
      }
      if (collection === 'media') cols.url = data.url;
      const thumb = data.image || data.photo;
      if (thumb) { cols.logo = thumb; refIds.push(thumb); }
      return {
        id: r.id, title: r.title, titles: titleIsLocalized ? data[def.titleField] || null : null, slug: r.slug, status: r.status, dirty: !!r.dirty, isPublic: !!r.is_public,
        trState: JSON.parse(r.tr_state), attention: r.attention, publishAt: r.publish_at,
        createdAt: r.created_at, updatedAt: r.updated_at, updatedBy: r.updated_by, deletedAt: r.deleted_at, cols,
      };
    });
    return { items, total, page: Math.max(Number(page) || 1, 1), limit: lim, refs: this.refTitles(refIds) };
  }

  // Recompute derived columns and the search index. Run at start, and when a setting that changes the public gate is saved.
  reindex(collection = null) {
    const rows = collection
      ? this.db.prepare('SELECT * FROM docs WHERE collection = ?').all(collection)
      : this.db.prepare('SELECT * FROM docs').all();
    for (const row of rows) {
      const def = collections[row.collection];
      if (def) this.persist(def, this.toDoc(row), false);
    }
    return rows.length;
  }

  // ------------------------------------------------------------ admin reads

  quickFind(q, limit = 12) {
    const match = ftsQuery(q);
    if (!match) return [];
    return this.db.prepare(`SELECT d.id, d.collection, d.title, d.status FROM search s JOIN docs d ON d.id = s.ref
      WHERE s.search MATCH ? AND s.scope = 'admin' AND d.deleted_at IS NULL ORDER BY bm25(search, 0, 0, 0, 5.0, 1.0) LIMIT ?`).all(match, limit);
  }

  translationMatrix({ collection = null, locale = null, state = null, page = 1, limit = 50 } = {}) {
    const where = ["deleted_at IS NULL", "tr_state != '{}'"];
    const params = [];
    if (collection && Object.hasOwn(collections, collection)) { where.push('collection = ?'); params.push(collection); }
    const locs = this.cfg.locales.filter((l) => l !== this.cfg.defaultLocale);
    if (state && ['missing', 'outdated', 'ok'].includes(state)) {
      const targets = locale && locs.includes(locale) ? [locale] : locs;
      where.push('(' + targets.map((l) => `json_extract(tr_state, '$.${l}') = ?`).join(' OR ') + ')');
      params.push(...targets.map(() => state));
    } else {
      where.push('(' + locs.map((l) => `COALESCE(json_extract(tr_state, '$.${l}'), 'none') != 'none'`).join(' OR ') + ')');
    }
    const lim = Math.min(Number(limit) || 50, 200);
    const sqlWhere = where.join(' AND ');
    const total = this.db.prepare(`SELECT COUNT(*) AS n FROM docs WHERE ${sqlWhere}`).get(...params).n;
    const rows = this.db.prepare(`SELECT id, collection, title, tr_state, updated_at FROM docs WHERE ${sqlWhere} ORDER BY collection, title LIMIT ? OFFSET ?`)
      .all(...params, lim, (Math.max(Number(page) || 1, 1) - 1) * lim);
    const summary = {};
    for (const l of locs) {
      summary[l] = { missing: 0, outdated: 0, ok: 0 };
      const counts = this.db.prepare(`SELECT json_extract(tr_state, '$.${l}') AS s, COUNT(*) AS n FROM docs WHERE deleted_at IS NULL GROUP BY s`).all();
      for (const c of counts) if (summary[l][c.s] != null) summary[l][c.s] = c.n;
    }
    const globalRows = Object.keys(globals).map((key) => {
      const row = this.db.prepare('SELECT tr, updated_at FROM globals WHERE key = ?').get(key);
      const st = translationStatus(globals[key].fields, this.getGlobal(key), row ? JSON.parse(row.tr) : {}, this.i18n);
      return { global: key, title: globals[key].label[this.cfg.defaultLocale], trState: Object.fromEntries(Object.entries(st).map(([l, s]) => [l, s.state])), updatedAt: row?.updated_at ?? null };
    }).filter((g) => Object.values(g.trState).some((s) => s !== 'none'));
    return {
      locales: locs, summary, total,
      items: rows.map((r) => ({ id: r.id, collection: r.collection, title: r.title, trState: JSON.parse(r.tr_state), updatedAt: r.updated_at })),
      globals: globalRows,
    };
  }

  dashboard() {
    const settings = this.settings();
    const today = this.today();
    const counts = {};
    for (const r of this.db.prepare("SELECT collection, COUNT(*) AS n, SUM(status = 'draft') AS drafts, SUM(dirty) AS changed, SUM(is_public) AS live FROM docs WHERE deleted_at IS NULL GROUP BY collection").all()) {
      counts[r.collection] = { total: r.n, drafts: r.drafts || 0, changed: r.changed || 0, live: r.live || 0 };
    }
    const groups = {};
    for (const r of this.db.prepare('SELECT id, collection, title, data FROM docs WHERE attention > 0 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 500').all()) {
      for (const a of attentionFor(r.collection, JSON.parse(r.data), { settings, today, defaultLocale: this.cfg.defaultLocale })) {
        const key = `${a.code}:${r.collection}`;
        const g = (groups[key] ||= { code: a.code, collection: r.collection, count: 0, items: [] });
        g.count++;
        if (g.items.length < 5) g.items.push({ id: r.id, collection: r.collection, title: r.title, date: a.date ?? null });
      }
    }
    const locs = this.cfg.locales.filter((l) => l !== this.cfg.defaultLocale);
    const translation = {};
    for (const l of locs) {
      translation[l] = { missing: 0, outdated: 0, ok: 0 };
      for (const c of this.db.prepare(`SELECT json_extract(tr_state, '$.${l}') AS s, COUNT(*) AS n FROM docs WHERE deleted_at IS NULL GROUP BY s`).all()) {
        if (translation[l][c.s] != null) translation[l][c.s] = c.n;
      }
    }
    const withDrafts = Object.values(collections).filter((d) => d.drafts).map((d) => d.slug);
    const drafts = this.db.prepare(`SELECT id, collection, title, updated_at AS updatedAt FROM docs WHERE deleted_at IS NULL AND (status = 'draft' OR dirty = 1)
      AND collection IN (${withDrafts.map(() => '?').join(', ')}) ORDER BY updated_at DESC LIMIT 8`).all(...withDrafts);
    const scheduled = this.db.prepare('SELECT id, collection, title, publish_at AS publishAt FROM docs WHERE publish_at IS NOT NULL AND deleted_at IS NULL ORDER BY publish_at LIMIT 8').all();
    const activity = this.db.prepare('SELECT at, user_name AS userName, action, target, title FROM audit ORDER BY id DESC LIMIT 12').all();
    return { today, counts, attention: Object.values(groups).sort((a, b) => b.count - a.count), translation, drafts, scheduled, activity };
  }
}
