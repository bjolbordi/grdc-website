// The photo library as a grid of cards.

import { createElement as h } from 'react';
import { useSession } from '../../session.js';
import { t, L, lang } from '../../lib/i18n.js';
import { relTime } from '../../lib/format.js';
import { Thumb } from '../../media/Thumb.js';

export function MediaGrid({ def, items }) {
  const { config } = useSession();
  const first = config.defaultLocale;
  const field = (name) => def.fields.find((f) => f.name === name);
  return h('div', { className: 'grid-media' }, items.map((it) => h('a', { key: it.id, className: 'media-card', href: `#/c/media/${it.id}`, style: { textDecoration: 'none' } },
    h(Thumb, { url: it.cols.url, alt: it.cols.alt?.[first] || '' }),
    it.cols.rightsCleared ? null : h('span', { className: 'pill pill-warn pill-plain flag', title: t('attn.rightsOpen') }, t('rightsOpenShort')),
    h('div', { className: 'meta' },
      h('div', { className: 'truncate' }, it.cols.alt?.[lang()] || it.cols.alt?.[first]
        || (it.cols.decorative ? h('span', { className: 'muted' }, L(field('decorative')?.label)) : h('span', { className: 'pill pill-warn pill-plain' }, t('noAlt')))),
      h('div', { className: 'muted truncate' }, [L(field('kind')?.options?.find((o) => o.value === it.cols.kind)?.label), relTime(it.updatedAt)].filter(Boolean).join(' · '))))));
}
