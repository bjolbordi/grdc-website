// One photo or several, chosen from the library. A photo without a description says so.
// refs: what the form knows about the photos it points to ({ id: { url, alt, title } }).
// a11y: the name and description of the whole control (it is a group of buttons).

import { createElement as h, useState } from 'react';
import { Icon } from '../ui/Icon.js';
import { Button } from '../ui/Button.js';
import { t } from '../lib/i18n.js';
import { MediaLibrary } from '../media/MediaLibrary.js';
import { Thumb } from '../media/Thumb.js';

export function MediaPicker({ value, many = false, disabled = false, a11y = null, refs, onRefs, onChange }) {
  const [choosing, setChoosing] = useState(false);
  const ids = many ? value || [] : value ? [value] : [];
  const set = (next) => onChange(many ? next : next[0] || null);
  const onChoose = (chosen) => {
    setChoosing(false);
    if (!chosen.length) return;
    onRefs(Object.fromEntries(chosen.map((m) => [m.id, { title: m.title, url: m.url, alt: m.alt, collection: 'media' }])));
    set(many ? [...new Set([...ids, ...chosen.map((m) => m.id)])] : [chosen[0].id]);
  };
  const pick = () => setChoosing(true);
  return h('div', { className: 'media-pick', ...a11y },
    ids.map((id, i) => {
      const ref = refs[id] || {};
      return h('div', { className: 'mp', key: id },
        h('a', { href: `#/c/media/${id}`, title: ref.alt || ref.title || t('open') }, h(Thumb, { url: ref.url, alt: ref.alt || '' })),
        ref.alt ? null : h('span', { className: 'pill pill-warn pill-plain mp-warn' }, t('noAlt')),
        disabled ? null : h('button', { type: 'button', 'aria-label': t('remove'), title: t('remove'), onClick: () => set(ids.filter((_, j) => j !== i)) }, h(Icon, { name: 'x', size: 13 })));
    }),
    !disabled && (many || !ids.length) ? h('button', { type: 'button', className: 'media-add', onClick: pick }, h('span', null, h(Icon, { name: 'plus', size: 20 })), t('chooseImage')) : null,
    !disabled && !many && ids.length ? h(Button, { small: true, onClick: pick }, t('change')) : null,
    disabled && !ids.length ? h('span', { className: 'muted' }, t('notChosen')) : null,
    choosing ? h(MediaLibrary, { multiple: many, onChoose, onClose: () => setChoosing(false) }) : null);
}
