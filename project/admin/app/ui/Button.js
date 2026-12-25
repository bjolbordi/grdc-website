// The one button of the admin. An action that takes time (it returns a promise) shows that it
// is working and cannot be pressed twice. `working` shows the same for work started elsewhere
// (a form's submit, for example).

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.js';
import { cx } from '../lib/util.js';

export function Button({ children, kind = '', icon = null, title = null, small = false, disabled = false, type = 'button', className = '', onClick = null, working = false, ...rest }) {
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const label = children ?? null;
  const press = (e) => {
    if (busy || !onClick) return;
    const result = onClick(e);
    if (result && typeof result.then === 'function') {
      setBusy(true);
      result.finally(() => { if (alive.current) setBusy(false); });
    }
  };
  return h('button', {
    className: cx('btn', kind && `btn-${kind}`, small && 'btn-sm', !label && 'btn-icon', (busy || working) && 'is-busy', className),
    type, disabled, title: title || undefined, 'aria-label': label ? undefined : title || undefined, onClick: press, ...rest,
  }, icon ? h(Icon, { name: icon, size: small ? 15 : 17 }) : null, label);
}

// A link that looks like a button.
export function LinkButton({ children, href, kind = '', icon = null, small = false, className = '', ...rest }) {
  return h('a', { className: cx('btn', kind && `btn-${kind}`, small && 'btn-sm', !children && 'btn-icon', className), href, ...rest },
    icon ? h(Icon, { name: icon, size: small ? 15 : 17 }) : null, children);
}
