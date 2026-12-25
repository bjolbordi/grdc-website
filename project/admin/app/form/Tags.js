// A list of short words: type one and press Enter or a comma; Backspace takes the last one away.

import { createElement as h, useRef, useState } from 'react';
import { Icon } from '../ui/Icon.js';
import { t } from '../lib/i18n.js';

export function TagsControl({ value, disabled, a11y, onChange }) {
  const list = value || [];
  const [text, setText] = useState('');
  const input = useRef(null);
  const commit = () => {
    const parts = text.split(',').map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    setText('');
    onChange([...list, ...parts.filter((p, i) => !list.includes(p) && parts.indexOf(p) === i)]);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(); }
    else if (e.key === 'Backspace' && !text && list.length) onChange(list.slice(0, -1));
  };
  return h('div', { className: `tags-box ${disabled ? 'is-disabled' : ''}`, onClick: () => input.current.focus() },
    list.map((tag, i) => h('span', { className: 'tag', key: tag }, tag,
      disabled ? null : h('button', { type: 'button', 'aria-label': `${t('remove')}: ${tag}`, onClick: (e) => { e.stopPropagation(); onChange(list.filter((_, j) => j !== i)); } }, h(Icon, { name: 'x', size: 13 })))),
    h('input', { type: 'text', placeholder: t('tagsHint'), disabled, ref: input, value: text, onChange: (e) => setText(e.target.value), onKeyDown, onBlur: commit, 'aria-label': t('add'), ...a11y }));
}
