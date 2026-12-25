// The top bar: logo, section links, language switch, and the menu button of narrow screens.

import { createElement as h, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from '../vendor/react.js?v=8152baac9846';
import { Use, NavIcon, Globe } from './icons.js?v=6b26e8b36b10';
import { Tr } from './lang.js?v=6b26e8b36b10';

const COMPACT = '(max-width:760px)';
const SECTIONS = ['company', 'projects', 'team', 'contact'];
// Each language is named in itself and is not translated.
const LANGUAGE_NAMES = { en: ['English', 'EN'], ka: ['ქართული', 'ქარ'] };

export function Header({ t, lang, locales, onLanguage }) {
  const [open, setOpen] = useState(false);
  const headerRef = useRef(null);
  const menuRef = useRef(null);
  const navRef = useRef(null);
  const groupRef = useRef(null);
  // What had focus just before the layout switched between wide and narrow.
  const before = useRef(null);
  const hiddenControl = useRef(null);

  const subscribe = useCallback((notify) => {
    const mq = window.matchMedia(COMPACT);
    const onChange = () => {
      const focused = hiddenControl.current || document.activeElement;
      before.current = {
        focused,
        inGroup: !!groupRef.current?.contains(focused),
        inNav: !!navRef.current?.contains(focused),
        onMenu: menuRef.current === focused,
      };
      hiddenControl.current = null;
      notify();
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const compact = useSyncExternalStore(subscribe, () => window.matchMedia(COMPACT).matches, () => false);

  // On narrow screens the language switch comes before the menu button in reading and tab order.
  useLayoutEffect(() => {
    const was = before.current;
    before.current = null;
    setOpen(false);
    if (!was) return;
    if (was.inGroup) was.focused.focus({ preventScroll: true });
    if (was.inNav && compact) menuRef.current.focus({ preventScroll: true });
    if (was.onMenu && !compact) navRef.current.querySelector('a').focus({ preventScroll: true });
  }, [compact]);

  useEffect(() => {
    const onClick = (e) => { if (!e.target.closest('#menu')) setOpen(false); };
    const onKey = (e) => {
      if (e.key === 'Escape' && menuRef.current.getAttribute('aria-expanded') === 'true') { setOpen(false); menuRef.current.focus(); }
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('click', onClick); document.removeEventListener('keydown', onKey); };
  }, []);

  const onBlur = (e) => {
    if (e.relatedTarget && !headerRef.current.contains(e.relatedTarget)) setOpen(false);
    // Some engines blur the active link as soon as a media query hides it.
    if (!e.relatedTarget && !e.target.getClientRects().length) {
      hiddenControl.current = e.target;
      requestAnimationFrame(() => { hiddenControl.current = null; });
    }
  };

  const logo = h('a', { key: 'logo', href: '#top', className: 'logo', 'aria-label': t['ui.home'] }, h(Use, { id: 'mark' }), 'GRDC');
  const menu = h('button', { key: 'menu', id: 'menu', ref: menuRef, 'aria-expanded': String(open), 'aria-controls': 'nav', onClick: () => setOpen((v) => !v) },
    `${t['ui.menu']} `, h('span'));
  const nav = h('nav', { key: 'nav', id: 'nav', ref: navRef, className: open ? 'open' : undefined, 'aria-label': t['nav.label'] },
    SECTIONS.map((name) => h('a', { key: name, href: `#${name}` }, h(NavIcon, { name }), h('span', null, h(Tr, null, t[`nav.${name}`])))));
  const languages = h('div', { key: 'languages', className: 'languages', ref: groupRef, role: 'group', 'aria-label': t['ui.language'] },
    h(Globe),
    locales.map((code) => h('button', { key: code, lang: code, 'aria-label': LANGUAGE_NAMES[code]?.[0] || code, 'aria-pressed': String(lang === code), onClick: () => onLanguage(code) },
      h('span', null, LANGUAGE_NAMES[code]?.[0] || code), h('b', null, LANGUAGE_NAMES[code]?.[1] || code.toUpperCase()))));

  return h('header', { ref: headerRef, onBlur }, compact ? [logo, languages, menu, nav] : [logo, menu, nav, languages]);
}
