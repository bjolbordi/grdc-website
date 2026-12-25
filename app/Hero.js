// The opening: company name on the left, the gallery of featured projects on the right.

import { createElement as h, Fragment, useRef, useState } from '../vendor/react.js?v=8152baac9846';
import { Use } from './icons.js?v=ad7c0f04cc0c';
import { two, focusOf, srcSetOf, useSwipe, HERO_SIZES } from './util.js?v=ad7c0f04cc0c';
import { Tr, langKey } from './lang.js?v=ad7c0f04cc0c';

// One line of the heading. A word between *asterisks* is set in italics; the last line is underlined.
// `lead` is the space that separates a line from the break before it.
function Line({ text, last, lead }) {
  const parts = (value) => value.split('*').map((part, i) => (i % 2 ? h('em', { key: i }, part) : part)).filter((p) => p !== '');
  return last ? h(Fragment, null, lead || null, h('span', null, parts(text))) : parts(lead + text);
}

export function Title({ lines }) {
  return h('h1', null, h(Tr, null, lines.map((text, i) => h(Fragment, { key: i },
    h(Line, { text, last: i === lines.length - 1, lead: i ? ' ' : '' }), i < lines.length - 1 ? h('br') : null))));
}

export function Hero({ t, lang, page, slides, kinds }) {
  const [current, setCurrent] = useState(0);
  const galleryRef = useRef(null);
  const count = slides.length;
  const index = count ? ((current % count) + count) % count : 0;
  const show = (i) => { if (count) setCurrent(((i % count) + count) % count); };
  useSwipe(galleryRef, (delta) => show(index + delta));
  const p = slides[index];
  const image = p?.image;

  return h('div', { className: 'hero' },
    h('div', { className: 'intro' },
      h('p', { className: 'label' }, h(Tr, null, page.sector)),
      h(Title, { lines: page.heroLines }),
      h('a', { className: 'cta', href: '#projects' }, `${t['hero.explore']} `, h(Use, { id: 'arrow' }))),
    h('section', { className: 'gallery', ref: galleryRef, 'aria-label': t['hero.gallery'] },
      h('div', { id: 'pictures' }, image ? h('img', {
        key: image.src, alt: image.alt[lang] || '', style: { objectPosition: focusOf(image) },
        srcSet: srcSetOf(image), sizes: HERO_SIZES, src: image.src, fetchPriority: 'high',
      }) : null),
      h('div', { className: 'caption' },
        h('div', { 'aria-live': 'polite', 'aria-atomic': 'true' },
          h('small', { id: 'number' }, h(Fragment, { key: langKey(lang, index) }, p ? `${two(index + 1)} / ${two(count)}   ${kinds[image?.kind] || ''}` : '')),
          h('h2', { id: 'featured' }, h(Fragment, { key: langKey(lang, index) }, p ? p.name[lang] : ''))),
        h('div', { className: 'controls' },
          h('button', { 'aria-label': t['ui.prevImage'], onClick: () => show(index - 1) }, h(Use, { id: 'arrow' })),
          h('button', { 'aria-label': t['ui.nextImage'], onClick: () => show(index + 1) }, h(Use, { id: 'arrow' }))))));
}
