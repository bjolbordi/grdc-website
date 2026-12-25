// Reading the content model (the schema the server sends): fields by path, labels, starting values.

import { L } from '../lib/i18n.js';
import { clone } from '../lib/util.js';

// The field at "verification.verified", or null.
export function fieldByPath(def, path) {
  let fields = def.fields;
  let field = null;
  for (const seg of String(path).split('.')) {
    field = fields.find((f) => f.name === seg);
    if (!field) return null;
    fields = field.fields || [];
  }
  return field;
}

// The fields of one item of a list field: the list's own, or those of the item's block type.
export const itemFields = (field, item) => (field.type === 'blocks' ? field.blocks[item.blockType]?.fields || [] : field.fields);

export const hasLocalized = (fields) => fields.some((f) => f.localized || (f.fields && hasLocalized(f.fields)) || (f.blocks && Object.values(f.blocks).some((b) => hasLocalized(b.fields))));

// "Source links / Label" for the path "links.#a1b2.label": the names a person sees, joined.
export function labelFor(def, path) {
  const names = [];
  let fields = def.fields;
  for (const seg of String(path || '').split('.')) {
    if (seg[0] === '#') continue;
    const f = fields.find((x) => x.name === seg);
    if (!f) break;
    names.push(L(f.label));
    fields = f.fields || (f.blocks ? Object.values(f.blocks).flatMap((b) => b.fields) : []);
  }
  return names.join(' / ') || path;
}

// The values a new record starts with.
export function blankData(def) {
  const data = {};
  for (const f of def.fields) if (f.default !== undefined) data[f.name] = clone(f.default);
  return data;
}

// A record's name in the language of the interface, the site's first language, or any language.
export function titleOf(value, uiLang, defaultLocale) {
  if (value && typeof value === 'object') return value[uiLang] || value[defaultLocale] || Object.values(value).find(Boolean) || '';
  return value == null ? '' : String(value);
}
