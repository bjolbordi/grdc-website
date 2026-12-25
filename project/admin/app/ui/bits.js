// Small presentational pieces used all over the admin.

import { createElement as h } from 'react';
import { Icon } from './Icon.js';
import { cx } from '../lib/util.js';

// What a page shows when there is nothing to list, or when it could not be loaded.
export function Empty({ icon, title, text = '', children = null }) {
  return h('div', { className: 'empty' }, h('div', { className: 'empty-icon' }, h(Icon, { name: icon, size: 24 })), h('h4', null, title), text ? h('p', null, text) : null, children);
}

// Grey lines in place of content that is on its way.
export function Skeleton({ rows = 6 }) {
  return h('div', { className: 'card-body stack' }, Array.from({ length: rows }, (_, i) => h('div', { key: i, className: 'skeleton', style: { width: `${90 - (i % 3) * 18}%` } })));
}

// A boxed remark: neutral, a warning (`warn`) or an error (`bad`).
export function Notice({ icon = 'info', tone = '', role = undefined, style = undefined, children }) {
  return h('div', { className: cx('notice-box', tone && `is-${tone}`), role, style }, h(Icon, { name: icon, size: 16 }), children);
}

// Two or three choices side by side. options: [{ value, label, title }].
export function Segmented({ label, options, value, isOn = null, onChange }) {
  return h('div', { className: 'seg', role: 'group', 'aria-label': label }, options.map((o) => h('button', {
    key: o.value, type: 'button', title: o.title, className: (isOn ? isOn(o.value) : o.value === value) ? 'is-on' : '', onClick: () => onChange(o.value),
  }, o.label)));
}

// An on/off switch with its label.
export function Switch({ checked, disabled = false, onChange, children }) {
  return h('label', { className: 'switch' },
    h('input', { type: 'checkbox', checked: !!checked, disabled, onChange: (e) => onChange(e.target.checked) }),
    h('span', { className: 'switch-track' }), h('span', { className: 'switch-label' }, children));
}

// A titled box of the side column.
export function Panel({ title = null, children }) {
  return h('section', { className: 'card panel' }, h('div', { className: 'card-body' }, title ? h('h4', null, title) : null, children));
}

// A search field with its magnifier and a clear button.
export function SearchBox({ value, placeholder, label, onChange, clearLabel = null, style = undefined, inputRef = undefined }) {
  return h('div', { className: 'search', style }, h(Icon, { name: 'search', size: 16 }),
    h('input', { className: 'input', type: 'search', value, placeholder, 'aria-label': label, ref: inputRef, onChange: (e) => onChange(e.target.value) }),
    clearLabel ? h('button', { className: 'search-clear', type: 'button', 'aria-label': clearLabel, hidden: !value, onClick: () => onChange('', true) }, h(Icon, { name: 'x', size: 14 })) : null);
}
