// Where each validation message of the server belongs in a form.
//
// The server names a value by its path: "name", "verification.verifiedOn", "links.#a1b2.url".
// A form shows a message on the row of that path, or on the nearest row above it.

import { errorText } from '../lib/i18n.js';
import { itemFields } from '../content/model.js';

// Every path that has a row in the form as it stands (lists have one row per field of each item).
export function rowPaths(fields, obj, base = '', out = new Set()) {
  for (const f of fields) {
    const path = base ? `${base}.${f.name}` : f.name;
    if (f.type === 'group') { rowPaths(f.fields, obj?.[f.name] || {}, path, out); continue; }
    out.add(path);
    if (f.type === 'array' || f.type === 'blocks') {
      for (const item of obj?.[f.name] || []) rowPaths(itemFields(f, item), item, `${path}.#${item.id}`, out);
    }
  }
  return out;
}

// The row a path belongs to: the path itself, else the nearest parent that has a row.
export function rowOf(rows, path) {
  let p = String(path || '');
  while (p) {
    if (rows.has(p)) return p;
    const cut = p.lastIndexOf('.');
    p = cut < 0 ? '' : p.slice(0, cut);
  }
  return null;
}

// The tab a path is on (the tab of its first field), or null for a form without tabs.
export function tabOf(def, path) {
  if (!def.tabs?.length) return null;
  const keys = def.tabs.map((x) => x.key);
  const field = def.fields.find((f) => f.name === String(path).split('.')[0]);
  return field ? (keys.includes(field.tab) ? field.tab : keys[0]) : null;
}

// The server's list as the form shows it: [{ raw, row, tab, text }].
export function placeErrors(def, data, errors) {
  const rows = rowPaths(def.fields, data);
  return (errors || []).map((raw) => {
    const row = rowOf(rows, raw.path);
    return { raw, row, tab: row ? tabOf(def, row) : null, text: `${raw.locale ? `${raw.locale.toUpperCase()}: ` : ''}${errorText(raw)}` };
  });
}
