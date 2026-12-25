// The language being shown, and the two rules every component follows when it changes.
//
// The approved hand-built page writes a language switch into the document in a fixed way: every
// translated text is put in as new text, and the lists (chronology, projects, team) are built
// again, while the frame of the page stays. Browsers hold the reader's place by the parts of a
// page that survive a change (scroll anchoring), so the page lands in the same place after a
// switch only if the same parts survive here. `Tr` and `langKey` are those two rules.

import { createContext, createElement as h, Fragment, useContext } from '../vendor/react.js?v=8152baac9846';

export const LangContext = createContext('en');
export const useLang = () => useContext(LangContext);

// A translated text. A switch of language replaces it as a whole instead of editing it in place.
export function Tr({ children }) {
  return h(Fragment, { key: useLang() }, children);
}

// The key of an item in a translated list: the item is built again when the language changes.
export const langKey = (lang, id) => `${lang}:${id}`;
