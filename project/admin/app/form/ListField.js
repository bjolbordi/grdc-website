// A list of items, each a small form of its own: add, remove, reorder, fold. A "blocks" list
// holds items of several kinds; the kind is chosen when an item is added.

import { createElement as h } from 'react';
import { Icon } from '../ui/Icon.js';
import { Button } from '../ui/Button.js';
import { useOverlays } from '../ui/Overlays.js';
import { L, t } from '../lib/i18n.js';
import { clone, cx, newItemId } from '../lib/util.js';
import { itemFields } from '../content/model.js';
import { useForm } from './FormContext.js';
import { mayRestructure } from './permissions.js';
import { Field } from './Field.js';
import { FieldError } from './FieldError.js';

// What a folded item is called: the text of its naming field, in the language being edited.
function itemTitle(field, item, view, defaultLocale) {
  const key = field.itemLabel || itemFields(field, item)[0]?.name;
  const v = key ? item[key] : null;
  const text = v && typeof v === 'object' ? v[view.locale] || v[defaultLocale] : v;
  return text ? String(text).slice(0, 80) : t('untitled');
}

function newItem(field, blockType) {
  const item = { id: newItemId() };
  if (blockType) item.blockType = blockType;
  for (const f of itemFields(field, item)) {
    if (f.default !== undefined) item[f.name] = clone(f.default);
    else if (f.type === 'boolean') item[f.name] = false;
  }
  return item;
}

function Item({ field, item, title, open, path, roles, first, last, canChange, onToggle, onMove, onRemove, onItem }) {
  return h('div', { className: cx('item', !open && 'is-closed'), 'data-item': item.id },
    h('div', { className: 'item-head', onClick: (e) => { if (!e.target.closest('button')) onToggle(); } },
      h('button', { type: 'button', className: 'chev', 'aria-expanded': open, 'aria-label': title, onClick: onToggle }, h(Icon, { name: 'chevDown', size: 16 })),
      field.type === 'blocks' ? h('span', { className: 'item-type' }, L(field.blocks[item.blockType]?.label)) : null,
      h('b', { className: 'truncate' }, title),
      canChange ? [
        h(Button, { key: 'up', kind: 'ghost', icon: 'up', small: true, title: t('moveUp'), disabled: first, onClick: () => onMove(-1) }),
        h(Button, { key: 'down', kind: 'ghost', icon: 'down', small: true, title: t('moveDown'), disabled: last, onClick: () => onMove(1) }),
        h(Button, { key: 'remove', kind: 'ghost', icon: 'trash', small: true, title: t('remove'), onClick: onRemove }),
      ] : null),
    h('div', { className: 'item-body' }, h('div', { className: 'form is-nested' },
      itemFields(field, item).map((f) => h(Field, { key: f.name, field: f, obj: item, base: `${path}.#${item.id}`, roles, onObj: onItem })))));
}

export function ListField({ field, obj, path, roles, onObj }) {
  const { who, view, errorFor, isOpen, toggleItem, openItem } = useForm();
  const { menu } = useOverlays();
  const list = obj[field.name] || [];
  const canChange = mayRestructure(who, roles);
  const full = !!field.maxItems && list.length >= field.maxItems;
  const setList = (next, changed = path) => onObj({ ...obj, [field.name]: next }, changed);

  const move = (i, by) => { const next = [...list]; next.splice(i + by, 0, next.splice(i, 1)[0]); setList(next); };
  const add = (blockType = null) => {
    if (full) return;
    const item = newItem(field, blockType);
    setList([...list, item]);
    openItem(item.id);
  };
  const adder = field.type === 'blocks'
    ? h(Button, { icon: 'plus', small: true, onClick: (e) => menu(e.currentTarget, Object.entries(field.blocks).map(([key, b]) => ({ label: L(b.label), onClick: () => add(key) }))) }, t('addBlock'))
    : h(Button, { icon: 'plus', small: true, onClick: () => add() }, t('addItem'));

  return h('div', { className: 'field', 'data-path': path },
    h('div', { className: 'field-label' }, h('span', null, L(field.label)), field.required ? h('span', { className: 'req' }, '*') : null,
      field.maxItems ? h('span', { className: 'count' }, `${list.length}/${field.maxItems}`) : null),
    field.help ? h('div', { className: 'field-help', style: { margin: '0 0 8px' } }, L(field.help)) : null,
    h('div', { className: 'items' },
      list.length ? null : h('div', { className: 'muted', style: { padding: '4px 2px' } }, t('noItems')),
      list.map((item, i) => {
        const open = isOpen(item.id, list.length <= 2);
        return h(Item, {
          key: item.id, field, item, open, path, roles, canChange, first: i === 0, last: i === list.length - 1,
          title: itemTitle(field, item, view, who.defaultLocale),
          onToggle: () => toggleItem(item.id, !open), onMove: (by) => move(i, by), onRemove: () => setList(list.filter((x) => x.id !== item.id)),
          onItem: (next, changed) => setList(list.map((x) => (x.id === item.id ? next : x)), changed),
        });
      })),
    h('div', { style: { marginTop: '10px' } }, canChange && !full ? adder : null),
    h(FieldError, { text: errorFor(path) }));
}
