// A text kept once per language. One language is shown, or the site's first language and a
// translation side by side. Each column says how its translation stands.

import { createElement as h } from 'react';
import { isBlank } from '/shared/fields.js';
import { Button } from '../ui/Button.js';
import { t } from '../lib/i18n.js';
import { cx } from '../lib/util.js';
import { useForm } from './FormContext.js';
import { mayEdit } from './permissions.js';
import { Counter, TextControl } from './controls.js';

const NOTE = { fontSize: '12px' };
// A name or a number written in Latin letters is often the same in every language.
const sameInAnyLanguage = (text) => /^[\x20-\x7E]+$/.test(text);

// value: { en: '...', ka: '...' }. a11y(locale): the control's name and description.
export function LocalizedField({ field, value, path, roles, a11y, onChange }) {
  const { who, view, translation } = useForm();
  const first = who.defaultLocale;
  const texts = value || {};

  const column = (locale) => {
    const editable = mayEdit(who, field, locale, roles);
    const state = locale === first ? null : translation?.[locale]?.fields?.find((f) => f.path === path)?.status || null;
    const set = (text) => onChange({ ...texts, [locale]: text });
    const mayCopy = editable && locale !== first && isBlank(texts[locale]) && !isBlank(texts[first]) && field.type !== 'textarea' && sameInAnyLanguage(texts[first]);
    return h('div', { className: 'pair-col', key: locale },
      h('div', { className: 'row', style: { marginBottom: '6px' } },
        h('span', { className: cx('lang', state && `lang-${state}`) }, locale),
        state === 'outdated' ? h('span', { className: 'muted', style: NOTE }, t('outdatedField')) : null,
        state === 'missing' ? h('span', { className: 'muted', style: NOTE }, t('missingField')) : null,
        field.max ? h(Counter, { value: texts[locale], max: field.max }) : null,
        mayCopy ? h(Button, { small: true, kind: 'ghost', onClick: () => set(texts[first]) }, t('copySource')) : null),
      h(TextControl, { field, value: texts[locale], disabled: !editable, locale, a11y: a11y(locale), onChange: set }));
  };

  const beside = view.compare && view.compare !== first ? view.compare : null;
  return beside ? h('div', { className: 'pair' }, column(first), column(beside)) : column(view.locale);
}
