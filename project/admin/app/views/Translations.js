// What still needs translating: a summary per language, then every record and page with its state.

import { createElement as h, useState } from 'react';
import { useSession } from '../session.js';
import { useLoad, useTitle } from '../hooks.js';
import { Icon } from '../ui/Icon.js';
import { Button } from '../ui/Button.js';
import { Empty, Skeleton } from '../ui/bits.js';
import { FilterChip } from '../ui/FilterChip.js';
import { Pager } from '../ui/Pager.js';
import { get, qs } from '../lib/api.js';
import { t, L, apiErrorText } from '../lib/i18n.js';
import { fmtDate, relTime } from '../lib/format.js';
import { go, hashFor } from '../lib/route.js';
import { cx } from '../lib/util.js';
import { hasLocalized } from '../content/model.js';
import { LangBadges } from '../content/status.js';

const LIMIT = 50;
const STATES = [['missing', 'trMissing', 'var(--bad)'], ['outdated', 'trOutdated', '#E0A100'], ['ok', 'trOk', 'var(--ok)']];

// One language: how much is translated, and three chips that filter the list below.
function LanguageCard({ locale, counts, wide, filter, onPick }) {
  const total = counts.ok + counts.outdated + counts.missing;
  const share = (n) => (total ? `${(n / total) * 100}%` : '0%');
  const isOn = (state) => filter.state === state && filter.locale === locale;
  return h('section', { className: cx('card', !wide && 'span-6') }, h('div', { className: 'card-body stack', style: { gap: '12px' } },
    h('div', { className: 'row' }, h('span', { className: 'lang' }, locale), h('b', null, t(locale)), h('span', { className: 'grow' }),
      h('b', null, total ? `${Math.round((counts.ok / total) * 100)}%` : t('trNone'))),
    h('div', { className: 'bar' }, h('i', { className: 'b-ok', style: { width: share(counts.ok) } }), h('i', { className: 'b-warn', style: { width: share(counts.outdated) } }), h('i', { className: 'b-bad', style: { width: share(counts.missing) } })),
    h('div', { className: 'row-wrap' }, STATES.map(([state, label, color]) => h('button', {
      key: state, type: 'button', className: cx('chip', isOn(state) && 'is-on'), 'aria-pressed': isOn(state),
      onClick: () => onPick(isOn(state) ? { state: '', locale: '' } : { state, locale }),
    }, h('i', { className: 'dot', style: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: color } }), `${t(label)}: ${counts[state]}`)))));
}

function Row({ href, icon, title, section, trState, updatedAt }) {
  return h('tr', { tabIndex: 0, onClick: (e) => { if (!e.target.closest('a')) go(href); }, onKeyDown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) go(href); } },
    h('td', null, h('div', { className: 'cell-title' }, h('span', { className: 'muted' }, h(Icon, { name: icon || 'file', size: 17 })), h('b', null, title || t('untitled')))),
    h('td', { className: 'muted' }, section),
    h('td', null, h(LangBadges, { trState })),
    h('td', null, updatedAt ? h('span', { className: 'muted nowrap', title: fmtDate(updatedAt, true) }, relTime(updatedAt)) : ''),
    h('td', { style: { textAlign: 'right' } }, h('a', { className: 'btn btn-sm', href }, h(Icon, { name: 'translate', size: 15 }), t('trOpen'))));
}

