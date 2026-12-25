// Signing in, and on the very first visit creating the first account.

import { createElement as h, useRef, useState } from 'react';
import { useSession } from '../session.js';
import { useTitle } from '../hooks.js';
import { Button } from '../ui/Button.js';
import { Segmented } from '../ui/bits.js';
import { t, lang, errorText, apiErrorText } from '../lib/i18n.js';
import { firstError } from '../lib/api.js';

function Field({ label, help = null, children }) {
  return h('label', { className: 'field' }, h('div', { className: 'field-label' }, label), children, help ? h('div', { className: 'field-help' }, help) : null);
}

export function AuthScreen() {
  const { needsSetup, config, signIn, setUiLang } = useSession();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const passRef = useRef(null);
  useTitle(t(needsSetup ? 'setupTitle' : 'loginTitle'));
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e?.preventDefault();
    if (working) return;
    setError('');
    setWorking(true);
    try {
      await signIn(needsSetup ? '/setup' : '/login', { email: form.email.trim(), password: form.password, name: form.name.trim(), uiLang: lang() });
    } catch (err) {
      const first = firstError(err);
      setError(first ? errorText(first) : apiErrorText(err));
      setWorking(false);
      passRef.current?.focus();
    }
  };

  return [
    h('div', { className: 'auth-side', key: 'side' },
      h('div', { className: 'auth-brand' }, h('span', { className: 'brand-mark' }), 'GRDC'),
      h('div', { className: 'auth-lead' }, h('h1', null, t('loginLead')), h('p', null, t('loginLeadText'))),
      h('div', null)),
    h('div', { className: 'auth-main', key: 'main' }, h('div', { className: 'auth-card' },
      h('h2', null, t(needsSetup ? 'setupTitle' : 'loginTitle')),
      h('p', { className: 'sub' }, t(needsSetup ? 'setupSub' : 'loginSub')),
      h('form', { noValidate: true, onSubmit: submit },
        h('div', { className: 'form-error', hidden: !error, role: 'alert' }, error),
        needsSetup ? h(Field, { label: t('name') }, h('input', { className: 'input', type: 'text', autoComplete: 'name', required: true, autoFocus: true, value: form.name, onChange: set('name') })) : null,
        h(Field, { label: t('email') }, h('input', { className: 'input', type: 'email', autoComplete: 'username', required: true, autoFocus: !needsSetup, value: form.email, onChange: set('email') })),
        h(Field, { label: t('password'), help: needsSetup ? t('passwordHint', { n: config.minPasswordLength }) : null },
          h('input', { className: 'input', type: 'password', autoComplete: needsSetup ? 'new-password' : 'current-password', required: true, ref: passRef, value: form.password, onChange: set('password') })),
        h(Button, { kind: 'primary', type: 'submit', working }, t(needsSetup ? 'setupButton' : 'signIn'))),
      h('div', { className: 'auth-foot' }, h('span', null, t('uiLanguage')),
        h(Segmented, { label: t('uiLanguage'), value: lang(), onChange: setUiLang, options: ['ka', 'en'].map((l) => ({ value: l, label: l.toUpperCase() })) })))),
  ];
}
