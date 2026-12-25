// The change log: who did what and when, with search and two filters.

import { createElement as h, useEffect, useState } from 'react';
import { useSession } from '../session.js';
import { useDebounced, useLoad, useTitle } from '../hooks.js';
import { Button } from '../ui/Button.js';
import { Empty, SearchBox, Skeleton } from '../ui/bits.js';
import { FilterChip } from '../ui/FilterChip.js';
import { Pager } from '../ui/Pager.js';
import { get, qs } from '../lib/api.js';
import { t, L, apiErrorText } from '../lib/i18n.js';
import { fmtDate, relTime } from '../lib/format.js';
import { go, hashFor } from '../lib/route.js';
import { actionVerb } from '../content/status.js';
import { ViewError, forbidden } from './ViewError.js';

const LIMIT = 50;
const DETAIL = { maxWidth: '320px', whiteSpace: 'normal', wordBreak: 'break-word' };

// What an entry is about ("project:pr_1", "global:seo", "user:u_1"): its kind as people call it, and where it can be opened.
function useTargets() {
  const { schema, can } = useSession();
  const parts = (entry) => String(entry.target || '').split(':');
  return {
    name(entry) {
      const [kind, ref] = parts(entry);
      if (kind === 'global') return ref === 'strings' ? t('strings') : L(schema.globals[ref]?.label) || ref;
      if (kind === 'user') return t('users');
      return L(schema.collections[kind]?.singular) || '';
    },
    link(entry) {
      const [kind, ref] = parts(entry);
      if (!ref || entry.action === 'destroy') return null;
      if (kind === 'global') return ref === 'strings' ? '#/strings' : schema.globals[ref] ? `#/g/${ref}` : null;
      if (kind === 'user') return can.users ? '#/users' : null;
      return schema.collections[kind] ? `#/c/${kind}/${ref}` : null;
    },
  };
}

function Entry({ entry, targets }) {
  const href = targets.link(entry);
  const d = entry.detail || {};
  const changed = d.changed?.length ? d.changed.slice(0, 8).join(', ') + (d.changed.length > 8 ? ' ...' : '') : '';
  const extra = [changed, d.role ? t(`role.${d.role}`) : '', d.at ? fmtDate(d.at, true) : '', d.code || ''].filter(Boolean).join(' · ');
  return h('tr', { style: { cursor: 'default' } },
    h('td', { className: 'nowrap' }, h('span', { title: relTime(entry.at) }, fmtDate(entry.at, true))),
    h('td', null, entry.userName || 'system'),
    h('td', null, actionVerb(entry.action)),
    h('td', null, h('div', { className: 'muted', style: { fontSize: '12px' } }, targets.name(entry)),
      href ? h('a', { href }, entry.title || entry.target) : h('span', null, entry.title || '')),
    h('td', { className: 'muted mono', style: DETAIL }, extra));
}

function Log({ query }) {
  const [filter, setFilter] = useState({ q: query.q || '', action: query.action || '', user: query.user || '', page: Number(query.page) || 1 });
  const [text, setText] = useState(filter.q);
  const typed = useDebounced(text.trim(), 240);
  const targets = useTargets();
  const set = (patch) => setFilter((cur) => ({ ...cur, page: 1, ...patch }));
  useEffect(() => { setFilter((cur) => (cur.q === typed ? cur : { ...cur, q: typed, page: 1 })); }, [typed]);
  const { data: res, error } = useLoad(() => {
    go(hashFor('audit', { ...filter, page: filter.page > 1 ? filter.page : '' }), { replace: true, silent: true });
    return get(`/audit${qs({ ...filter, limit: LIMIT })}`);
  }, [JSON.stringify(filter)]);
  const filtered = !!(filter.action || filter.user || filter.q);

  return [
    h('div', { className: 'page-head', key: 'head' }, h('div', { className: 'grow' }, h('h1', { className: 'page-title' }, t('audit')), h('p', { className: 'page-sub' }, t('auditIntro')))),
    h('div', { className: 'toolbar', key: 'toolbar' }, h(SearchBox, { value: text, placeholder: t('search'), label: t('search'), onChange: setText })),
    h('div', { className: 'filters', key: 'filters' }, res ? [
      h(FilterChip, { key: 'action', label: t('action'), value: filter.action || null, options: res.actions.map((a) => ({ value: a, label: actionVerb(a) })), onPick: (v) => set({ action: v || '' }) }),
      h(FilterChip, { key: 'who', label: t('who'), value: filter.user || null, options: res.users.map((n) => ({ value: n, label: n })), onPick: (v) => set({ user: v || '' }) }),
      filtered ? h(Button, { key: 'clear', kind: 'ghost', small: true, onClick: () => { setText(''); set({ q: '', action: '', user: '' }); } }, t('clearFilters')) : null,
    ] : null),
    h('div', { className: 'card', key: 'body' },
      error ? h(Empty, { icon: 'alert', title: apiErrorText(error) })
        : !res ? h(Skeleton, { rows: 8 })
          : !res.items.length ? h(Empty, { icon: 'history', title: t('nothingFound'), text: filtered ? t('emptySearch') : '' })
            : [
              h('div', { className: 'table-wrap', key: 'table' }, h('table', { className: 'table' },
                h('thead', null, h('tr', null, h('th', null, t('when')), h('th', null, t('who')), h('th', null, t('action')), h('th', null, t('what')), h('th', null, t('details')))),
                h('tbody', null, res.items.map((a, i) => h(Entry, { key: a.id ?? i, entry: a, targets }))))),
              h(Pager, { key: 'pager', page: res.page, limit: res.limit, total: res.total, onPage: (page) => setFilter((cur) => ({ ...cur, page })) }),
            ]),
  ];
}

export function Audit({ query }) {
  const { can } = useSession();
  useTitle(t('audit'));
  return can.audit ? h(Log, { query }) : h(ViewError, { error: forbidden() });
}
