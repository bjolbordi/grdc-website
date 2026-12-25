// Who is signed in, what they may do, and the content model the server describes.
//
//   const { user, schema, config, can, signIn, signOut, setUser, uiLang, setUiLang } = useSession();
//
// phase: 'boot' (asking the server), 'offline' (no answer), 'anon' (sign in), 'ready'.

import { createContext, createElement as h, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { get, post, setCsrf, SIGNED_OUT } from './lib/api.js';
import { setLang, lang, storedLang, t } from './lib/i18n.js';
import { nav } from './lib/route.js';
import { useOverlays } from './ui/Overlays.js';

const SessionContext = createContext(null);
export const useSession = () => useContext(SessionContext);

export function SessionProvider({ children }) {
  const { toast } = useOverlays();
  const [state, setState] = useState({ phase: 'boot', needsSetup: false, user: null, schema: null, config: null });
  // Before anyone signs in: the language last chosen in this browser, else Georgian (not remembered,
  // so that a person's own saved language applies when they sign in on a new device).
  const [uiLang, setUi] = useState(() => { const chosen = storedLang(); setLang(chosen || 'ka', { remember: !!chosen }); return lang(); });
  const phase = useRef(state.phase);
  phase.current = state.phase;

  const setUiLang = useCallback((l) => { setLang(l); setUi(lang()); }, []);

  // After a sign-in: the content model and this person's permissions.
  const enter = useCallback(async (user) => {
    const schema = await get('/schema');
    setLang(storedLang() || user.uiLang || 'ka');
    setUi(lang());
    setState({ phase: 'ready', needsSetup: false, user, schema, config: schema.config });
  }, []);

  const boot = useCallback(async () => {
    setState((s) => ({ ...s, phase: 'boot' }));
    let session;
    try {
      session = await (await fetch('/api/admin/session', { credentials: 'same-origin' })).json();
    } catch {
      setState((s) => ({ ...s, phase: 'offline' }));
      return;
    }
    setCsrf(session.csrf);
    if (session.user) await enter(session.user);
    else setState({ phase: 'anon', needsSetup: !!session.needsSetup, user: null, schema: null, config: session.config });
  }, [enter]);

  useEffect(() => { boot(); }, [boot]);

  // path: '/login' or '/setup'. Throws the server's refusal for the form to show.
  const signIn = useCallback(async (path, body) => {
    const res = await post(path, body);
    setCsrf(res.csrf);
    await enter(res.user);
  }, [enter]);

  const leave = useCallback(() => {
    setCsrf('');
    nav.guard = null;
    setState((s) => ({ phase: 'anon', needsSetup: false, user: null, schema: null, config: s.config }));
  }, []);

  const signOut = useCallback(async () => {
    try { await post('/logout'); } catch { /* the session may already be gone */ }
    history.replaceState(null, '', '#/');
    leave();
  }, [leave]);

  // The server says the session is over (it expired, or was ended from another window).
  useEffect(() => {
    const onSignedOut = () => {
      if (phase.current !== 'ready') return;
      leave();
      toast(t('err.unauthenticated'), 'bad');
    };
    window.addEventListener(SIGNED_OUT, onSignedOut);
    return () => window.removeEventListener(SIGNED_OUT, onSignedOut);
  }, [leave, toast]);

  const setUser = useCallback((user) => setState((s) => ({ ...s, user })), []);

  const value = useMemo(() => ({
    ...state, uiLang, setUiLang, signIn, signOut, setUser, retry: boot,
    // What this person may do, as the server worked it out.
    can: state.schema?.permissions || null,
  }), [state, uiLang, setUiLang, signIn, signOut, setUser, boot]);

  return h(SessionContext, { value }, children);
}
