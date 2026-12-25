// The upload area: drop photos on it or choose them with the button.

import { createElement as h, useRef, useState } from 'react';
import { Icon } from '../ui/Icon.js';
import { Button } from '../ui/Button.js';
import { useSession } from '../session.js';
import { t } from '../lib/i18n.js';
import { cx } from '../lib/util.js';

export function DropZone({ onFiles }) {
  const { config } = useSession();
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const onChange = () => {
    const files = [...input.current.files];
    input.current.value = '';
    if (files.length) onFiles(files);
  };
  const onDrop = (e) => {
    e.preventDefault();
    setOver(false);
    const files = [...(e.dataTransfer?.files || [])];
    if (files.length) onFiles(files);
  };
  return h('div', { className: cx('drop', over && 'is-over'), onDragOver: (e) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop },
    h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, hidden: true, ref: input, onChange }),
    h('div', { className: 'row', style: { justifyContent: 'center', marginBottom: '6px' } }, h(Icon, { name: 'upload', size: 20 })),
    h('div', null, h('b', null, t('dropHere'))),
    h('div', { className: 'muted', style: { fontSize: '12.5px', marginTop: '2px' } }, t('dropTypes', { mb: Math.round((config?.maxUploadBytes || 0) / 1048576) })),
    h('div', { style: { marginTop: '10px' } }, h(Button, { kind: 'dark', icon: 'upload', small: true, onClick: () => input.current.click() }, t('upload'))));
}
