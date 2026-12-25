// The small hand-written forms of the admin (an account, a password): a labelled field with its
// hint and its error, and the bookkeeping that puts the server's refusals under the right field.
//
//   const problems = useFormErrors();
//   try { await post(...) } catch (err) { problems.show(err); }
//   h(FormError, { text: problems.general })
//   h(FormField, { label, error: problems.of('email') }, h('input', ...))

import { createElement as h, useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from './Icon.js';
import { cx } from '../lib/util.js';
import { errorText, apiErrorText } from '../lib/i18n.js';

// A field holding one control is a <label>, so the text names the control. A field with several
// controls (as: 'div') names them itself.
export function FormField({ label, help = null, error = null, as = 'label', hidden = false, children }) {
  return h(as, { className: cx('field', error && 'has-error'), hidden },
    h('div', { className: 'field-label' }, label), children,
    help ? h('div', { className: 'field-help' }, help) : null,
    h('div', { className: 'field-error', hidden: !error, role: error ? 'alert' : undefined }, error ? h(Icon, { name: 'alert', size: 14 }) : null, error ? h('span', null, error) : null));
}

// A refusal that belongs to no field of the form.
export function FormError({ text }) {
  return h('div', { className: 'form-error', hidden: !text, role: 'alert' }, text);
}

// names: the fields this form shows. A refusal about any other value is shown as the general one.
export function useFormErrors(names) {
  const [state, setState] = useState({ fields: {}, general: '' });
  const clear = useCallback(() => setState({ fields: {}, general: '' }), []);
  const show = useCallback((err) => {
    const errors = err?.data?.errors || [];
    const fields = {};
    for (const e of errors) if (names.includes(e.path) && !fields[e.path]) fields[e.path] = errorText(e);
    const placed = Object.keys(fields).length > 0;
    setState({ fields, general: placed ? '' : errors[0] ? errorText(errors[0]) : apiErrorText(err) });
    return placed ? Object.keys(fields)[0] : null;
  }, [names.join(',')]);
  return useMemo(() => ({ general: state.general, of: (name) => state.fields[name] || null, show, clear }), [state, show, clear]);
}

// When a refusal lands on a field, the cursor goes to the first such field inside `container`.
export function useFocusFirstError(container, problems) {
  useEffect(() => { container.current?.querySelector('.field.has-error :is(input, select)')?.focus(); }, [problems]);
}
