// The signed-in person's own account: name, language of the interface, password.

import { createElement as h, useRef, useState } from 'react';
import { useSession } from '../session.js';
import { useOverlays } from '../ui/Overlays.js';
import { useTitle } from '../hooks.js';
import { Icon } from '../ui/Icon.js';
import { Button } from '../ui/Button.js';
import { Segmented } from '../ui/bits.js';
import { FormError, FormField, useFocusFirstError, useFormErrors } from '../ui/FormField.js';
import { post, put } from '../lib/api.js';
import { t, lang } from '../lib/i18n.js';

// A card that is a form: a heading, fields, and one Save button that shows it is working.
function CardForm({ icon, title, onSubmit, children }) {
  const [working, setWorking] = useState(false);
  const box = useRef(null);
  const submit = async (e) => {
    e.preventDefault();
    if (working) return;
    setWorking(true);
    try { await onSubmit(); } finally { if (box.current) setWorking(false); }
  };
  return h('form', { className: 'card span-6', noValidate: true, onSubmit: submit, ref: box },
    h('div', { className: 'card-head' }, h(Icon, { name: icon, size: 17 }), h('h3', null, title)),
    h('div', { className: 'card-body stack', style: { gap: '14px' } }, children),
    h('div', { className: 'card-foot' }, h(Button, { kind: 'primary', icon: 'save', type: 'submit', working }, t('save'))));
}

function Profile() {
  const { user, setUser, setUiLang } = useSession();
  const { toast } = useOverlays();
  const [name, setName] = useState(user.name);
  const [uiLang, pickLang] = useState(lang());
  const problems = useFormErrors(['name']);
  const box = useRef(null);
  useFocusFirstError(box, problems);
  const save = async () => {
    try {
      setUser(await put('/me', { name: name.trim(), uiLang }));
      problems.clear();
      toast(t('saved'));
      setUiLang(uiLang);
    } catch (err) { problems.show(err); }
  };
  return h(CardForm, { icon: 'users', title: t('profile'), onSubmit: save }, h('div', { className: 'stack', style: { gap: '14px' }, ref: box },
    h(FormError, { text: problems.general }),
    h(FormField, { label: t('name'), error: problems.of('name') }, h('input', { className: 'input', type: 'text', value: name, maxLength: 80, onChange: (e) => setName(e.target.value) })),
    h(FormField, { label: t('email') }, h('input', { className: 'input', type: 'email', value: user.email, disabled: true, readOnly: true })),
    h(FormField, { as: 'div', label: t('role') }, h('div', { className: 'row' }, h('span', { className: 'pill pill-plain pill-accent' }, t(`role.${user.role}`)), h('span', { className: 'muted' }, t(`roleHelp.${user.role}`)))),
    h(FormField, { as: 'div', label: t('uiLanguage') }, h(Segmented, { label: t('uiLanguage'), value: uiLang, onChange: pickLang, options: ['ka', 'en'].map((l) => ({ value: l, label: t(l) })) }))));
}

function Password() {
  const { config } = useSession();
  const { toast } = useOverlays();
  const empty = { current: '', password: '', again: '' };
  const [form, setForm] = useState(empty);
  const problems = useFormErrors(['current', 'password', 'again']);
  const box = useRef(null);
  useFocusFirstError(box, problems);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const save = async () => {
    problems.clear();
    if (form.password !== form.again) { problems.show({ data: { errors: [{ path: 'again', code: 'passwordMismatch' }] } }); return; }
    try {
      await post('/me/password', { current: form.current, password: form.password });
      setForm(empty);
      toast(t('passwordChanged'));
    } catch (err) { problems.show(err); }
  };
  const field = (key, label, autoComplete, help = null) => h(FormField, { label, help, error: problems.of(key) },
    h('input', { className: 'input', type: 'password', autoComplete, value: form[key], onChange: set(key) }));
  return h(CardForm, { icon: 'lock', title: t('resetPassword'), onSubmit: save }, h('div', { className: 'stack', style: { gap: '14px' }, ref: box },
    h(FormError, { text: problems.general }),
    field('current', t('currentPassword'), 'current-password'),
    field('password', t('newPassword'), 'new-password', t('passwordHint', { n: config.minPasswordLength })),
    field('again', t('repeatPassword'), 'new-password')));
}

export function Account() {
  const { user } = useSession();
  useTitle(t('account'));
  return [
    h('div', { className: 'page-head', key: 'head' }, h('div', { className: 'grow' }, h('h1', { className: 'page-title' }, t('account')), h('p', { className: 'page-sub' }, user.email))),
    h('div', { className: 'dash', key: 'forms' }, h(Profile), h(Password)),
  ];
}
