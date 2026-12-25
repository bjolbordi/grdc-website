// The short wording of the visitor site (menu, buttons, form messages), per language.
// A wording that differs from the one the site came with is marked and can be put back.

import { createElement as h, useState } from 'react';
import { useSession } from '../session.js';
import { useOverlays } from '../ui/Overlays.js';
import { useDebounced, useLoad, useShortcut, useTitle } from '../hooks.js';
import { Button } from '../ui/Button.js';
import { AutoTextarea } from '../ui/AutoTextarea.js';
import { Empty, Notice, SearchBox, Skeleton, Switch } from '../ui/bits.js';
import { FieldError } from '../form/FieldError.js';
import { get, put } from '../lib/api.js';
import { t, errorText, apiErrorText } from '../lib/i18n.js';
import { useLeaveGuard } from '../lib/route.js';
import { cx } from '../lib/util.js';
import { ViewError, forbidden } from './ViewError.js';

const GROUPS = ['nav', 'ui', 'hero', 'project', 'kind', 'form', 'page'];
const groupOf = (key) => (GROUPS.includes(key.split('.')[0]) ? key.split('.')[0] : 'other');
// "{name}" and the like: parts the site fills in, which a wording must keep.
const placeholders = (text) => [...String(text || '').matchAll(/\{(\w+)\}/g)].map((m) => m[0]);
const lostIn = (original, written) => placeholders(original).filter((ph) => written && !written.includes(ph));

// The wording in force: what was changed in the admin, else what the site came with.
const inForce = ({ defaults, overrides }, locales) => Object.fromEntries(Object.keys(defaults).map((key) =>
  [key, Object.fromEntries(locales.map((l) => [l, overrides[key]?.[l] || defaults[key][l] || '']))]));

function StringRow({ name, locales, value, original, changed, mayEdit, onChange, onReset }) {
  const lost = locales.flatMap((l) => lostIn(original[l], value[l]).map((ph) => `${l.toUpperCase()}: ${t('strPlaceholderLost', { ph })}`));
  return h('div', { className: cx('str-row', changed && 'is-changed'), 'data-key': name },
    h('div', { className: 'str-key' }, name, h(FieldError, { text: lost.join(' · ') })),
    locales.map((l) => h('div', { key: l }, h('div', { className: 'row', style: { marginBottom: '4px' } }, h('span', { className: 'lang' }, l)),
      h(AutoTextarea, { className: 'textarea', rows: 1, lang: l, maxHeight: 200, style: { minHeight: '38px' }, value: value[l], disabled: !mayEdit(l),
        placeholder: original[l] || '', 'aria-label': `${name} ${l}`, onChange: (e) => onChange(l, e.target.value) }))),
    h('div', null, changed && locales.some(mayEdit) ? h(Button, { kind: 'ghost', icon: 'undo', small: true, title: t('strReset'), onClick: onReset }) : null));
}

function Wording({ loaded }) {
  const { user, config, can } = useSession();
  const { toast, confirm } = useOverlays();
  const { locales, defaultLocale: first } = config;
  const [source, setSource] = useState(loaded);
  const [values, setValues] = useState(() => inForce(loaded, locales));
  const [dirty, setDirty] = useState(false);
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [text, setText] = useState('');
  const needle = useDebounced(text.trim().toLowerCase(), 200);
  const { defaults } = source;
  useLeaveGuard(dirty);

  const mayEdit = (l) => can.stringsFull || (user.role === 'translator' && l !== first && (user.locales || []).includes(l));
  const isChanged = (key) => locales.some((l) => values[key][l] !== (defaults[key][l] || ''));
  const change = (key, l, written) => { setValues((cur) => ({ ...cur, [key]: { ...cur[key], [l]: written } })); setDirty(true); };
  const reset = (key) => {
    setValues((cur) => ({ ...cur, [key]: Object.fromEntries(locales.map((l) => [l, mayEdit(l) ? defaults[key][l] || '' : cur[key][l]])) }));
    setDirty(true);
  };

  const save = async () => {
    const anyLost = Object.keys(defaults).some((key) => locales.some((l) => lostIn(defaults[key][l], values[key][l]).length));
    if (anyLost && !(await confirm({ title: t('save'), text: t('strLostConfirm'), confirm: t('save') }))) return;
    try {
      const res = await put('/strings', { strings: values });
      setSource(res);
      setValues(inForce(res, locales));
      setDirty(false);
      toast(t('saved'));
    } catch (err) {
      const refusal = err.data?.errors?.[0] || err.data?.denied?.[0];
      toast(refusal ? `${refusal.path}: ${errorText(refusal)}` : apiErrorText(err), 'bad', 6000);
    }
  };
  useShortcut('s', () => { if (dirty) save(); });

  const keys = Object.keys(defaults).filter((key) => (!onlyChanged || isChanged(key))
    && (!needle || key.toLowerCase().includes(needle) || locales.some((l) => values[key][l].toLowerCase().includes(needle))));
  const readOnly = !locales.some(mayEdit);

  return [
    h('div', { className: 'edit-bar', key: 'bar' },
      h('div', { className: 'grow', style: { minWidth: '220px' } }, h('h1', { className: 'edit-title' }, t('strings'))),
      readOnly ? null : h(Button, { kind: 'primary', icon: 'save', disabled: !dirty, onClick: save }, t('save'))),
    h('p', { className: 'page-sub', style: { margin: '0 0 14px' }, key: 'intro' }, t('strIntro')),
    h('div', { className: 'toolbar', key: 'toolbar' },
      h(SearchBox, { value: text, placeholder: t('search'), label: t('search'), onChange: setText }),
      h(Switch, { checked: onlyChanged, onChange: setOnlyChanged }, t('strOnlyChanged'))),
    readOnly ? h(Notice, { key: 'role', icon: 'lock', style: { marginBottom: '14px' } }, h('span', null, t('readOnlyRole'))) : null,
    h('div', { key: 'list' }, keys.length ? [...GROUPS, 'other'].map((group) => {
      const mine = keys.filter((key) => groupOf(key) === group);
      return mine.length ? h('section', { className: 'card str-group', key: group },
        h('div', { className: 'card-head' }, h('h3', { className: 'grow' }, t(`strGroup.${group}`)), h('span', { className: 'muted' }, mine.length)),
        mine.map((key) => h(StringRow, { key, name: key, locales, value: values[key], original: defaults[key], changed: isChanged(key), mayEdit,
          onChange: (l, written) => change(key, l, written), onReset: () => reset(key) }))) : null;
    }) : h('div', { className: 'card' }, h(Empty, { icon: 'search', title: t('nothingFound'), text: t('strNothing') }))),
  ];
}

export function Strings() {
  const { can } = useSession();
  const { data, error } = useLoad(() => get('/strings'), []);
  useTitle(t('strings'));
  if (!can.strings) return h(ViewError, { error: forbidden() });
  if (error) return h(ViewError, { error });
  if (!data) return h('div', { className: 'card' }, h(Skeleton, { rows: 8 }));
  return h(Wording, { loaded: data });
}
