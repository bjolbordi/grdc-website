// A photo in its square frame, or a placeholder when there is none.

import { createElement as h } from 'react';
import { Icon } from '../ui/Icon.js';

export function Thumb({ url, alt = '' }) {
  return h('div', { className: 'ph' }, url ? h('img', { src: url, alt, loading: 'lazy' }) : h(Icon, { name: 'image', size: 22 }));
}
