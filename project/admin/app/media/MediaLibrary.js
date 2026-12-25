// The photo library in a dialog: search, upload, and choose one photo or several.
// onChoose receives [{ id, title, url, alt }]; onClose closes without a choice.

import { createElement as h, useState } from 'react';
import { Modal } from '../ui/Modal.js';
import { Button } from '../ui/Button.js';
import { Empty, SearchBox } from '../ui/bits.js';
import { useOverlays } from '../ui/Overlays.js';
import { useSession } from '../session.js';
import { useDebounced, useLoad } from '../hooks.js';
import { get, qs } from '../lib/api.js';
import { t, lang } from '../lib/i18n.js';
import { cx } from '../lib/util.js';
import { DropZone } from './DropZone.js';
import { Thumb } from './Thumb.js';
import { uploadMany } from './upload.js';

export function MediaLibrary({ multiple = false, onChoose, onClose }) {
  const { config, can } = useSession();
  const { toast } = useOverlays();
  const [text, setText] = useState('');
  const [picked, setPicked] = useState(() => new Map());
  const q = useDebounced(text, 220);
  const { data, reload } = useLoad(() => get(`/c/media${qs({ q, limit: 60, sort: '-updatedAt' })}`), [q]);
  const first = config.defaultLocale;
  const asChoice = (it) => ({ id: it.id, title: it.title, url: it.cols.url, alt: it.cols.alt?.[first] || '' });

  const toggle = (it) => {
    if (!multiple) { onChoose([asChoice(it)]); return; }
    setPicked((cur) => { const next = new Map(cur); if (next.has(it.id)) next.delete(it.id); else next.set(it.id, asChoice(it)); return next; });
  };
  const onFiles = async (files) => { if ((await uploadMany(files, toast)).length) reload(); };

  return h(Modal, {
    title: t('mediaLibrary'), size: 'wide', onClose,
    actions: multiple
      ? [h(Button, { key: 'no', onClick: onClose }, t('cancel')), h(Button, { key: 'yes', kind: 'primary', onClick: () => onChoose([...picked.values()]) }, t('choose'))]
      : [h(Button, { key: 'no', onClick: onClose }, t('cancel'))],
  }, h('div', { className: 'stack' },
    h(SearchBox, { value: text, placeholder: t('search'), label: t('search'), onChange: setText, style: { maxWidth: 'none' } }),
    can.collections.media.create ? h(DropZone, { onFiles }) : null,
    h('div', { className: 'grid-media', style: { padding: '0' } },
      data && !data.items.length ? h('div', { style: { gridColumn: '1 / -1' } }, h(Empty, { icon: 'image', title: t('nothingFound') })) : null,
      (data?.items || []).map((it) => h('button', { key: it.id, type: 'button', className: cx('media-card', picked.has(it.id) && 'is-picked'), onClick: () => toggle(it) },
        h(Thumb, { url: it.cols.url, alt: it.cols.alt?.[first] || '' }),
        h('div', { className: 'meta truncate' }, it.cols.alt?.[lang()] || it.cols.alt?.[first] || h('span', { className: 'muted' }, t('noAlt'))))))));
}
