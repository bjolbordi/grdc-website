// Schema-driven helpers: walking a record by its field definitions, cleaning
// input, generic validation, translation bookkeeping. Pure, no I/O.
//
// Paths: "seo.title" for nested groups; an item of an array or block list is
// addressed by its id, "items.#ab12.caption", so a path survives reordering.

import { isValidSlug, isReservedSlug } from './translit.js';

export const isBlank = (v) =>
  v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

// Small stable string hash (FNV-1a) for "has the source text changed since it was translated".
export function hash(s) {
  let h = 0x811c9dc5;
  const str = String(s ?? '');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// visit(field, value, path, inheritedRoles) is called for every leaf field
// (arrays and block lists are also visited once as a whole, with `container: true`).
export function walk(fields, data, visit, base = '', roles = null) {
  for (const field of fields) {
    const path = base ? `${base}.${field.name}` : field.name;
    const value = data?.[field.name];
    const r = field.roles || roles;
    if (field.type === 'group') {
      walk(field.fields, value || {}, visit, path, r);
    } else if (field.type === 'array') {
      visit(field, value, path, r, true);
      for (const item of value || []) walk(field.fields, item, visit, `${path}.#${item.id}`, r);
    } else if (field.type === 'blocks') {
      visit(field, value, path, r, true);
      for (const item of value || []) {
        const def = field.blocks[item.blockType];
        if (def) walk(def.fields, item, visit, `${path}.#${item.id}`, r);
      }
    } else {
      visit(field, value, path, r, false);
    }
  }
}

export function getPath(data, path) {
  let cur = data;
  for (const seg of String(path).split('.')) {
    if (cur == null) return undefined;
    cur = seg[0] === '#' ? (Array.isArray(cur) ? cur.find((x) => x && x.id === seg.slice(1)) : undefined) : cur[seg];
  }
  return cur;
}

export function setPath(data, path, value) {
  const segs = String(path).split('.');
  let cur = data;
  for (let i = 0; i < segs.length - 1; i++) {
    const seg = segs[i];
    if (seg[0] === '#') {
      cur = Array.isArray(cur) ? cur.find((x) => x && x.id === seg.slice(1)) : undefined;
    } else {
      if (cur[seg] == null || typeof cur[seg] !== 'object') cur[seg] = {};
      cur = cur[seg];
    }
    if (cur == null) return false;
  }
  cur[segs[segs.length - 1]] = value;
  return true;
}

const LIST_TYPES = new Set(['tags', 'multiselect']);
const isMany = (f) => LIST_TYPES.has(f.type) || ((f.type === 'relation' || f.type === 'media') && f.many);

// Clean input into the shape the schema describes: unknown keys dropped,
// defaults applied, every array item given an id.
export function normalize(fields, input, makeId, locales) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const out = {};
  for (const f of fields) {
    let v = src[f.name];
    if (v === undefined && f.default !== undefined) v = structuredClone(f.default);
    if (f.type === 'group') {
      out[f.name] = normalize(f.fields, v, makeId, locales);
    } else if (f.type === 'array') {
      out[f.name] = (Array.isArray(v) ? v : []).filter((it) => it && typeof it === 'object').map((it) => ({
        id: typeof it.id === 'string' && /^[\w-]{4,40}$/.test(it.id) ? it.id : makeId(),
        ...normalize(f.fields, it, makeId, locales),
      }));
    } else if (f.type === 'blocks') {
      out[f.name] = (Array.isArray(v) ? v : []).filter((it) => it && f.blocks[it.blockType]).map((it) => ({
        id: typeof it.id === 'string' && /^[\w-]{4,40}$/.test(it.id) ? it.id : makeId(),
        blockType: it.blockType,
        ...normalize(f.blocks[it.blockType].fields, it, makeId, locales),
      }));
    } else if (f.localized) {
      const o = {};
      for (const loc of locales) o[loc] = typeof v?.[loc] === 'string' ? v[loc] : '';
      out[f.name] = o;
    } else if (f.type === 'boolean') {
      out[f.name] = v === true || v === 'true' || v === 1;
    } else if (isMany(f)) {
      out[f.name] = [...new Set((Array.isArray(v) ? v : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()))];
    } else if (f.type === 'number') {
      out[f.name] = v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v);
    } else if (f.type === 'text' || f.type === 'textarea') {
      out[f.name] = typeof v === 'string' ? v : v == null ? '' : String(v);
    } else {
      out[f.name] = typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
    }
  }
  return out;
}

