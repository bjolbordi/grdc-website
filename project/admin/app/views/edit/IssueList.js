// A short list of things to look at in the form. Each line leads to its field.
// items: [{ path, locale, code, ... }] as the server sends them; tone: 'bad' or 'warn'.

import { createElement as h } from 'react';
import { Icon } from '../../ui/Icon.js';
import { errorText } from '../../lib/i18n.js';

export function IssueList({ items, tone, labelOf, onFocus, style = undefined }) {
  return h('ul', { className: 'checklist', style }, items.map((e, i) => h('li', { key: i },
    h('span', { className: `ic-${tone}` }, h(Icon, { name: tone === 'bad' ? 'x' : 'alert', size: 15 })),
    h('button', { type: 'button', onClick: () => onFocus(e) }, `${labelOf(e.path)}: ${e.locale ? `${e.locale.toUpperCase()}: ` : ''}${errorText(e)}`))));
}
