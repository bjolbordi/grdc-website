// Small helpers with no knowledge of the admin.

export const clone = (v) => (v == null ? v : structuredClone(v));

export function debounce(fn, ms = 250) {
  let timer;
  const run = (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
  run.cancel = () => clearTimeout(timer);
  return run;
}

// Class names from parts; nothing, false and '' are left out.
export const cx = (...parts) => parts.flat().filter(Boolean).join(' ');

// Length as people count it (a Georgian letter or an emoji is one).
export const count = (s) => [...String(s ?? '')].length;

// The id of a new item in a list field.
export const newItemId = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => b.toString(16).padStart(2, '0')).join('');
