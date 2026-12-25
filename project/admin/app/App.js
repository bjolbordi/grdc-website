// The admin as a whole: the services every page uses (messages and questions, the session),
// then either the sign-in screen or the frame with the pages inside.

import { createElement as h, Fragment, useEffect } from 'react';
import { OverlayProvider } from './ui/Overlays.js';
import { SessionProvider, useSession } from './session.js';
import { Button } from './ui/Button.js';
import { Empty } from './ui/bits.js';
import { t } from './lib/i18n.js';
import { hasUnsaved } from './lib/route.js';
import { AuthScreen } from './views/AuthScreen.js';
import { Shell } from './views/Shell.js';
import { Boundary } from './views/ViewError.js';

const root = document.getElementById('app');

function Screen() {
  const session = useSession();
  // The page's outer element carries the look of the screen it holds.
  useEffect(() => { root.className = session.phase === 'anon' ? 'auth' : session.phase === 'ready' ? '' : 'boot'; }, [session.phase]);
  useEffect(() => {
    const warn = (e) => { if (hasUnsaved()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  if (session.phase === 'boot') return h('div', { className: 'boot-mark', 'aria-hidden': 'true' });
  if (session.phase === 'offline') return h(Empty, { icon: 'alert', title: t('err.network') }, h(Button, { onClick: () => location.reload() }, t('reload')));
  // Everything is drawn again when the language of the interface changes.
  return h(Fragment, { key: session.uiLang }, session.phase === 'anon' ? h(AuthScreen) : h(Shell));
}

// If anything outside a page breaks, the person is told and can load the admin again; the screen never stays empty.
function Broken() {
  return h('div', { className: 'empty' }, h('h4', null, t('err.internal')), h('button', { className: 'btn', type: 'button', onClick: () => location.reload() }, t('reload')));
}

export function App() {
  return h(Boundary, { fallback: () => h(Broken) }, h(OverlayProvider, null, h(SessionProvider, null, h(Screen))));
}
