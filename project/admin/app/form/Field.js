// One field of the content model as a row of the form: its label, its control, its hint and
// its error. Groups and lists are rows of their own kind and hold further fields, so Field,
// GroupField and ListField refer to each other.

import { createElement as h, useId } from 'react';
import { Icon } from '../ui/Icon.js';
import { Switch } from '../ui/bits.js';
import { L, t } from '../lib/i18n.js';
import { cx } from '../lib/util.js';
import { useForm } from './FormContext.js';
import { mayEdit } from './permissions.js';
import { Counter, DateControl, MultiSelectControl, NumberControl, SelectControl, SlugControl, TextControl } from './controls.js';
import { TagsControl } from './Tags.js';
import { RelationPicker } from './RelationPicker.js';
import { MediaPicker } from './MediaPicker.js';
import { LocalizedField } from './LocalizedField.js';
import { GroupField } from './GroupField.js';
import { ListField } from './ListField.js';
import { FieldError } from './FieldError.js';

const HALF_WIDTH = new Set(['select', 'date', 'number', 'boolean', 'email']);
const TEXT = new Set(['text', 'textarea', 'url', 'email']);

// obj: the object this field's value lives in; onObj(nextObj, path) reports that object changed.
// base: the path of obj ("" at the top); roles: who may change the fields of this branch.
export function Field({ field, obj, base, roles, onObj }) {
  const props = { field, obj, path: base ? `${base}.${field.name}` : field.name, roles: field.roles || roles, onObj };
  if (field.type === 'group') return h(GroupField, props);
  if (field.type === 'array' || field.type === 'blocks') return h(ListField, props);
  return h(FieldRow, props);
}

// The control of a field that holds one value for all languages.
function Control({ field, value, editable, a11y, onChange }) {
  const { refs, onRefs, slug } = useForm();
  const common = { field, value, disabled: !editable, a11y, onChange };
  // A control made of several buttons or boxes is named as a group.
  const group = { role: 'group', 'aria-label': a11y['aria-label'], 'aria-describedby': a11y['aria-describedby'] };
  switch (field.type) {
    case 'text': case 'textarea': case 'url': case 'email': return h(TextControl, common);
    case 'number': return h(NumberControl, common);
    case 'date': return h(DateControl, common);
    case 'boolean': return h(Switch, { checked: !!value, disabled: !editable, onChange }, L(field.label));
    case 'select': return h(SelectControl, common);
    case 'multiselect': return h(MultiSelectControl, { ...common, a11y: group });
    case 'slug': return h(SlugControl, { ...common, prefix: slug?.prefix, suggestion: slug?.suggestion });
    case 'tags': return h(TagsControl, common);
    case 'relation': return h(RelationPicker, { collection: field.relationTo, value, many: !!field.many, disabled: !editable, a11y: group, refs, onRefs, onChange });
    case 'media': return h(MediaPicker, { value, many: !!field.many, disabled: !editable, a11y: group, refs, onRefs, onChange });
    default: return h('div', { className: 'muted' }, `(${field.type})`);
  }
}

function FieldRow({ field, obj, path, roles, onObj }) {
  const { who, errorFor, revealed } = useForm();
  const uid = useId();
  const error = errorFor(path);
  const value = obj[field.name];
  const set = (next) => onObj({ ...obj, [field.name]: next }, path);
  const editable = mayEdit(who, field, null, roles);
  const helpId = field.help ? `${uid}h` : null;
  const errorId = `${uid}e`;
  // The visible label is a line of text beside the control, so each control is also named and
  // described for screen readers: its label (with the language), its hint and its error.
  const a11y = (locale = null) => ({
    'aria-label': locale ? `${L(field.label)} (${locale.toUpperCase()})` : L(field.label),
    'aria-required': field.required && (!locale || locale === who.defaultLocale) ? 'true' : undefined,
    'aria-describedby': [helpId, errorId].filter(Boolean).join(' '),
    'aria-invalid': error ? 'true' : undefined,
  });
  const ownLabel = !field.localized && field.type === 'boolean';
  const hidden = !!field.showIf && obj[field.showIf.field] !== field.showIf.equals && !revealed.has(path);

  return h('div', { className: cx('field', !field.localized && HALF_WIDTH.has(field.type) && 'is-half', error && 'has-error'), 'data-path': path, hidden },
    ownLabel ? null : h('div', { className: 'field-label' },
      h('span', null, L(field.label)),
      field.required ? h('span', { className: 'req', title: t('e.required') }, '*') : null,
      !field.localized && !editable && who.canEdit ? h('span', { className: 'field-lock', title: t('e.fieldForbidden') }, h(Icon, { name: 'lock', size: 13 })) : null,
      !field.localized && field.max && TEXT.has(field.type) ? h(Counter, { value, max: field.max }) : null),
    field.localized
      ? h(LocalizedField, { field, value, path, roles, a11y, onChange: set })
      : h(Control, { field, value, editable, a11y: a11y(), onChange: set }),
    field.help ? h('div', { className: 'field-help', id: helpId }, L(field.help)) : null,
    h(FieldError, { id: errorId, text: error }));
}
