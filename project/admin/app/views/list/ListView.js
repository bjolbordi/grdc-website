// One list page for every collection: search, filter chips, sorting, saved views, bulk actions,
// the bin. Photos get a grid with an upload area. The address always says what the list shows.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { useSession } from '../../session.js';
import { useOverlays } from '../../ui/Overlays.js';
import { useDebounced, useLoad, useTitle } from '../../hooks.js';
import { Icon } from '../../ui/Icon.js';
import { Button, LinkButton } from '../../ui/Button.js';
import { Empty, Notice, SearchBox, Skeleton } from '../../ui/bits.js';
import { Pager } from '../../ui/Pager.js';
import { get, qs } from '../../lib/api.js';
import { t, L, lang, apiErrorText } from '../../lib/i18n.js';
import { go, hashFor } from '../../lib/route.js';
import { DropZone } from '../../media/DropZone.js';
import { uploadMany } from '../../media/upload.js';
import { ViewError, notFound } from '../ViewError.js';
import { Filters } from './Filters.js';
import { SavedViews } from './SavedViews.js';
import { ListTable } from './ListTable.js';
import { MediaGrid } from './MediaGrid.js';
import { BulkBar } from './BulkBar.js';

const filtersOf = (query) => Object.fromEntries(Object.entries(query).filter(([k]) => k.startsWith('f.')).map(([k, v]) => [k.slice(2), v]));
const asParams = (filters) => Object.fromEntries(Object.entries(filters).map(([k, v]) => [`f.${k}`, v]));

function List({ collection, def, query }) {
  const { can } = useSession();
  const { toast } = useOverlays();
  const perms = can.collections[collection];
  const isMedia = collection === 'media';
  const trashed = query.trashed === '1';
  const [text, setText] = useState(query.q || '');
  const [view, setView] = useState({ q: query.q || '', sort: query.sort || '', page: Number(query.page) || 1, filters: filtersOf(query) });
  const [selected, setSelected] = useState(() => new Set());
  const searchRef = useRef(null);
  const typed = useDebounced(text.trim(), 240);
  useTitle(L(def.label));

  useEffect(() => { setView((v) => (v.q === typed ? v : { ...v, q: typed, page: 1 })); }, [typed]);

  const address = { q: view.q, sort: view.sort, trashed: trashed ? '1' : '', ...asParams(view.filters) };
  const { data, error, reload } = useLoad(() => {
    go(hashFor(`c/${collection}`, { ...address, page: view.page > 1 ? view.page : '' }), { replace: true, silent: true });
    return get(`/c/${collection}${qs({ ...address, page: view.page, limit: isMedia ? 48 : 25, locale: lang() })}`);
  }, [JSON.stringify(view)]);

  const clearSearch = () => { setText(''); setView((v) => ({ ...v, q: '', page: 1 })); };
  const setFilters = (filters) => setView((v) => ({ ...v, filters, page: 1 }));
  const onSelect = (ids, on) => setSelected((cur) => { const next = new Set(cur); for (const id of ids) { if (on) next.add(id); else next.delete(id); } return next; });
  const onFiles = async (files) => { if ((await uploadMany(files, toast)).length) reload(); };
  const newHref = `#/c/${collection}/new`;
  const filtered = !!view.q || Object.keys(view.filters).length > 0;

  let body;
  if (error && !data) body = h(Empty, { icon: 'alert', title: apiErrorText(error) });
  else if (!data) body = h(Skeleton, { rows: 8 });
  else if (!data.items.length) {
    body = trashed ? h(Empty, { icon: 'trash', title: t('emptyBin') })
      : filtered ? h(Empty, { icon: 'search', title: t('nothingFound'), text: t('emptySearch') }, h(Button, { onClick: () => { setText(''); setView((v) => ({ ...v, q: '', filters: {}, page: 1 })); } }, t('clearFilters')))
        : h(Empty, { icon: def.icon, title: t('emptyList'), text: perms.create && !isMedia ? t('emptyListText') : '' },
          perms.create && !isMedia ? h(LinkButton, { kind: 'primary', icon: 'plus', href: newHref }, t('newRecord')) : null);
  } else {
    body = [
      isMedia && !trashed ? h(MediaGrid, { key: 'grid', def, items: data.items })
        : h(ListTable, { key: 'table', def, collection, items: data.items, refs: data.refs || {}, trashed, sort: view.sort || def.list?.sort || '-updatedAt',
          onSort: (sort) => setView((v) => ({ ...v, sort, page: 1 })), selected, onSelect, canSelect: !!(perms.trash || perms.publish) }),
      h(Pager, { key: 'pager', page: data.page, limit: data.limit, total: data.total, onPage: (page) => setView((v) => ({ ...v, page })) }),
    ];
  }

  return [
    h('div', { className: 'page-head', key: 'head' },
      h('div', { className: 'grow' }, h('h1', { className: 'page-title' }, trashed ? `${L(def.label)}: ${t('bin')}` : L(def.label)),
        h('p', { className: 'page-sub' }, data ? t('total', { n: data.total }) : '')),
      perms.create && !trashed && !isMedia ? h(LinkButton, { kind: 'primary', icon: 'plus', href: newHref }, t('newItem', { name: L(def.singular).toLowerCase() })) : null),
    isMedia && perms.create && !trashed ? h('div', { style: { marginBottom: '14px' }, key: 'drop' }, h(DropZone, { onFiles })) : null,
    def.siteNote ? h(Notice, { key: 'note', style: { marginBottom: '14px' } }, h('span', null, L(def.siteNote))) : null,
    h('div', { className: 'toolbar', key: 'toolbar' },
      h(SearchBox, { value: text, placeholder: t('searchIn', { name: L(def.label) }), label: t('search'), clearLabel: t('clear'), inputRef: searchRef,
        onChange: (value, cleared) => { if (cleared) { clearSearch(); searchRef.current?.focus(); } else setText(value); } }),
      h('div', { className: 'grow' }),
      h(SavedViews, { collection, query: address }),
      perms.trash ? h('a', { className: `btn ${trashed ? 'btn-dark' : ''}`, href: hashFor(`c/${collection}`, trashed ? {} : { trashed: '1' }) },
        h(Icon, { name: trashed ? 'chevLeft' : 'trash', size: 17 }), trashed ? t('backToList') : t('bin')) : null),
    trashed ? h('div', { className: 'filters', key: 'filters' }) : h(Filters, { key: 'filters', def, value: view.filters, onChange: setFilters }),
    h('div', { className: 'card', key: 'body' }, body),
    h('div', { key: 'bulk' }, h(BulkBar, { collection, ids: [...selected], perms, trashed, onDone: () => { setSelected(new Set()); reload(); }, onClear: () => setSelected(new Set()) })),
  ];
}

export function ListView({ collection, query }) {
  const { schema } = useSession();
  const def = schema.collections[collection];
  if (!def) return h(ViewError, { error: notFound() });
  return h(List, { collection, def, query });
}