const count = (s) => [...String(s)].length;

// A link as it may appear on the site: http or https, a real host, no spaces, quotes or angle
// brackets, and no "name@" part in front of the host (which is how a link is made to look like another site's).
export function isWebUrl(value) {
  if (typeof value !== 'string' || value.length > 2000 || !/^https?:\/\/[^\s<>"\\`]+$/i.test(value)) return false;
  try {
    const u = new URL(value);
    return !u.username && !u.password && u.hostname !== '';
  } catch {
    return false;
  }
}

function checkScalar(field, value, push) {
  if (isBlank(value)) return;
  switch (field.type) {
    case 'text': case 'textarea':
      if (field.max && count(value) > field.max) push('tooLong', { max: field.max });
      if (field.pattern && !new RegExp(field.pattern).test(value)) push('invalidFormat');
      break;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) push('invalidNumber');
      else if ((field.min != null && value < field.min) || (field.max != null && value > field.max)) push('outOfRange', { min: field.min, max: field.max });
      break;
    case 'date':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value + 'T00:00:00Z'))) push('invalidDate');
      break;
    case 'select':
      if (!field.options.some((o) => o.value === value)) push('invalidOption');
      break;
    case 'multiselect':
      if (value.some((v) => !field.options.some((o) => o.value === v))) push('invalidOption');
      break;
    case 'url':
      if (!(isWebUrl(value) || (field.allowRelative && /^[/#][^\s<>"\\]*$/.test(value)))) push('invalidUrl');
      break;
    case 'email':
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) push('invalidEmail');
      break;
    case 'slug':
      if (!isValidSlug(value)) push('invalidSlug');
      else if (isReservedSlug(value, field.reserved)) push('reservedSlug');
      break;
    default:
  }
}

// mode 'publish' enforces required fields; a draft may be saved incomplete.
// Collections without drafts are always checked as if publishing.
export function validateFields(def, data, { mode, locales, defaultLocale }) {
  const errors = [];
  const strict = mode === 'publish' || def.drafts === false;
  walk(def.fields, data, (field, value, path, _roles, container) => {
    const push = (code, extra) => errors.push({ path, code, ...extra });
    if (container) {
      if (field.required && strict && isBlank(value)) push('required');
      if (field.maxItems && (value || []).length > field.maxItems) push('tooManyItems', { max: field.maxItems });
      return;
    }
    if (field.readOnly) return;
    if (field.localized) {
      if (field.required && strict && isBlank(value?.[defaultLocale])) push('required', { locale: defaultLocale });
      for (const loc of locales) checkScalar(field, value?.[loc], (code, extra) => push(code, { locale: loc, ...extra }));
      return;
    }
    if (field.required && strict && isBlank(value)) { push('required'); return; }
    checkScalar(field, value, push);
  });
  return errors;
}

export function localizedLeaves(fields, data) {
  const out = [];
  walk(fields, data, (field, value, path, _r, container) => {
    if (!container && field.localized) out.push({ path, field, value: value || {} });
  });
  return out;
}

export function relationRefs(fields, data) {
  const out = [];
  walk(fields, data, (field, value, path, _r, container) => {
    if (container || (field.type !== 'relation' && field.type !== 'media')) return;
    const ids = (Array.isArray(value) ? value : [value]).filter(Boolean);
    if (ids.length) out.push({ path, relationTo: field.type === 'media' ? 'media' : field.relationTo, ids });
  });
  return out;
}

// Which leaves differ between two versions of a record. Used for field-level
// permissions, the audit summary and translation bookkeeping.
export function diffLeaves(fields, prev, next) {
  const out = [];
  const seen = new Map();
  walk(fields, prev || {}, (field, value, path, roles, container) => seen.set(path, { field, value, roles, container }));
  const visited = new Set();
  walk(fields, next || {}, (field, value, path, roles, container) => {
    visited.add(path);
    const before = seen.get(path);
    if (container) {
      const a = (before?.value || []).map((x) => x.id + ':' + (x.blockType || '')).join(',');
      const b = (value || []).map((x) => x.id + ':' + (x.blockType || '')).join(',');
      if (a !== b) out.push({ path, field, roles, structural: true });
      return;
    }
    if (field.localized) {
      const locs = new Set([...Object.keys(before?.value || {}), ...Object.keys(value || {})]);
      for (const loc of locs) {
        if ((before?.value?.[loc] ?? '') !== (value?.[loc] ?? '')) out.push({ path, field, roles, locale: loc });
      }
      return;
    }
    if (JSON.stringify(before?.value ?? null) !== JSON.stringify(value ?? null)) out.push({ path, field, roles });
  });
  return out;
}

// Per language: is every translatable text present, and was it written against
// the current source text? `tr` holds, per path and language, the hash of the
// source text the translation was made from.
export function translationStatus(fields, data, tr, { locales, defaultLocale }) {
  const out = {};
  for (const loc of locales) {
    if (loc !== defaultLocale) out[loc] = { state: 'none', total: 0, missing: 0, outdated: 0, ok: 0, fields: [] };
  }
  for (const leaf of localizedLeaves(fields, data)) {
    const src = leaf.value[defaultLocale];
    if (isBlank(src)) continue;
    for (const loc of Object.keys(out)) {
      const tgt = leaf.value[loc];
      let status;
      if (isBlank(tgt)) {
        if (leaf.field.translationOptional) continue;
        status = 'missing';
      } else {
        const stored = tr?.[leaf.path]?.[loc];
        status = stored && stored !== hash(src) ? 'outdated' : 'ok';
      }
      out[loc].total++;
      out[loc][status]++;
      out[loc].fields.push({ path: leaf.path, status });
    }
  }
  for (const s of Object.values(out)) {
    s.state = s.total === 0 ? 'none' : s.missing ? 'missing' : s.outdated ? 'outdated' : 'ok';
  }
  return out;
}

// After a save: a translation that was just written (or confirmed) is recorded
// as made from the current source text. Entries for vanished paths are dropped.
export function updateTr(fields, prev, next, tr, { locales, defaultLocale }, reviewed = null) {
  const out = {};
  const before = new Map(localizedLeaves(fields, prev || {}).map((l) => [l.path, l.value]));
  for (const leaf of localizedLeaves(fields, next)) {
    const src = leaf.value[defaultLocale];
    for (const loc of locales) {
      if (loc === defaultLocale) continue;
      const tgt = leaf.value[loc];
      if (isBlank(tgt) || isBlank(src)) continue;
      const changed = (before.get(leaf.path)?.[loc] ?? '') !== tgt;
      const confirm = reviewed && reviewed.locale === loc && (!reviewed.paths || reviewed.paths.includes(leaf.path));
      const stored = tr?.[leaf.path]?.[loc];
      const value = changed || confirm || !stored ? hash(src) : stored;
      (out[leaf.path] ||= {})[loc] = value;
    }
  }
  return out;
}

// Languages a record may appear in: a required localized title must exist in
// that language (titles never fall back to another language).
export function availableLocales(def, data, { locales, defaultLocale }) {
  const title = def.fields.find((f) => f.name === def.titleField);
  if (!title || !title.localized) return [...locales];
  return locales.filter((loc) => !isBlank(data?.[def.titleField]?.[loc]));
}

export function titleOf(def, data, { defaultLocale, locales }) {
  const v = getPath(data, def.titleField);
  if (v && typeof v === 'object') return v[defaultLocale] || locales.map((l) => v[l]).find(Boolean) || '';
  return v == null ? '' : String(v);
}

// The name shown to visitors in a language: a local name where one exists, else the canonical one.
export function displayName(def, data, locale, cfg) {
  if (def.displayField) {
    const local = data?.[def.displayField]?.[locale];
    if (!isBlank(local)) return local;
  }
  const v = getPath(data, def.titleField);
  if (v && typeof v === 'object') return v[locale] || '';
  return v == null ? '' : String(v);
}
