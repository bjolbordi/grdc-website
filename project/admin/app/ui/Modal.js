// A dialog over the page, and its narrow sibling that slides in from the right (Drawer).
// Both keep the keyboard inside, close on Escape or a click beside them, and give the focus back
// to where it was.

import { createElement as h, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button.js';
import { t } from '../lib/i18n.js';
import { cx } from '../lib/util.js';

let open = 0;
// Is any dialog open? Page-wide shortcuts stand down while one is.
export const anyOverlay = () => open > 0;

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

// Shared behaviour of everything that covers the page.
function useOverlay(overlayRef, boxRef, onClose, focusFirst) {
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const previous = document.activeElement;
    open++;
    const onKey = (e) => {
      const overlays = document.querySelectorAll('.overlay');
      if (overlays[overlays.length - 1] !== overlayRef.current) return;
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const stops = [...boxRef.current.querySelectorAll(FOCUSABLE)].filter((x) => !x.disabled && x.offsetParent !== null);
      if (!stops.length) return;
      if (e.shiftKey && document.activeElement === stops[0]) { e.preventDefault(); stops[stops.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === stops[stops.length - 1]) { e.preventDefault(); stops[0].focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    const timer = setTimeout(() => focusFirst(boxRef.current)?.focus(), 30);
    return () => {
      open--;
      clearTimeout(timer);
      document.removeEventListener('keydown', onKey, true);
      if (previous && previous.focus && previous.isConnected) previous.focus();
    };
  }, []);
}

const firstField = (box) => box.querySelector('[autofocus], input:not([type=hidden]), textarea, select')
  || box.querySelector('.modal-foot .btn-primary, .modal-foot .btn') || box.querySelector('button');

// actions: buttons of the foot, as elements. head: `false` for a dialog that draws its own top.
export function Modal({ title = '', size = '', top = false, onClose, actions = null, bare = false, children }) {
  const overlayRef = useRef(null);
  const boxRef = useRef(null);
  useOverlay(overlayRef, boxRef, onClose, firstField);
  return createPortal(
    h('div', { className: cx('overlay', top && 'is-top'), ref: overlayRef, onMouseDown: (e) => { if (e.target === overlayRef.current) onClose(); } },
      h('div', { className: cx('modal', size && `is-${size}`), role: 'dialog', 'aria-modal': 'true', 'aria-label': title, ref: boxRef },
        bare ? children : [
          title ? h('div', { className: 'modal-head', key: 'head' }, h('h3', null, title), h(Button, { kind: 'ghost', icon: 'x', small: true, title: t('close'), onClick: () => onClose() })) : null,
          h('div', { className: 'modal-body', key: 'body' }, children),
          actions ? h('div', { className: 'modal-foot', key: 'foot' }, actions) : null,
        ])),
    document.body);
}

export function Drawer({ title, onClose, children }) {
  const overlayRef = useRef(null);
  const boxRef = useRef(null);
  useOverlay(overlayRef, boxRef, onClose, (box) => box.querySelector('.modal-head button'));
  return createPortal(
    h('div', { className: 'overlay', ref: overlayRef, onMouseDown: (e) => { if (e.target === overlayRef.current) onClose(); } },
      h('aside', { className: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, ref: boxRef },
        h('div', { className: 'modal-head' }, h('h3', null, title), h(Button, { kind: 'ghost', icon: 'x', small: true, title: t('close'), onClick: () => onClose() })),
        h('div', { className: 'modal-body grow' }, children))),
    document.body);
}

// Run something once, a moment after a dialog's content is on the page (focus a field, for example).
export function useAfterOpen(fn) {
  useEffect(() => { const timer = setTimeout(fn, 30); return () => clearTimeout(timer); }, []);
}
