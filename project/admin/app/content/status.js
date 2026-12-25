// How a record's state is shown everywhere: its publishing state, its translations, and the
// sentences of the change log and of the indexing notice.

import { createElement as h } from 'react';
import { t } from '../lib/i18n.js';
import { useSession } from '../session.js';

// Draft, changed since publishing, published but not shown, or published. Nothing for content without drafts.
export function StatusPill({ item, def }) {
  if (!def.drafts) return null;
  if (item.status === 'draft') return h('span', { className: 'pill' }, t('status.draft'));
  if (item.dirty) return h('span', { className: 'pill pill-warn' }, t('status.changedShort'));
  if (def.public && !item.isPublic) return h('span', { className: 'pill pill-warn' }, t('status.notLive'));
  return h('span', { className: 'pill pill-ok' }, t('status.published'));
}

// One small badge per translation language, coloured by its state.
export function LangBadges({ trState }) {
  const { config } = useSession();
  const locales = config.locales.filter((l) => l !== config.defaultLocale);
  return h('span', { className: 'row', style: { gap: '4px' } }, locales.map((l) => {
    const st = trState?.[l] || 'none';
    return h('span', { key: l, className: `lang lang-${st}`, title: st === 'none' ? t('trNone') : t(`tr.${st}`, { lang: t(l) }) }, l);
  }));
}

// "published", in the language of the interface; an action without a wording is shown as it is named.
export function actionVerb(action) {
  const key = `act.${action}`;
  return t(key) === key ? action : t(key);
}

// "Nino published "Lisi Lake"".
export const actionText = (a) => [a.userName || 'system', actionVerb(a.action), a.title ? `"${a.title}"` : ''].filter(Boolean).join(' ');

// Why search engines are kept out, as one sentence.
export function indexingText(site) {
  if (site.indexable) return t('indexOn');
  return `${t('indexOff')}: ${site.reasons.map((r) => t(`why.${r}`)).join('; ')}`;
}
