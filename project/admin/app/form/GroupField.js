// Several fields under one heading, stored together as one object.

import { createElement as h } from 'react';
import { Button } from '../ui/Button.js';
import { L, t } from '../lib/i18n.js';
import { useForm } from './FormContext.js';
import { mayRestructure } from './permissions.js';
import { Field } from './Field.js';

export function GroupField({ field, obj, path, roles, onObj }) {
  const { who, today } = useForm();
  const value = obj[field.name] || {};
  const set = (next, changed) => onObj({ ...obj, [field.name]: next }, changed);
  // "Verified" is a statement with a date: one press says both.
  const stamp = field.name === 'verification' && mayRestructure(who, roles)
    ? h(Button, { small: true, kind: 'dark', icon: 'shield', onClick: () => set({ ...value, verified: true, verifiedOn: today }, `${path}.verified`) }, t('markVerifiedToday')) : null;
  return h('div', { className: 'group', 'data-path': path },
    h('div', { className: 'group-head' }, h('span', { className: 'grow' }, L(field.label)), stamp),
    h('div', { className: 'group-body' }, h('div', { className: 'form is-nested' },
      field.fields.map((f) => h(Field, { key: f.name, field: f, obj: value, base: path, roles, onObj: set })))));
}
