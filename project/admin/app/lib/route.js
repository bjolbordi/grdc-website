// Addresses of the admin live after the "#": #/c/projects, #/c/projects/<id>, #/g/company ...
// This module reads and writes them and keeps the one "unsaved changes" guard of the page.

import { useEffect, useRef } from 'react';

export function parseHash(hash = location.hash) {
  const raw = hash.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  return { parts: pathPart.split('/').filter(Boolean).map(decodeURIComponent), query: Object.fromEntries(new URLSearchParams(queryPart)) };
}

export function hashFor(path, query = {}) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v != null && v !== '') u.set(k, v);
  const s = u.toString();
  return `#/${path}${s ? `?${s}` : ''}`;
}

// guard: asks "are there unsaved changes?". current: the address the page is showing.
// onChange: set by the router (Shell) so that a replaced address can be shown.
export const nav = { guard: null, current: null, onChange: null };

export const hasUnsaved = () => !!(nav.guard && nav.guard());

// Go to an address. `replace` changes it without adding a step to the browser's history;
// `silent` also leaves the page as it is (the page already shows what the address now says).
export function go(hash, { replace = false, silent = false } = {}) {
  if (!replace) { location.hash = hash; return; }
  history.replaceState(null, '', hash);
  nav.current = hash;
  if (!silent && nav.onChange) nav.onChange();
}

// While a page has unsaved changes, leaving it asks first (see Shell) and closing the tab warns.
// dirty: true or false, or a function that answers at the moment of asking.
export function useLeaveGuard(dirty) {
  const ref = useRef(dirty);
  ref.current = dirty;
  useEffect(() => {
    const guard = () => (typeof ref.current === 'function' ? ref.current() : ref.current);
    nav.guard = guard;
    return () => { if (nav.guard === guard) nav.guard = null; };
  }, []);
}
