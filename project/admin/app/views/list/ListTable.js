// A list as a table: one row per record, columns from the content model, sorting, selection.

import { createElement as h } from 'react';
import { Icon } from '../../ui/Icon.js';
import { useSession } from '../../session.js';
import { t, L, lang } from '../../lib/i18n.js';
import { fmtDate, relTime } from '../../lib/format.js';
import { go } from '../../lib/route.js';
import { fieldByPath } from '../../content/model.js';
import { StatusPill, LangBadges } from '../../content/status.js';

const OWN_COLUMNS = ['title', 'status', 'translation', 'updatedAt', 'createdAt'];
const SORTABLE_TYPES = ['select', 'number', 'date', 'text'];

const columnLabel = (def, col) => (OWN_COLUMNS.includes(col) ? t(`col.${col}`) : L(fieldByPath(def, col)?.label) || col);
function sortable(def, col) {
  if (col === 'title' || col === 'updatedAt' || col === 'createdAt') return true;
  const f = fieldByPath(def, col);
  return !col.includes('.') && SORTABLE_TYPES.includes(f?.type) && !f?.localized;
}
// The record's name in the language the admin is read in, when the record has one.
export const shownTitle = (item) => item.titles?.[lang()] || item.title;

function TitleCell({ item, refs, isMedia, trashed }) {
  const shown = shownTitle(item);
  const picture = item.cols.logo ? refs[item.cols.logo]?.url : isMedia ? item.cols.url : null;
  return h('div', { className: 'cell-title' },
    isMedia || item.cols.logo ? h('span', { className: 'thumb' }, picture ? h('img', { src: picture, alt: '', loading: 'lazy' }) : (shown || '?').trim()[0]?.toUpperCase()) : null,
    h('span', { className: 'grow', style: { minWidth: 0 } }, h('b', null, shown || t('untitled')),
      item.publishAt ? h('small', null, `${t('status.scheduled')}: ${fmtDate(item.publishAt, true)}`) : null),
    item.attention && !trashed ? h('span', { className: 'dot-attn', title: t('needsAttention') }) : null);
}

function Cell({ item, col, def, refs, isMedia, trashed }) {
  const { config } = useSession();
  if (col === 'title') return h(TitleCell, { item, refs, isMedia, trashed });
  if (col === 'status') return h(StatusPill, { item, def });
  if (col === 'translation') return h(LangBadges, { trState: item.trState });
  if (col === 'updatedAt') return h('span', { className: 'muted nowrap', title: `${fmtDate(item.updatedAt, true)} · ${item.updatedBy || ''}` }, relTime(item.updatedAt));
  if (col === 'createdAt') return h('span', { className: 'muted nowrap', title: fmtDate(item.createdAt, true) }, relTime(item.createdAt));
  const f = fieldByPath(def, col);
  const v = item.cols[col];
  if (!f) return null;
  if (f.type === 'boolean') return v ? h('span', { className: 'pill pill-ok pill-plain' }, h(Icon, { name: 'check', size: 13 }), t('yes')) : h('span', { className: 'muted' }, t('no'));
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return h('span', { className: 'muted' }, '·');
  if (f.options) return [].concat(v).map((x) => L(f.options.find((o) => o.value === x)?.label) || x).join(', ');
  if (f.type === 'relation') return [].concat(v).map((id) => refs[id]?.title || '?').join(', ');
  if (f.localized) return h('span', { className: 'truncate', style: { display: 'inline-block', maxWidth: '320px' } }, v[lang()] || v[config.defaultLocale] || '');
  if (f.type === 'date') return h('span', { className: 'nowrap' }, fmtDate(v));
  return String(v);
}

// sort: the column in force ("-name" for descending). selected: a Set of ids; onSelect(ids, on).
export function ListTable({ def, collection, items, refs, trashed, sort, onSort, selected, onSelect, canSelect }) {
  const isMedia = collection === 'media';
  const cols = (def.list?.columns || ['title']).filter((c) => !(trashed && c === 'status'));
  const allOn = items.every((i) => selected.has(i.id));
  const open = (id) => go(`#/c/${collection}/${id}`);
  return h('div', { className: 'table-wrap' }, h('table', { className: 'table' },
    h('thead', null, h('tr', null,
      canSelect ? h('th', { className: 'col-check' }, h('input', { type: 'checkbox', checked: allOn, 'aria-label': t('selectAll'), onChange: (e) => onSelect(items.map((i) => i.id), e.target.checked) })) : null,
      cols.map((c) => h('th', { key: c, 'aria-sort': sort === c ? 'ascending' : sort === `-${c}` ? 'descending' : undefined },
        sortable(def, c) ? h('button', { type: 'button', onClick: () => onSort(sort === c ? `-${c}` : c) }, columnLabel(def, c),
          sort === c ? h(Icon, { name: 'up', size: 13 }) : sort === `-${c}` ? h(Icon, { name: 'down', size: 13 }) : null) : columnLabel(def, c))))),
    h('tbody', null, items.map((it) => h('tr', {
      key: it.id, className: selected.has(it.id) ? 'is-selected' : '', tabIndex: 0,
      onClick: (e) => { if (!e.target.closest('input, a, button')) open(it.id); },
      onKeyDown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(it.id); },
    },
    canSelect ? h('td', { className: 'col-check' }, h('input', { type: 'checkbox', checked: selected.has(it.id), 'aria-label': shownTitle(it) || t('untitled'), onChange: (e) => onSelect([it.id], e.target.checked) })) : null,
    cols.map((c) => h('td', { key: c }, h(Cell, { item: it, col: c, def, refs, isMedia, trashed }))))))));
}
