// The whole public page. The server renders it for the language of the address; in the browser
// the same component takes over, so the language switch, the gallery, the project view and the
// letter form work without loading another page.
//
// data: what the server hands over (see src/server/public.js, payload()). Both languages are in
// it, so switching language needs no request.

import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from '../vendor/react.js?v=8152baac9846';
import { Symbols } from './icons.js?v=ad7c0f04cc0c';
import { Header } from './Header.js?v=ad7c0f04cc0c';
import { Hero } from './Hero.js?v=ad7c0f04cc0c';
import { Company, Records, Projects, Team } from './Sections.js?v=ad7c0f04cc0c';
import { ProjectDialog } from './ProjectDialog.js?v=ad7c0f04cc0c';
import { Contact } from './Contact.js?v=ad7c0f04cc0c';
import { LangContext, Tr } from './lang.js?v=ad7c0f04cc0c';

const ANCHORS = '#company,#records article,#projects .heading,#list article,#team,#contact';

// Keep the document's own tags in step with the language shown.
function syncHead(head, lang) {
  document.documentElement.lang = lang;
  document.title = head.title;
  const set = (selector, attr, value) => { const el = document.querySelector(selector); if (el && value != null) el.setAttribute(attr, value); };
  set('meta[name="description"]', 'content', head.description);
  set('link[rel="canonical"]', 'href', head.canonical);
  set('meta[property="og:title"]', 'content', head.ogTitle);
  set('meta[property="og:description"]', 'content', head.ogDescription);
  set('meta[property="og:url"]', 'content', head.canonical);
  set('meta[property="og:locale"]', 'content', head.ogLocale);
  set('meta[property="og:image:alt"]', 'content', head.ogImageAlt);
  set('meta[name="twitter:title"]', 'content', head.ogTitle);
  set('meta[name="twitter:description"]', 'content', head.ogDescription);
}

export function App({ data, initialLang }) {
  const [lang, setLang] = useState(initialLang);
  const [opened, setOpened] = useState(null);
  const align = useRef(null);
  const first = useRef(true);

  const t = data.t[lang];
  const page = data.page[lang];
  // A record appears in a language only when its name exists in that language.
  const projects = data.projects.filter((p) => p.name[lang]);
  const records = data.records.filter((r) => r.title[lang]);
  const people = data.people.filter((p) => p.name[lang]);
  const slides = projects.filter((p) => p.hero && p.image);
  const kinds = Object.fromEntries(['visual', 'archive', 'overview', 'still', 'portrait'].map((k) => [k, t[`kind.${k}`]]));

  const onLanguage = (code) => {
    if (code === lang) return;
    // Stay at the same part of the page: texts change length between languages.
    const items = Array.from(document.querySelectorAll(ANCHORS));
    const index = items.findIndex((el) => el.getBoundingClientRect().bottom > window.innerHeight * 0.28);
    const anchor = items[index];
    align.current = anchor && anchor.getBoundingClientRect().top < window.innerHeight * 0.28 ? index : null;
    setLang(code);
  };

  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    syncHead(data.head[lang], lang);
    window.history.replaceState(null, '', data.paths[lang] + window.location.hash);
    if (align.current != null) document.querySelectorAll(ANCHORS)[align.current]?.scrollIntoView();
    align.current = null;
  }, [lang, data]);

  // Tell the page that the components are live (used by the tests; harmless otherwise).
  useEffect(() => { document.documentElement.dataset.ready = '1'; }, []);

  return h(LangContext, { value: lang },
    h('a', { href: '#main', className: 'skip' }, h(Tr, null, t['ui.skip'])),
    h(Symbols),
    h(Header, { t, lang, locales: data.locales, onLanguage }),
    h('main', { id: 'main' },
      h(Hero, { t, lang, page, slides, kinds }),
      h(Company, { t, page }),
      h(Records, { lang, page, records }),
      h(Projects, { t, lang, page, projects, kinds, onOpen: (index) => setOpened((cur) => ({ index, turn: (cur?.turn || 0) + 1 })) }),
      h(Team, { t, lang, page, people })),
    h(ProjectDialog, {
      t, lang, projects, kinds, opened,
      onAdvance: () => setOpened((cur) => ({ index: ((cur?.index ?? -1) + 1) % projects.length, turn: (cur?.turn || 0) + 1 })),
      onClose: () => {},
    }),
    h(Contact, { t, page, email: data.email }));
}
