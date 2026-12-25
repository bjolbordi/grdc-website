// The expanded view of one project: its images, notes and sources, in a modal dialog.

import { createElement as h, useEffect, useRef, useState } from '../vendor/react.js?v=8152baac9846';
import { Use, Cross } from './icons.js?v=6b26e8b36b10';
import { two, useSwipe } from './util.js?v=6b26e8b36b10';

export function ProjectDialog({ t, lang, projects, kinds, opened, onAdvance, onClose }) {
  const dialogRef = useRef(null);
  const frameRef = useRef(null);
  const thumbsRef = useRef(null);
  const dismissRef = useRef(null);
  // `opened` is { index, turn }: the same project opened again still counts as a new opening,
  // and every opening starts at the first image.
  const [chosen, setChosen] = useState({ turn: 0, n: 0 });
  const project = opened ? projects[opened.index % projects.length] : null;
  const album = project ? [project.image, ...project.frames].filter(Boolean) : [];
  const photo = opened && chosen.turn === opened.turn ? chosen.n : 0;
  const active = album.length ? ((photo % album.length) + album.length) % album.length : 0;
  const select = (n) => { if (album.length) setChosen({ turn: opened.turn, n: ((n % album.length) + album.length) % album.length }); };

  useEffect(() => {
    if (!opened) return;
    const dialog = dialogRef.current;
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    dismissRef.current.focus({ preventScroll: true });
  }, [opened]);

  useSwipe(frameRef, (delta) => { if (album.length > 1) select(active + delta); });

  const onKeyDown = (e) => {
    if (!e.target.closest('#album,#dismiss') || album.length < 2 || e.altKey || e.metaKey || e.ctrlKey) return;
    const dest = { ArrowRight: active + 1, ArrowLeft: active - 1, Home: 0, End: album.length - 1 }[e.key];
    if (typeof dest !== 'number') return;
    e.preventDefault();
    const next = ((dest % album.length) + album.length) % album.length;
    select(next);
    if (e.target.closest('#thumbs')) thumbsRef.current.children[next]?.focus();
  };

  const shown = album[active];
  const total = projects.length;
  return h('dialog', { id: 'project', ref: dialogRef, 'aria-labelledby': 'projectTitle', onKeyDown, onClose },
    h('div', { className: 'bar' },
      h('small', { id: 'folio' }, project ? `${two((opened.index % total) + 1)} / ${two(total)}    ${project.place[lang]}` : ''),
      h('button', { id: 'dismiss', ref: dismissRef, autoFocus: true, onClick: () => dialogRef.current.close() }, h('span', null, t['project.close']), h(Cross))),
    h('div', { className: 'spread' },
      h('div', { id: 'album' },
        h('div', { id: 'frame', ref: frameRef }, shown ? h('img', { key: shown.src, alt: shown.alt[lang] || '', src: shown.src }) : null),
        h('div', { className: 'reader' },
          h('small', { id: 'legend', 'aria-live': 'polite' }, shown ? `${album.length > 1 ? `${active + 1} / ${album.length}    ` : ''}${kinds[shown.kind] || ''}` : ''),
          h('div', { className: 'controls', hidden: album.length <= 1 },
            h('button', { id: 'backImage', 'aria-label': t['ui.prevImage'], onClick: () => select(active - 1) }, h(Use, { id: 'arrow' })),
            h('button', { id: 'forwardImage', 'aria-label': t['ui.nextImage'], onClick: () => select(active + 1) }, h(Use, { id: 'arrow' })))),
        h('div', { id: 'thumbs', ref: thumbsRef }, album.length > 1 ? album.map((item, i) => h('button', {
          key: item.src, 'aria-label': `${i + 1}. ${item.alt[lang] || ''}`, 'aria-pressed': String(i === active), onClick: () => select(i),
        }, h('img', { alt: '', src: item.src }))) : null)),
      h('div', { className: 'entry' },
        h('p', { className: 'label', id: 'category' }, project?.type[lang] || ''),
        h('h2', { id: 'projectTitle' }, project?.name[lang] || ''),
        h('p', { id: 'description' }, project?.text[lang] || ''),
        h('p', { id: 'notes' }, project?.notes[lang] || ''),
        h('div', { id: 'references' }, (project?.links || []).filter((l) => l.label[lang]).map((l) => h('a', { key: l.id, href: l.url }, `${l.label[lang]} ↗\uFE0E`))),
        h('small', { id: 'disclaimer' }, project ? t['project.disclaimer'] : ''),
        h('button', { id: 'advance', className: 'action', onClick: onAdvance }, h('span', null, project ? t['project.next'] : ''), h(Use, { id: 'arrow' })))));
}
