// Hooks shared by the pages.

import { useCallback, useEffect, useRef, useState } from 'react';
import { anyOverlay } from './ui/Modal.js';

// The browser tab's title while a page is shown.
export function useTitle(text) {
  useEffect(() => { if (text) document.title = `GRDC · ${text}`; }, [text]);
}

// Load something when the page opens and whenever `deps` change. An answer that arrives after a
// newer request was made is dropped, so a slow reply never overwrites a fresh one.
//   const { data, error, loading, reload, setData } = useLoad(() => get('/dashboard'), []);
export function useLoad(load, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const ticket = useRef(0);
  const latest = useRef(load);
  latest.current = load;
  const reload = useCallback(async () => {
    const mine = ++ticket.current;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await latest.current();
      if (mine === ticket.current) setState({ data, error: null, loading: false });
      return data;
    } catch (error) {
      if (mine === ticket.current) setState((s) => ({ data: s.data, error, loading: false }));
      return null;
    }
  }, []);
  useEffect(() => { reload(); return () => { ticket.current++; }; }, deps);
  const setData = useCallback((data) => setState((s) => ({ ...s, data: typeof data === 'function' ? data(s.data) : data })), []);
  return { ...state, reload, setData };
}

// A value that follows `value` after it has been still for `ms`.
export function useDebounced(value, ms = 240) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (value === settled) return undefined;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

// Cmd/Ctrl + a letter, anywhere on the page, unless a dialog is open.
export function useShortcut(letter, action, { evenInDialog = false } = {}) {
  const latest = useRef(action);
  latest.current = action;
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== letter) return;
      e.preventDefault();
      if (evenInDialog || !anyOverlay()) latest.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [letter]);
}

// Is the component still on the page? For work that finishes after the page may have changed.
export function useAlive() {
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return alive;
}
