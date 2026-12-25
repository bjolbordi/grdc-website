// A dropdown anchored to the button that opened it.
// items: { label, icon, onClick, danger, on, href, hint } | { sep: true } | { title }.
// search: an async function from typed text to items; the menu then starts with a search field.

import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon.js';
import { t } from '../lib/i18n.js';
import { cx } from '../lib/util.js';

export function Menu({ anchor, items, search = null, width = null, onClose }) {
  const ref = useRef(null);
  const [list, setList] = useState(items);
  const [place, setPlace] = useState(null);
  const timer = useRef(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => { setList(items); }, [items]);

  // Beside the anchor: below it when there is room, above it otherwise, never off the screen.
  useLayoutEffect(() => {
    const el = ref.current;
    const r = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - el.offsetWidth - 8));
    const topSide = r.bottom + 6 + el.offsetHeight > window.innerHeight - 8 ? Math.max(8, r.top - el.offsetHeight - 6) : r.bottom + 6;
    setPlace({ left: `${left}px`, top: `${topSide}px` });
  }, [anchor, list]);

  useEffect(() => {
    const el = ref.current;
    const shut = () => close.current();
    const onDown = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) shut(); };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); shut(); anchor.focus(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const stops = [...el.querySelectorAll('.menu-item')];
      const i = stops.indexOf(document.activeElement);
      (stops[(i + (e.key === 'ArrowDown' ? 1 : -1) + stops.length) % stops.length] || stops[0])?.focus();
    };
    const start = setTimeout(() => {
      document.addEventListener('mousedown', onDown, true);
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', shut);
      window.addEventListener('hashchange', shut);
      (search ? el.querySelector('input') : el.querySelector('.menu-item'))?.focus();
    }, 0);
    return () => {
      clearTimeout(start);
      clearTimeout(timer.current);
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', shut);
      window.removeEventListener('hashchange', shut);
    };
  }, [anchor]);

  const onSearch = (e) => {
    const q = e.target.value;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => setList(await search(q)), 160);
  };

  const entry = (it, i) => {
    if (it.sep) return h('div', { className: 'menu-sep', key: i });
    if (it.title) return h('div', { className: 'menu-title', key: i }, it.title);
    return h(it.href ? 'a' : 'button', {
      key: i, className: cx('menu-item', it.danger && 'is-danger', it.on && 'is-on'), type: it.href ? undefined : 'button', href: it.href || undefined, role: 'menuitem',
      onClick: () => { close.current(); if (it.onClick) it.onClick(); },
    }, it.icon ? h(Icon, { name: it.icon, size: 16 }) : null, h('span', { className: 'grow truncate' }, it.label),
    it.hint ? h('span', { className: 'muted' }, it.hint) : null, it.on ? h('span', { className: 'tick' }, h(Icon, { name: 'check', size: 15 })) : null);
  };

  return createPortal(
    h('div', { className: 'menu', role: 'menu', ref, style: { minWidth: width ? `${width}px` : undefined, ...(place || { visibility: 'hidden' }) } },
      search ? h('div', { className: 'menu-search' }, h('input', { className: 'input', type: 'search', placeholder: t('search'), 'aria-label': t('search'), onChange: onSearch })) : null,
      list.length ? list.map(entry) : h('div', { className: 'menu-title menu-empty' }, t('nothingFound'))),
    document.body);
}
