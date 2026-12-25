// Staff accounts: who may sign in, with which role. Adding, changing, a new password, switching off.

import { createElement as h, useRef, useState } from 'react';
import { useSession } from '../session.js';
import { useOverlays } from '../ui/Overlays.js';
import { useLoad, useTitle } from '../hooks.js';
import { Icon } from '../ui/Icon.js';
import { Button } from '../ui/Button.js';
import { Modal } from '../ui/Modal.js';
import { Empty, Skeleton, Switch } from '../ui/bits.js';
import { FormError, FormField, useFocusFirstError, useFormErrors } from '../ui/FormField.js';
import { get, post, put } from '../lib/api.js';
import { t, lang, apiErrorText } from '../lib/i18n.js';
import { fmtDate, relTime } from '../lib/format.js';
import { go } from '../lib/route.js';
import { cx } from '../lib/util.js';
import { ViewError, forbidden } from './ViewError.js';

// A password a person can read out and type: no look-alike letters.
function newPassword() {
  const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint32Array(16)), (n) => abc[n % abc.length]).join('');
}

// A password shown in clear, because the person setting it has to hand it over.
function PasswordInput({ value, label, onChange }) {
  const { toast } = useOverlays();
  const input = useRef(null);
  const copy = async () => { try { await navigator.clipboard.writeText(value); toast(t('copied')); } catch { /* the field stays selectable */ } };
  return h('div', { className: 'row' },
    h('input', { className: 'input mono', type: 'text', value, autoComplete: 'off', spellCheck: false, 'aria-label': label, ref: input, onChange: (e) => onChange(e.target.value) }),
    h(Button, { small: true, icon: 'bolt', onClick: () => { onChange(newPassword()); setTimeout(() => input.current?.select(), 0); } }, t('generate')),
    h(Button, { small: true, icon: 'copy', title: t('copy'), onClick: copy }));
}

// user: the account to change, or null for a new one.
function UserDialog({ user, roles, onSaved, onClose }) {
  const { config } = useSession();
  const { toast } = useOverlays();
  const others = config.locales.filter((l) => l !== config.defaultLocale);
  const [form, setForm] = useState(() => ({ name: user?.name || '', email: user?.email || '', role: user?.role || (roles.includes('editor') ? 'editor' : roles[0]),
    locales: user?.locales || [], active: user ? user.active : true, password: user ? '' : newPassword() }));
  const problems = useFormErrors(['name', 'email', 'role', 'locales', 'password']);
  const box = useRef(null);
  useFocusFirstError(box, problems);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const toggleLocale = (l, on) => setForm((f) => ({ ...f, locales: on ? [...new Set([...f.locales, l])] : f.locales.filter((x) => x !== l) }));

  const save = async () => {
    const input = { name: form.name.trim(), email: form.email.trim(), role: form.role, locales: form.role === 'translator' ? form.locales : [] };
    try {
      if (user) await put(`/users/${user.id}`, { ...input, active: form.active });
      else await post('/users', { ...input, password: form.password, uiLang: lang() });
      toast(user ? t('saved') : t('userCreated'));
      onSaved();
    } catch (err) { problems.show(err); }
  };

  return h(Modal, {
    title: user ? t('editUser') : t('newUser'), onClose,
    actions: [h(Button, { key: 'no', onClick: onClose }, t('cancel')), h(Button, { key: 'yes', kind: 'primary', onClick: save }, user ? t('save') : t('create'))],
  }, h('div', { className: 'stack', style: { gap: '14px' }, ref: box },
    h(FormError, { text: problems.general }),
    h(FormField, { label: t('name'), error: problems.of('name') }, h('input', { className: 'input', type: 'text', value: form.name, maxLength: 80, onChange: set('name') })),
    h(FormField, { label: t('email'), error: problems.of('email') }, h('input', { className: 'input', type: 'email', value: form.email, autoComplete: 'off', onChange: set('email') })),
    h(FormField, { label: t('role'), error: problems.of('role'), help: t(`roleHelp.${form.role}`) },
      h('select', { className: 'select', value: form.role, onChange: set('role') }, roles.map((r) => h('option', { key: r, value: r }, t(`role.${r}`))))),
    h(FormField, { as: 'div', label: t('languages'), help: t('languagesHint'), error: problems.of('locales'), hidden: form.role !== 'translator' },
      h('div', { className: 'checks' }, others.map((l) => h('label', { key: l }, h('input', { type: 'checkbox', checked: form.locales.includes(l), onChange: (e) => toggleLocale(l, e.target.checked) }), t(l))))),
    user ? h(Switch, { checked: form.active, onChange: (active) => setForm((f) => ({ ...f, active })) }, t('active'))
      : h(FormField, { as: 'div', label: t('password'), error: problems.of('password'), help: `${t('passwordHint', { n: config.minPasswordLength })} ${t('passwordGiveHint')}` },
        h(PasswordInput, { value: form.password, label: t('password'), onChange: (password) => setForm((f) => ({ ...f, password })) }))));
}

function PasswordDialog({ user, onSaved, onClose }) {
  const { toast } = useOverlays();
  const [password, setPassword] = useState(newPassword);
  const problems = useFormErrors(['password']);
  const save = async () => {
    try { await post(`/users/${user.id}/password`, { password }); toast(t('passwordChangedOther'), 'ok', 6000); onSaved(); } catch (err) { problems.show(err); }
  };
  return h(Modal, {
    title: `${t('resetPassword')}: ${user.name}`, onClose,
    actions: [h(Button, { key: 'no', onClick: onClose }, t('cancel')), h(Button, { key: 'yes', kind: 'primary', onClick: save }, t('save'))],
  }, h('div', { className: 'stack', style: { gap: '14px' } },
    h(FormError, { text: problems.general }),
    h(FormField, { as: 'div', label: t('newPassword'), help: t('passwordGiveHint'), error: problems.of('password') },
      h(PasswordInput, { value: password, label: t('newPassword'), onChange: setPassword }))));
}

