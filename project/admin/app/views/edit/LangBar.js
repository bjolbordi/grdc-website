// Which language of the content the form shows: one language, or the first language and a
// translation side by side. On the right, how each translation stands.
//
// view: { locale, compare }. compare is the translation shown beside the first language, or null.

import { createElement as h } from 'react';
import { Segmented, Switch } from '../../ui/bits.js';
import { t } from '../../lib/i18n.js';

export function LangBar({ locales, first, view, translation, onView }) {
  const others = locales.filter((l) => l !== first);
  const stateOf = (l) => translation?.[l]?.state || null;
  const pick = (l) => onView(view.compare && l !== first ? { locale: l, compare: l } : { locale: l, compare: null });
  const beside = (on) => {
    const target = others.includes(view.locale) ? view.locale : others[0];
    onView(on ? { locale: target, compare: target } : { locale: view.locale, compare: null });
  };
  return h('div', { className: 'langbar' },
    h('span', { className: 'langbar-label' }, t('contentLang')),
    h(Segmented, {
      label: t('contentLang'), onChange: pick, options: locales.map((l) => ({ value: l, label: l.toUpperCase(), title: t(l) })),
      isOn: (l) => (view.compare ? l === first || l === view.compare : l === view.locale),
    }),
    others.length ? h(Switch, { checked: !!view.compare, onChange: beside }, t('sideBySide')) : null,
    h('span', { className: 'grow' }),
    others.filter((l) => stateOf(l) && stateOf(l) !== 'none').map((l) => h('span', { key: l, className: `lang lang-${stateOf(l)}`, title: t(`tr.${stateOf(l)}`, { lang: t(l) }) }, l)));
}

// The language a person starts in: the one the address asks for, or a translator's own.
export function startingView(query, user, locales, first) {
  const others = locales.filter((l) => l !== first);
  if (others.includes(query.lang)) return { locale: query.lang, compare: query.lang };
  const own = user.role === 'translator' ? (user.locales || []).find((l) => others.includes(l)) : null;
  return own ? { locale: own, compare: own } : { locale: first, compare: null };
}
