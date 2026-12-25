// Quick find (Cmd/Ctrl+K): jump to a page of the admin or to a record by name.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Modal } from '../ui/Modal.js';
import { Icon } from '../ui/Icon.js';
import { useSession } from '../session.js';
import { useDebounced } from '../hooks.js';
import { get } from '../lib/api.js';
import { t, L } from '../lib/i18n.js';
import { navGroups } from './navigation.js';

const MAX = 14;

export function Finder({ onClose }) {
  const { schema } = useSession();
  const [text, setText] = useState('');
  const [found, setFound] = useState([]);
  const [active, setActive] = useState(0);
  const listRef = useRef(null);
  const q = useDebounced(text.trim(), 140);

  const places = navGroups(schema).flatMap((g) => g.items.map((it) => ({ label: it.label, hint: g.label, icon: it.icon, href: it.href })))
    .concat([{ label: t('dashboard'), hint: '', icon: 'home', href: '#/' }, { label: t('account'), hint: '', icon: 'users', href: '#/account' }]);

  useEffect(() => {
    let current = true;
    if (q.length < 2) { setFound([]); setActive(0); return undefined; }
    get(`/search?q=${encodeURIComponent(q)}`).then((res) => {
      if (!current) return;
      setFound(res.items.map((r) => ({ label: r.title || t('untitled'), hint: L(schema.collections[r.collection]?.singular), icon: schema.collections[r.collection]?.icon, href: `#/c/${r.collection}/${r.id}` })));
      setActive(0);
    }).catch(() => { if (current) setFound([]); });
    return () => { current = false; };
  }, [q]);

  const lower = q.toLowerCase();
  const items = [...found, ...places.filter((p) => !q || p.label.toLowerCase().includes(lower))].slice(0, MAX);
  const at = Math.min(active, Math.max(items.length - 1, 0));

  useEffect(() => { listRef.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at, items.length]);

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setActive((at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % Math.max(items.length, 1)); }
    if (e.key === 'Enter' && items[at]) { e.preventDefault(); location.hash = items[at].href; onClose(); }
  };

  return h(Modal, { title: '', top: true, size: 'mid', bare: true, onClose },
    h('div', { className: 'find-wrap' }, h(Icon, { name: 'search', size: 18 }),
      h('input', { className: 'find-input', type: 'search', placeholder: t('quickFindHint'), 'aria-label': t('quickFind'), autoFocus: true, value: text, onChange: (e) => { setText(e.target.value); setActive(0); }, onKeyDown })),
    h('div', { className: 'find-list', role: 'listbox', ref: listRef },
      items.length ? items.map((it, i) => h('a', { key: `${it.href}${i}`, className: `menu-item ${i === at ? 'is-active' : ''}`, href: it.href, role: 'option', 'aria-selected': i === at, onClick: onClose },
        h(Icon, { name: it.icon || 'file', size: 16 }), h('span', { className: 'grow truncate' }, it.label), h('span', { className: 'muted' }, it.hint || '')))
        : h('div', { className: 'menu-title' }, t('nothingFound'))),
    h('div', { className: 'find-hint' }, t('quickFindKeys')));
}