function UserRow({ user, isMe, onEdit, onPassword, onPatch }) {
  const { menu, confirm } = useOverlays();
  const open = () => { if (user.canManage) onEdit(); else if (isMe) go('#/account'); };
  const deactivate = async () => {
    if (await confirm({ title: `${t('deactivate')}: ${user.name}`, text: t('deactivateText'), confirm: t('deactivate'), danger: true })) onPatch({ active: false });
  };
  const actions = user.canManage ? [
    { label: t('edit'), icon: 'edit', onClick: onEdit },
    { label: t('resetPassword'), icon: 'lock', onClick: onPassword },
    user.locked ? { label: t('unlock'), icon: 'check', onClick: () => onPatch({ unlock: true }) } : null,
    { sep: true },
    user.active ? { label: t('deactivate'), icon: 'x', danger: true, onClick: deactivate } : { label: t('activate'), icon: 'check', onClick: () => onPatch({ active: true }) },
  ].filter(Boolean) : [];
  return h('tr', { className: user.active ? '' : 'is-off', tabIndex: 0, onClick: (e) => { if (!e.target.closest('button, a')) open(); }, onKeyDown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(); } },
    h('td', null, h('div', { className: 'cell-title' }, h('span', { className: 'avatar' }, (user.name || '?').trim()[0].toUpperCase()),
      h('span', { className: 'grow', style: { minWidth: 0 } }, h('b', null, user.name, isMe ? h('span', { className: 'muted', style: { fontWeight: 400 } }, ` (${t('you')})`) : null), h('small', null, user.email)))),
    h('td', null, h('span', { className: cx('pill pill-plain', user.role === 'owner' && 'pill-accent') }, t(`role.${user.role}`)),
      user.role === 'translator' ? h('span', { className: 'row', style: { gap: '4px', marginTop: '4px' } }, (user.locales || []).map((l) => h('span', { className: 'lang', key: l }, l))) : null),
    h('td', null, user.lastLoginAt ? h('span', { className: 'muted nowrap', title: fmtDate(user.lastLoginAt, true) }, relTime(user.lastLoginAt)) : h('span', { className: 'muted' }, t('never'))),
    h('td', null, !user.active ? h('span', { className: 'pill' }, t('inactive')) : user.locked ? h('span', { className: 'pill pill-warn' }, t('locked')) : h('span', { className: 'pill pill-ok' }, t('active'))),
    h('td', { style: { textAlign: 'right', width: '56px' } }, actions.length ? h(Button, { kind: 'ghost', icon: 'dots', small: true, title: t('more'), onClick: (e) => menu(e.currentTarget, actions, { width: 220 }) }) : null));
}

function Accounts() {
  const { user: me, schema, can } = useSession();
  const { toast } = useOverlays();
  const { data, error, reload } = useLoad(() => get('/users'), []);
  const [dialog, setDialog] = useState(null); // { kind: 'edit' | 'password', user }
  const close = () => setDialog(null);
  const saved = () => { close(); reload(); };
  const patch = async (user, input) => {
    try { await put(`/users/${user.id}`, input); toast(t('saved')); reload(); } catch (err) { toast(apiErrorText(err), 'bad'); }
  };

  return [
    h('div', { className: 'page-head', key: 'head' },
      h('div', { className: 'grow' }, h('h1', { className: 'page-title' }, t('users')), h('p', { className: 'page-sub' }, t('usersIntro'))),
      h('a', { className: 'btn', href: '/api/admin/export', download: '' }, h(Icon, { name: 'download', size: 17 }), t('exportAll')),
      can.manageRoles.length ? h(Button, { kind: 'primary', icon: 'plus', onClick: () => setDialog({ kind: 'edit', user: null }) }, t('newUser')) : null),
    h('div', { className: 'card', key: 'body' },
      error && !data ? h(Empty, { icon: 'alert', title: apiErrorText(error) })
        : !data ? h(Skeleton, { rows: 5 })
          : [
            h('div', { className: 'table-wrap', key: 'table' }, h('table', { className: 'table' },
              h('thead', null, h('tr', null, h('th', null, t('name')), h('th', null, t('role')), h('th', null, t('lastLogin')), h('th', null, t('state')), h('th', null, ''))),
              h('tbody', null, data.items.map((u) => h(UserRow, { key: u.id, user: u, isMe: u.id === me.id, onEdit: () => setDialog({ kind: 'edit', user: u }),
                onPassword: () => setDialog({ kind: 'password', user: u }), onPatch: (input) => patch(u, input) }))))),
            h('div', { className: 'card-foot', key: 'roles' }, h('dl', { className: 'kv', style: { gridTemplateColumns: 'minmax(120px, auto) minmax(0, 1fr)' } },
              schema.roles.map((r) => [h('dt', { key: `t${r}` }, h('b', null, t(`role.${r}`))), h('dd', { key: `d${r}`, className: 'muted', style: { textAlign: 'left' } }, t(`roleHelp.${r}`))]))),
          ]),
    dialog?.kind === 'edit' ? h(UserDialog, { key: 'edit', user: dialog.user, roles: can.manageRoles, onSaved: saved, onClose: close }) : null,
    dialog?.kind === 'password' ? h(PasswordDialog, { key: 'password', user: dialog.user, onSaved: saved, onClose: close }) : null,
  ];
}

export function Users() {
  const { can } = useSession();
  useTitle(t('users'));
  return can.users ? h(Accounts) : h(ViewError, { error: forbidden() });
}
