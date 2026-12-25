// SQLite through Node's built-in driver (no npm packages). Records are stored
// as JSON documents with the columns the lists, filters and public reads need
// pulled out and indexed. The same document shape would move to MongoDB or
// PostgreSQL JSONB without change if the project later picks one.

import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { collections } from '../schema/schema.js';

export const nowIso = () => new Date().toISOString();
export const newId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
export const itemId = () => crypto.randomBytes(5).toString('hex');

const MIGRATIONS = [
  {
    version: 1,
    sql: `
      CREATE TABLE docs (
        id TEXT PRIMARY KEY,
        collection TEXT NOT NULL,
        slug TEXT,
        title TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
        dirty INTEGER NOT NULL DEFAULT 0,
        is_public INTEGER NOT NULL DEFAULT 0,
        data TEXT NOT NULL,
        published TEXT,
        tr TEXT NOT NULL DEFAULT '{}',
        tr_state TEXT NOT NULL DEFAULT '{}',
        attention INTEGER NOT NULL DEFAULT 0,
        publish_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        published_at TEXT,
        deleted_at TEXT,
        created_by TEXT,
        updated_by TEXT
      ) STRICT;
      CREATE UNIQUE INDEX docs_slug ON docs (collection, slug) WHERE slug IS NOT NULL AND deleted_at IS NULL;
      CREATE INDEX docs_list ON docs (collection, deleted_at, updated_at DESC);
      CREATE INDEX docs_status ON docs (collection, status, dirty) WHERE deleted_at IS NULL;
      CREATE INDEX docs_public ON docs (collection, is_public) WHERE deleted_at IS NULL;
      CREATE INDEX docs_attention ON docs (attention) WHERE attention > 0 AND deleted_at IS NULL;
      CREATE INDEX docs_publish_at ON docs (publish_at) WHERE publish_at IS NOT NULL;

      CREATE TABLE globals (
        key TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        tr TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        updated_by TEXT
      ) STRICT;

      CREATE TABLE versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ref TEXT NOT NULL,
        kind TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        data TEXT NOT NULL,
        created_at TEXT NOT NULL,
        created_by TEXT
      ) STRICT;
      CREATE INDEX versions_ref ON versions (ref, id DESC);

      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        locales TEXT NOT NULL DEFAULT '[]',
        ui_lang TEXT NOT NULL DEFAULT 'ka',
        pass_hash TEXT NOT NULL,
        pass_salt TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        failed INTEGER NOT NULL DEFAULT 0,
        locked_until TEXT,
        created_at TEXT NOT NULL,
        last_login_at TEXT
      ) STRICT;

      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        csrf TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX sessions_user ON sessions (user_id);
      CREATE INDEX sessions_expiry ON sessions (expires_at);

      CREATE TABLE audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        user_id TEXT,
        user_name TEXT,
        action TEXT NOT NULL,
        target TEXT,
        title TEXT,
        detail TEXT
      ) STRICT;
      CREATE INDEX audit_target ON audit (target, id DESC);

      CREATE TABLE views (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        collection TEXT NOT NULL,
        name TEXT NOT NULL,
        query TEXT NOT NULL,
        shared INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX views_collection ON views (collection, user_id);

      CREATE VIRTUAL TABLE search USING fts5 (
        ref UNINDEXED, collection UNINDEXED, scope UNINDEXED, title, keys,
        tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3 4'
      );
    `,
  },
  {
    // Attempts counted against a limit (sign-in per address, uploads per person), kept across restarts.
    version: 2,
    sql: `
      CREATE TABLE throttle (key TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
      CREATE INDEX throttle_key ON throttle (key, at);
      CREATE INDEX throttle_at ON throttle (at);
    `,
  },
];

export function openDb(file = path.join(config.dataDir, 'grdc.sqlite'), cfg = config) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  migrate(db);
  ensureLocaleColumns(db, cfg.locales);
  ensureFieldIndexes(db);
  return db;
}

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT');
  const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get();
  let current = row ? Number(row.value) : 0;
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    db.exec('BEGIN');
    try {
      db.exec(m.sql);
      db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(String(m.version));
      db.exec('COMMIT');
      current = m.version;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

// One sort column per site language, so lists order by the name shown in that language.
function ensureLocaleColumns(db, locales) {
  const have = new Set(db.prepare('PRAGMA table_info(docs)').all().map((c) => c.name));
  for (const loc of locales) {
    if (!/^[a-z]{2}$/.test(loc)) throw new Error(`Bad locale code: ${loc}`);
    if (!have.has(`sort_${loc}`)) db.exec(`ALTER TABLE docs ADD COLUMN sort_${loc} TEXT NOT NULL DEFAULT ''`);
    db.exec(`CREATE INDEX IF NOT EXISTS docs_sort_${loc} ON docs (collection, sort_${loc})`);
  }
}

// Fields marked `index: true` in the schema get an expression index on the
// working copy (admin filters) and on the published copy (public filters).
function ensureFieldIndexes(db) {
  for (const def of Object.values(collections)) {
    for (const f of def.fields) {
      if (!f.index || f.many || !/^\w+$/.test(f.name)) continue;
      db.exec(`CREATE INDEX IF NOT EXISTS docs_f_${def.slug}_${f.name} ON docs (json_extract(data, '$.${f.name}')) WHERE collection = '${def.slug}'`);
      if (def.public) {
        db.exec(`CREATE INDEX IF NOT EXISTS docs_p_${def.slug}_${f.name} ON docs (json_extract(published, '$.${f.name}')) WHERE collection = '${def.slug}' AND is_public = 1`);
      }
    }
  }
}

// Run fn inside one transaction. Nested calls join the outer transaction.
let depth = 0;
export function tx(db, fn) {
  if (depth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    depth--;
  }
}

export function getMeta(db, key, fallback = null) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setMeta(db, key, value) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, String(value));
}
