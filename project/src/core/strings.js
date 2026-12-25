// Default wording of the public page: buttons, labels, form messages. Staff edit these in the
// admin ("საიტის წარწერები"); what they change is stored in the database and wins over the
// defaults here. The defaults are the texts of the hand-built page, read into
// src/seed/data/source.json by src/seed/extract.js.

import fs from 'node:fs';

const source = JSON.parse(fs.readFileSync(new URL('../seed/data/source.json', import.meta.url), 'utf8'));
const pair = (v) => ({ en: v?.[0] ?? '', ka: v?.[1] ?? '' });
const c = (key) => pair(source.copy[key]);
const kindOf = (file) => pair(source.projects.find((p) => p.file === file)?.kind);
// The address inside a sentence follows the address staff enter under "Page content".
const withEmail = (p) => Object.fromEntries(Object.entries(p).map(([l, s]) => [l, s.split(source.email).join('{email}')]));

export const defaultStrings = {
  'nav.label': c('nav'),
  'nav.company': c('company'),
  'nav.projects': c('projects'),
  'nav.team': c('team'),
  'nav.contact': c('contact'),

  'ui.skip': c('skip'),
  'ui.home': c('home'),
  'ui.menu': c('menu'),
  'ui.language': source.languageLabel || { en: 'Language', ka: 'ენა' },
  'ui.top': c('top'),
  'ui.prevImage': c('prev'),
  'ui.nextImage': c('next'),

  'hero.explore': c('explore'),
  'hero.gallery': c('gallery'),

  'project.view': c('view'),
  'project.close': c('close'),
  'project.next': c('nextProject'),
  'project.disclaimer': c('archive'),

  'kind.visual': kindOf('mitarbi'),
  'kind.archive': kindOf('tbilisicentrali'),
  'kind.overview': kindOf('2'),
  'kind.still': c('still'),
  'kind.portrait': { en: 'Portrait', ka: 'პორტრეტი' },

  'form.title': c('write'),
  'form.instructions': c('instructions'),
  'form.name': c('sender'),
  'form.email': c('reply'),
  'form.message': c('message'),
  'form.nameError': c('senderError'),
  'form.emailError': c('replyError'),
  'form.messageError': c('messageError'),
  'form.prepare': c('prepare'),
  'form.ready': withEmail(c('ready')),
  'form.draft': c('draft'),
  'form.openMail': c('openMail'),
  'form.subject': c('subject'),

  'page.notFound.title': { en: 'Page not found', ka: 'გვერდი ვერ მოიძებნა' },
  'page.notFound.text': { en: 'There is no page at this address.', ka: 'ამ მისამართზე გვერდი არ არის.' },
  'page.notFound.home': { en: 'Go to the home page', ka: 'მთავარ გვერდზე გადასვლა' },
};

// Fill "{name}" placeholders.
export function fillTemplate(template, vars = {}) {
  return String(template ?? '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}

// Every string for one language, staff overrides on top of the defaults.
export function stringsFor(locale, overrides = {}) {
  const out = {};
  for (const key of Object.keys(defaultStrings)) {
    out[key] = overrides[key]?.[locale] || defaultStrings[key]?.[locale] || '';
  }
  return out;
}

export function makeS(locale, overrides = {}) {
  return (key, vars) => fillTemplate(overrides[key]?.[locale] || defaultStrings[key]?.[locale] || '', vars);
}
