// The simple controls of a form: one line or several of text, a number, a date, a choice,
// several choices, an address part (slug). Each takes its value and reports the next one.
// `a11y` carries the name, description and error state the row gives its control.

import { createElement as h } from 'react';
import { AutoTextarea } from '../ui/AutoTextarea.js';
import { L, t } from '../lib/i18n.js';
import { count } from '../lib/util.js';

// "12/80" beside a text with a limit.
export function Counter({ value, max }) {
  const n = count(value);
  return h('span', { className: `count${n > max ? ' is-over' : ''}` }, `${n}/${max}`);
}

export function TextControl({ field, value, disabled, locale = null, a11y, onChange }) {
  const shared = { value: value ?? '', disabled, lang: locale || undefined, onChange: (e) => onChange(e.target.value), ...a11y };
  if (field.type === 'textarea') return h(AutoTextarea, { className: 'textarea', rows: field.max > 1000 ? 8 : 3, spellCheck: true, ...shared });
  return h('input', {
    className: 'input', type: 'text', spellCheck: false, ...shared,
    inputMode: field.type === 'url' ? 'url' : field.type === 'email' ? 'email' : undefined,
    placeholder: field.type === 'url' ? 'https://' : undefined,
  });
}

export function NumberControl({ field, value, disabled, a11y, onChange }) {
  return h('input', { className: 'input', type: 'number', value: value ?? '', disabled, min: field.min ?? undefined, max: field.max ?? undefined, step: 'any',
    onChange: (e) => onChange(e.target.value === '' ? null : Number(e.target.value)), ...a11y });
}

export function DateControl({ value, disabled, a11y, onChange }) {
  return h('input', { className: 'input', type: 'date', value: value || '', disabled, onChange: (e) => onChange(e.target.value || null), ...a11y });
}

export function SelectControl({ field, value, disabled, a11y, onChange }) {
  return h('select', { className: 'select', disabled, value: value ?? '', onChange: (e) => onChange(e.target.value || null), ...a11y },
    field.required && value ? null : h('option', { value: '' }, '·'),
    field.options.map((o) => h('option', { key: o.value, value: o.value }, L(o.label))));
}

export function MultiSelectControl({ field, value, disabled, a11y, onChange }) {
  const cur = new Set(value || []);
  const toggle = (v, on) => { if (on) cur.add(v); else cur.delete(v); onChange(field.options.map((o) => o.value).filter((x) => cur.has(x))); };
  return h('div', { className: 'checks', ...a11y }, field.options.map((o) => h('label', { key: o.value },
    h('input', { type: 'checkbox', checked: cur.has(o.value), disabled, onChange: (e) => toggle(o.value, e.target.checked) }), L(o.label))));
}

// prefix: the part of the address before the slug; suggestion: what the slug becomes if left empty.
export function SlugControl({ value, disabled, prefix, suggestion, a11y, onChange }) {
  return h('div', { className: 'slug-wrap' },
    prefix ? h('span', { className: 'slug-prefix', title: prefix }, prefix) : null,
    h('input', { className: 'input', type: 'text', value: value || '', disabled, spellCheck: false, autoCapitalize: 'off',
      placeholder: suggestion || t('slugAuto'), onChange: (e) => onChange(e.target.value.trim() || null), ...a11y }));
}
