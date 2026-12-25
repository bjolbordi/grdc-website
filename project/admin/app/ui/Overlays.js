// What any part of the admin may ask for without drawing it itself: a short message (toast),
// a yes-or-no question (confirm) and a dropdown beside a button (menu).
//
//   const { toast, confirm, menu } = useOverlays();
//   toast('Saved');  toast('Could not save', 'bad');
//   if (await confirm({ title, text, confirm: 'Delete', danger: true })) ...
//   menu(event.currentTarget, items, { width: 240 });

import { createContext, createElement as h, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon.js';
import { Button } from './Button.js';
import { Modal } from './Modal.js';
import { Menu } from './Menu.js';
import { t } from '../lib/i18n.js';

const MAX_TOASTS = 4;
const OverlayContext = createContext(null);
export const useOverlays = () => useContext(OverlayContext);

function Toasts({ list }) {
  return createPortal(list.map((x) => h('div', { key: x.id, className: `toast is-${x.kind}${x.out ? ' is-out' : ''}` },
    h(Icon, { name: x.kind === 'bad' ? 'alert' : 'check', size: 17 }), h('span', null, x.message))), document.getElementById('toasts'));
}

function Confirm({ title, text, confirm, danger, extra, onAnswer }) {
  return h(Modal, {
    title, onClose: () => onAnswer(false),
    actions: [
      h(Button, { key: 'no', onClick: () => onAnswer(false) }, t('cancel')),
      h(Button, { key: 'yes', kind: danger ? 'danger' : 'primary', onClick: () => onAnswer(true) }, confirm || t('confirm')),
    ],
  }, h('div', { className: 'stack' }, text ? h('p', { className: 'muted' }, text) : null, extra || null));
}

export function OverlayProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [question, setQuestion] = useState(null);
  const [dropdown, setDropdown] = useState(null);
  const seq = useRef(0);

  const toast = useCallback((message, kind = 'ok', ms = 3600) => {
    const id = ++seq.current;
    // A burst of messages shows its latest few; a screen full of them says nothing.
    setToasts((list) => [...list, { id, message, kind, out: false }].slice(-MAX_TOASTS));
    setTimeout(() => {
      setToasts((list) => list.map((x) => (x.id === id ? { ...x, out: true } : x)));
      setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), 220);
    }, ms);
  }, []);

  const confirm = useCallback((options) => new Promise((resolve) => {
    setQuestion({ ...options, onAnswer: (yes) => { setQuestion(null); resolve(yes); } });
  }), []);

  const menu = useCallback((anchor, items, options = {}) => {
    setDropdown({ anchor, items, ...options, key: ++seq.current });
  }, []);

  const value = useMemo(() => ({ toast, confirm, menu }), [toast, confirm, menu]);
  return h(OverlayContext, { value },
    children,
    h(Toasts, { list: toasts }),
    question ? h(Confirm, question) : null,
    dropdown ? h(Menu, { ...dropdown, onClose: () => setDropdown((cur) => (cur && cur.key === dropdown.key ? null : cur)) }) : null);
}
