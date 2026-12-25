// A filter as a chip: its name, the value in force, and a menu of the values it can take.
// options: [{ value, label, icon }]. onPick(value) with null for "all".

import { createElement as h } from 'react';
import { Icon } from './Icon.js';
import { useOverlays } from './Overlays.js';
import { t } from '../lib/i18n.js';
import { cx } from '../lib/util.js';

export function FilterChip({ label, value = null, options, onPick }) {
  const { menu } = useOverlays();
  const on = value != null && value !== '';
  const open = (e) => {
    if (e.target.closest('.chip-x')) return;
    menu(e.currentTarget, [
      { label: t('all'), on: !on, onClick: () => onPick(null) },
      { sep: true },
      ...options.map((o) => ({ label: o.label, icon: o.icon, on: o.value === value, onClick: () => onPick(o.value) })),
    ]);
  };
  return h('button', { className: cx('chip', on && 'is-on'), type: 'button', 'aria-haspopup': 'menu', onClick: open },
    on ? `${label}: ${options.find((o) => o.value === value)?.label || value}` : label,
    on ? h('span', { className: 'chip-x', role: 'button', 'aria-label': t('clear'), onClick: () => onPick(null) }, h(Icon, { name: 'x', size: 13 })) : h(Icon, { name: 'chevDown', size: 14 }));
}
