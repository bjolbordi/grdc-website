// The body of the page: company, chronology, project list and team.

import { createElement as h } from '../vendor/react.js?v=8152baac9846';
import { Use, ProjectIcon } from './icons.js?v=6b26e8b36b10';
import { focusOf, srcSetOf, LIST_SIZES } from './util.js?v=6b26e8b36b10';
import { Tr, langKey } from './lang.js?v=6b26e8b36b10';

export function Company({ t, page }) {
  return h('section', { className: 'block', id: 'company' },
    h('h2', { className: 'label' }, h(Tr, null, t['nav.company'])),
    h('div', null,
      h('p', { className: 'lead', id: 'introduction' }, h(Tr, null, page.intro)),
      h('div', { className: 'columns' }, h('p', { id: 'history' }, h(Tr, null, page.history)), h('p', { id: 'partners' }, h(Tr, null, page.partners)))));
}

export function Records({ lang, page, records }) {
  return h('section', { id: 'records', className: 'block' },
    h('div', null, h('h2', { className: 'label' }, h(Tr, null, page.recordsTitle)), h('p', null, h(Tr, null, page.recordsNote))),
    h('div', { id: 'timeline' }, records.map((r) => h('article', { key: langKey(lang, r.id) },
      h('span', null, r.year),
      h('div', null,
        h('h3', null, r.title[lang]),
        h('p', null, r.body[lang]),
        r.url ? h('a', { href: r.url }, `${r.source} ↗\uFE0E`) : null)))));
}

export function Projects({ t, lang, page, projects, kinds, onOpen }) {
  return h('section', { id: 'projects' },
    h('div', { className: 'heading' }, h('h2', null, h(Tr, null, page.projectsTitle)), h('p', null, h(Tr, null, page.projectsNote))),
    h('div', { id: 'list' }, projects.map((p, i) => h('article', { key: langKey(lang, p.id) },
      h('figure', null,
        p.image ? h('img', { alt: p.image.alt[lang] || '', style: { objectPosition: focusOf(p.image) }, srcSet: srcSetOf(p.image), sizes: LIST_SIZES, src: p.image.src, loading: 'lazy', decoding: 'async' }) : null,
        h('figcaption', null, kinds[p.image?.kind] || '')),
      h('div', null,
        h('div', null, h(ProjectIcon, { name: p.icon }), h('small', null, [p.type[lang], p.place[lang]].filter(Boolean).join('  /  '))),
        h('h3', null, p.name[lang]),
        h('p', null, p.text[lang]),
        h('button', { className: 'action', 'aria-haspopup': 'dialog', 'aria-label': `${t['project.view']}, ${p.name[lang]}`, onClick: () => onOpen(i) },
          t['project.view'], h(Use, { id: 'arrow' })))))));
}

export function Team({ t, lang, page, people }) {
  return h('section', { className: 'block', id: 'team' },
    h('h2', { className: 'label' }, h(Tr, null, t['nav.team'])),
    h('div', null, h('p', { className: 'lead' }, h(Tr, null, page.teamLead)), h('p', null, h(Tr, null, page.teamNote))),
    h('ul', { id: 'people' }, people.map((person) => h('li', { key: langKey(lang, person.id) },
      person.photo ? h('img', { alt: person.photo.alt[lang] || '', style: person.photo.focus ? { objectPosition: person.photo.focus } : undefined, src: person.photo.src, loading: 'lazy', decoding: 'async' }) : null,
      h('span', null, person.name[lang]),
      h('small', null, person.title[lang])))));
}
