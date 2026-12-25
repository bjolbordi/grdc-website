// The frame around every page: sidebar, top bar, and the page chosen by the address.

import { createElement as h, useCallback, useEffect, useState } from 'react';
import { useSession } from '../session.js';
import { useOverlays } from '../ui/Overlays.js';
import { useShortcut } from '../hooks.js';
import { Icon } from '../ui/Icon.js';
import { Button } from '../ui/Button.js';
import { Segmented } from '../ui/bits.js';
import { put } from '../lib/api.js';
import { t, lang } from '../lib/i18n.js';
import { nav, parseHash, hasUnsaved } from '../lib/route.js';
import { cx } from '../lib/util.js';
import { navGroups } from './navigation.js';
import { Finder } from './Finder.js';
import { ViewBoundary, ViewError, notFound } from './ViewError.js';
import { Dashboard } from './Dashboard.js';
import { ListView } from './list/ListView.js';
import { EditView } from './edit/EditView.js';
import { Translations } from './Translations.js';
import { Strings } from './Strings.js';
import { Users } from './Users.js';
import { Account } from './Account.js';
import { Audit } from './Audit.js';

// Asked before unsaved changes would be lost.
function useLeaveQuestion() {
  const { confirm } = useOverlays();
  return useCallback(async () => !hasUnsaved() || confirm({ title: t('unsaved'), text: t('unsavedText'), confirm: t('leave'), danger: true }), [confirm]);
}

// The address the page shows. Going elsewhere with unsaved changes asks first, and stays if the answer is no.
function useAddress(mayLeave) {
  const [hash, setHash] = useState(() => location.hash || '#/');
  useEffect(() => {
    nav.current = location.hash || '#/';
    let skip = false;
    const show = (here) => { nav.guard = null; nav.current = here; setHash(here); window.scrollTo(0, 0); };
    const onHash = async () => {
      if (skip) { skip = false; return; }
      const here = location.hash || '#/';
      if (nav.current !== here && !(await mayLeave())) {
        skip = true;
        location.hash = nav.current;
        setTimeout(() => { skip = false; }, 50);
        return;
      }
      show(here);
    };
    nav.onChange = () => show(nav.current);
    window.addEventListener('hashchange', onHash);
    return () => { window.removeEventListener('hashchange', onHash); nav.onChange = null; };
  }, [mayLeave]);
  return hash;
}

// Which page an address means.
function Page({ hash }) {
  const { parts, query } = parseHash(hash);
  if (!parts.length) return h(Dashboard);
  if (parts[0] === 'c' && parts[1] && parts[2]) return h(EditView, { kind: 'c', collection: parts[1], id: parts[2], query });
  if (parts[0] === 'c' && parts[1]) return h(ListView, { collection: parts[1], query });
  if (parts[0] === 'g' && parts[1]) return h(EditView, { kind: 'g', collection: parts[1], id: null, query });
  if (parts[0] === 'translations') return h(Translations, { query });
  if (parts[0] === 'strings') return h(Strings);
  if (parts[0] === 'users') return h(Users);
  if (parts[0] === 'audit') return h(Audit, { query });
  if (parts[0] === 'account') return h(Account);
  return h(ViewError, { error: notFound() });
}

function Sidebar({ hash, onSignOut }) {
  const { user, schema } = useSession();
  const { menu } = useOverlays();
  const here = parseHash(hash).parts.slice(0, 2).join('/');
  const link = (it, body) => h('a', { key: it.href, className: cx('side-link', (it.match === '' ? here === '' : here === it.match || here.startsWith(`${it.match}/`)) && 'is-active'), href: it.href }, body);
  const openUser = (e) => menu(e.currentTarget, [
    { title: user.email },
    { label: t('account'), icon: 'users', href: '#/account' },
    { sep: true },
    { label: t('signOut'), icon: 'logout', onClick: onSignOut },
  ]);
  return h('aside', { className: 'side' },
    h('a', { className: 'side-head', href: '#/' }, h('span', { className: 'brand-mark' }), h('span', null, 'GRDC', h('small', null, t('appSub')))),
    h('nav', { className: 'side-nav', 'aria-label': t('goTo') },
      link({ href: '#/', match: '' }, [h(Icon, { name: 'home', key: 'i' }), t('dashboard')]),
      navGroups(schema).map((g) => h('div', { className: 'side-group', key: g.key }, h('div', { className: 'side-group-title' }, g.label),
        g.items.map((it) => link(it, [h(Icon, { name: it.icon, key: 'i' }), h('span', { className: 'truncate', key: 't' }, it.label)]))))),
    h('div', { className: 'side-foot' }, h('button', { className: 'side-user', type: 'button', onClick: openUser },
      h('span', { className: 'avatar' }, (user.name || '?').trim()[0].toUpperCase()),
      h('span', { className: 'grow truncate' }, user.name, h('small', null, t(`role.${user.role}`))),
      h(Icon, { name: 'chevDown', size: 15 }))));
}

function TopBar({ onMenu, onFind, onLanguage }) {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const onScroll = () => setStuck(window.scrollY > 4);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return h('header', { className: cx('top', stuck && 'is-stuck') },
    h(Button, { kind: 'ghost', icon: 'menu', title: t('goTo'), className: 'top-menu', onClick: onMenu }),
    h('button', { className: 'finder', type: 'button', onClick: onFind }, h(Icon, { name: 'search', size: 16 }), h('span', { className: 'truncate' }, t('quickFindHint')),
      h('kbd', null, navigator.platform.includes('Mac') ? '⌘K' : 'Ctrl K')),
    h('div', { className: 'grow' }),
    h(Segmented, { label: t('uiLanguage'), value: lang(), onChange: onLanguage, options: ['ka', 'en'].map((l) => ({ value: l, label: l.toUpperCase(), title: t(l) })) }));
}

export function Shell() {
  const { user, signOut, setUiLang } = useSession();
  const mayLeave = useLeaveQuestion();
  const hash = useAddress(mayLeave);
  const [navOpen, setNavOpen] = useState(false);
  const [finding, setFinding] = useState(false);
  useShortcut('k', () => setFinding(true));

  const onSignOut = async () => { if (await mayLeave()) { nav.guard = null; await signOut(); } };
  const onLanguage = async (l) => {
    if (l === lang() || !(await mayLeave())) return;
    nav.guard = null;
    put('/me', { name: user.name, uiLang: l }).catch(() => {});
    setUiLang(l);
  };
  // On a narrow screen the sidebar is a sheet: a click beside it or on one of its links closes it.
  const onShellClick = (e) => { if (e.target === e.currentTarget || e.target.closest('.side-link')) setNavOpen(false); };

  return h('div', { className: cx('shell', navOpen && 'nav-open'), onClick: onShellClick },
    h(Sidebar, { hash, onSignOut }),
    h('div', { className: 'main' },
      h(TopBar, { onMenu: () => setNavOpen((v) => !v), onFind: () => setFinding(true), onLanguage }),
      h('main', { className: 'page', id: 'page', tabIndex: -1 }, h(ViewBoundary, { key: hash }, h('div', null, h(Page, { hash }))))),
    finding ? h(Finder, { onClose: () => setFinding(false) }) : null);
}
