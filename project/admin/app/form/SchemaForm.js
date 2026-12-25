// The form drawn from the content model. One component serves every collection and every
// global: tabs, fields, text per language, groups, lists of items, and the server's validation
// messages placed on the rows they belong to.
//
//   h(SchemaForm, { ref, def, data, onChange, who, view, refs, onRefs, translation, today, slug, errors })
//
// data is never changed in place: onChange(nextData, path) receives a new object and the path
// that changed. errors is the list made by placeErrors() (see errors.js).
// ref.current.focusPath(path) brings a field into view: its tab, its list item, the control.

import { createElement as h, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { L, t } from '../lib/i18n.js';
import { cx } from '../lib/util.js';
import { FormContext } from './FormContext.js';
import { Field } from './Field.js';
import { rowOf, rowPaths, tabOf } from './errors.js';

const NO_ERRORS = [];
const FIRST_CONTROL = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])';

export function SchemaForm({ ref, def, data, onChange, who, view, refs, onRefs, translation = null, today, slug = null, errors = NO_ERRORS, initialTab = null }) {
  const tabs = def.tabs?.length ? def.tabs : null;
  const keys = tabs ? tabs.map((x) => x.key) : ['main'];
  const tabKey = (field) => (tabs ? (keys.includes(field.tab) ? field.tab : keys[0]) : 'main');

  const [tab, setTab] = useState(() => (keys.includes(initialTab) ? initialTab : keys[0]));
  const [opened, setOpened] = useState({});
  const [revealed, setRevealed] = useState(() => new Set());
  const [target, setTarget] = useState(null);
  // Rows edited since these errors arrived: their message has done its work.
  const [edited, setEdited] = useState({ since: errors, rows: new Set() });
  const rootRef = useRef(null);

  const standing = useMemo(() => {
    const done = edited.since === errors ? edited.rows : new Set();
    return errors.filter((e) => !done.has(e.row));
  }, [errors, edited]);
  const messages = useMemo(() => {
    const byRow = new Map();
    for (const e of standing) if (e.row) byRow.set(e.row, [...(byRow.get(e.row) || []), e.text]);
    return new Map([...byRow].map(([row, texts]) => [row, [...new Set(texts)].join(' · ')]));
  }, [standing]);

  const change = (next, path) => {
    if (messages.has(path)) setEdited((cur) => ({ since: errors, rows: new Set([...(cur.since === errors ? cur.rows : []), path]) }));
    onChange(next, path);
  };

  const focusPath = (path) => {
    const row = rowOf(rowPaths(def.fields, data), path);
    if (!row) return false;
    const items = row.split('.').filter((seg) => seg[0] === '#').map((seg) => [seg.slice(1), true]);
    if (tabs) setTab(tabOf(def, row));
    if (items.length) setOpened((cur) => ({ ...cur, ...Object.fromEntries(items) }));
    setRevealed((cur) => new Set(cur).add(row));
    setTarget({ row });
    return true;
  };
  useImperativeHandle(ref, () => ({ focusPath }));

  // After the page has caught up with focusPath or with a new list item: show it and put the cursor in it.
  useEffect(() => {
    if (!target) return undefined;
    const root = rootRef.current;
    if (target.item) { root.querySelector(`[data-item="${target.item}"] :is(input, textarea)`)?.focus(); return undefined; }
    const row = root.querySelector(`[data-path="${CSS.escape(target.row)}"]`);
    if (!row) return undefined;
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const timer = setTimeout(() => row.querySelector(FIRST_CONTROL)?.focus({ preventScroll: true }), 150);
    return () => clearTimeout(timer);
  }, [target]);

  const context = {
    who, view, refs, onRefs, translation, today, slug, revealed,
    errorFor: (path) => messages.get(path) || null,
    isOpen: (id, byDefault) => opened[id] ?? byDefault,
    toggleItem: (id, open) => setOpened((cur) => ({ ...cur, [id]: open })),
    openItem: (id) => { setOpened((cur) => ({ ...cur, [id]: true })); setTarget({ item: id }); },
  };

  return h(FormContext, { value: context }, h('div', { ref: rootRef },
    tabs ? h('div', { className: 'tabs', role: 'tablist' }, tabs.map((x) => {
      const n = standing.filter((e) => e.tab === x.key).length;
      return h('button', { key: x.key, className: cx('tab', x.key === tab && 'is-on'), type: 'button', role: 'tab', 'aria-selected': x.key === tab, onClick: () => setTab(x.key) },
        L(x.label), n ? h('span', { className: 'tab-err' }, n) : null);
    })) : null,
    keys.map((key) => {
      const fields = def.fields.filter((f) => tabKey(f) === key);
      return h('div', { key, className: 'form', 'data-tab': key, role: tabs ? 'tabpanel' : undefined, hidden: key !== tab },
        fields.length ? fields.map((f) => h(Field, { key: f.name, field: f, obj: data, base: '', roles: null, onObj: change }))
          : h('div', { className: 'muted' }, t('noItems')));
    })));
}