export function Translations({ query }) {
  const { schema } = useSession();
  const [filter, setFilter] = useState({ collection: query.collection || '', state: query.state || '', locale: query.locale || '', page: Number(query.page) || 1 });
  useTitle(t('translations'));
  const set = (patch) => setFilter((cur) => ({ ...cur, page: 1, ...patch }));
  const clear = () => set({ collection: '', state: '', locale: '' });
  const { data: res, error } = useLoad(() => {
    go(hashFor('translations', { ...filter, page: filter.page > 1 ? filter.page : '' }), { replace: true, silent: true });
    return get(`/translations${qs({ ...filter, limit: LIMIT })}`);
  }, [JSON.stringify(filter)]);

  const filtered = !!(filter.collection || filter.state);
  const collections = Object.values(schema.collections).filter((d) => hasLocalized(d.fields));
  // The pages of the site (globals) are listed first, on the first page of an unfiltered-by-collection list.
  const globals = res && filter.page === 1 && !filter.collection
    ? res.globals.filter((g) => !filter.state || (filter.locale ? g.trState[filter.locale] === filter.state : Object.values(g.trState).includes(filter.state))) : [];
  // A row opens the editor in the language that needs the most work.
  const target = (trState) => res.locales.find((l) => trState[l] === 'missing') || res.locales.find((l) => trState[l] === 'outdated') || res.locales[0];

  let body;
  if (error) body = h(Empty, { icon: 'alert', title: apiErrorText(error) });
  else if (!res) body = h(Skeleton, { rows: 8 });
  else if (!res.items.length && !globals.length) {
    body = filtered ? h(Empty, { icon: 'search', title: t('nothingFound'), text: t('emptySearch') }, h(Button, { onClick: clear }, t('clearFilters')))
      : h(Empty, { icon: 'check', title: t('trAllDone') });
  } else {
    body = [
      h('div', { className: 'table-wrap', key: 'table' }, h('table', { className: 'table' },
        h('thead', null, h('tr', null, h('th', null, t('col.title')), h('th', null, t('collection')), h('th', null, t('col.translation')), h('th', null, t('col.updatedAt')), h('th', null, ''))),
        h('tbody', null,
          globals.map((g) => h(Row, { key: `g:${g.global}`, href: hashFor(`g/${g.global}`, { lang: target(g.trState) }), icon: schema.globals[g.global]?.icon,
            title: L(schema.globals[g.global]?.label) || g.title, section: '·', trState: g.trState, updatedAt: g.updatedAt })),
          res.items.map((it) => h(Row, { key: `${it.collection}:${it.id}`, href: hashFor(`c/${it.collection}/${it.id}`, { lang: target(it.trState) }), icon: schema.collections[it.collection]?.icon,
            title: it.title, section: L(schema.collections[it.collection]?.label), trState: it.trState, updatedAt: it.updatedAt }))))),
      res.total > LIMIT ? h(Pager, { key: 'pager', page: filter.page, limit: LIMIT, total: res.total, onPage: (page) => setFilter((cur) => ({ ...cur, page })) }) : null,
    ];
  }

  return [
    h('div', { className: 'page-head', key: 'head' }, h('div', { className: 'grow' }, h('h1', { className: 'page-title' }, t('translations')), h('p', { className: 'page-sub' }, t('trIntro')))),
    h('div', { className: 'dash', style: { marginBottom: '16px' }, key: 'summary' },
      res ? res.locales.map((locale) => h(LanguageCard, { key: locale, locale, counts: res.summary[locale], wide: res.locales.length < 2, filter, onPick: set })) : null),
    h('div', { className: 'filters', key: 'filters' },
      h(FilterChip, { label: t('collection'), value: filter.collection || null, onPick: (v) => set({ collection: v || '' }), options: collections.map((d) => ({ value: d.slug, label: L(d.label), icon: d.icon })) }),
      filter.state ? h('button', { className: 'chip is-on', type: 'button', onClick: () => set({ state: '', locale: '' }) },
        `${t('state')}: ${t(`tr.${filter.state}`, { lang: filter.locale ? t(filter.locale) : t('all') })}`, h('span', { className: 'chip-x' }, h(Icon, { name: 'x', size: 13 }))) : null,
      filtered ? h(Button, { kind: 'ghost', small: true, onClick: clear }, t('clearFilters')) : null),
    h('div', { className: 'card', key: 'body' }, body),
  ];
}
