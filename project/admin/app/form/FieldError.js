// The message under a field. The element is always there (the control points to it by id);
// it is hidden while there is nothing to say.

import { createElement as h } from 'react';
import { Icon } from '../ui/Icon.js';

export function FieldError({ id = undefined, text }) {
  return h('div', { className: 'field-error', id, hidden: !text }, text ? h(Icon, { name: 'alert', size: 14 }) : null, text ? h('span', null, text) : null);
}
