// How each translation of the record stands: what is missing, what was written before the
// original changed, and the way to say "I have checked it, the translation still holds".

import { createElement as h } from 'react';
import { Icon } from '../../ui/Icon.js';
import { Button } from '../../ui/Button.js';
import { Panel } from '../../ui/bits.js';
import { useOverlays } from '../../ui/Overlays.js';
import { useSession } from '../../session.js';
import { t } from '../../lib/i18n.js';

const NOTHING = { state: 'none', total: 0, ok: 0, missing: 0, outdated: 0, fields: [] };

function Language({ locale, ed, labelOf, onCompare, onField }) {
  const { user } = useSession();
  const { toast, confirm } = useOverlays();
  const st = ed.doc.translation?.[locale] || NOTHING;
  const todo = st.fields.filter((f) => f.status !== 'ok');
  const mayTranslate = ed.canEdit && (ed.perms.fullWrite || (user.role === 'translator' && (user.locales || []).includes(locale)));
  const confirmIt = async () => {
    if (!(await confirm({ title: t('confirmTranslation'), text: t('confirmTranslationText') }))) return;
    if (await ed.save({ reviewed: { locale }, quiet: true })) toast(t('translationConfirmed'));
  };
  return h('div', { className: 'stack', style: { gap: '8px' } },
    h('div', { className: 'row' }, h('span', { className: `lang lang-${st.state}` }, locale), h('b', { className: 'grow' }, t(locale)),
      h('span', { className: 'muted', style: { fontSize: '12.5px' } }, st.state === 'none' ? t('trNone') : `${st.ok} / ${st.total}`)),
    todo.length ? h('ul', { className: 'checklist' },
      todo.slice(0, 6).map((f) => h('li', { key: f.path },
        h('span', { className: f.status === 'missing' ? 'ic-bad' : 'ic-warn' }, h(Icon, { name: f.status === 'missing' ? 'x' : 'alert', size: 14 })),
        h('button', { type: 'button', onClick: () => onField(locale, f.path) }, `${labelOf(f.path)}: ${t(f.status === 'missing' ? 'trMissing' : 'trOutdated').toLowerCase()}`))),
      todo.length > 6 ? h('li', { className: 'muted' }, t('andMore', { n: todo.length - 6 })) : null) : null,
    h('div', { className: 'row-wrap' },
      h(Button, { small: true, icon: 'columns', onClick: () => onCompare(locale) }, t('sideBySide')),
      st.outdated && mayTranslate ? h(Button, { small: true, icon: 'check', onClick: confirmIt }, t('confirmTranslation')) : null));
}

// onCompare(locale): show that language beside the original. onField(locale, path): and go to a field.
export function TranslationPanel({ ed, locales, labelOf, onCompare, onField }) {
  return h(Panel, { title: t('translations') }, h('div', { className: 'stack' },
    locales.map((locale) => h(Language, { key: locale, locale, ed, labelOf, onCompare, onField }))));
}
