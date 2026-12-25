// Side panels about the stored record: its state and address, and what stands between it and the site.

import { createElement as h } from 'react';
import { Icon } from '../../ui/Icon.js';
import { Button } from '../../ui/Button.js';
import { Notice, Panel } from '../../ui/bits.js';
import { useSession } from '../../session.js';
import { useLoad } from '../../hooks.js';
import { get } from '../../lib/api.js';
import { t } from '../../lib/i18n.js';
import { fmtDate, relTime } from '../../lib/format.js';
import { StatusPill } from '../../content/status.js';
import { IssueList } from './IssueList.js';

const SMALL = { fontSize: '12px' };

// Where the record is on the site, per language. A link only when the site is somewhere else than this admin.
function SiteAddress({ doc, route }) {
  const { config } = useSession();
  const ownSite = (() => { try { return new URL(config.siteUrl).origin === location.origin; } catch { return true; } })();
  const shown = (doc.availableLocales || config.locales).filter((l) => config.locales.includes(l));
  return h('div', null, h('div', { className: 'muted', style: { ...SMALL, marginBottom: '4px' } }, t('siteAddress')),
    shown.map((l) => {
      const p = route.replace('{locale}', l).replace('{slug}', doc.slug);
      return doc.isPublic && !ownSite
        ? h('a', { key: l, className: 'row mono', href: config.siteUrl + p, target: '_blank', rel: 'noopener' }, h(Icon, { name: 'external', size: 13 }), h('span', { className: 'truncate' }, p))
        : h('div', { key: l, className: 'mono truncate', title: p }, p);
    }));
}

export function StatusPanel({ ed, def, route, onSchedule }) {
  const { doc, perms, trashed } = ed;
  const rows = [
    def.drafts ? [t('col.status'), h(StatusPill, { item: doc, def })] : null,
    doc.updatedAt ? [t('updatedWhen'), h('span', { title: fmtDate(doc.updatedAt, true) }, relTime(doc.updatedAt))] : null,
    doc.updatedBy ? [t('updatedBy'), doc.updatedBy] : null,
    def.drafts && doc.publishedAt ? [t('publishedWhen'), fmtDate(doc.publishedAt, true)] : null,
  ].filter(Boolean);
  const extra = [
    def.drafts && def.public && doc.status === 'published' && !doc.isPublic ? h(Notice, { key: 'rule', icon: 'alert', tone: 'warn' }, h('span', null, t('publicRule'))) : null,
    doc.publishAt && !trashed ? h(Notice, { key: 'timer', icon: 'calendar' }, h('span', { className: 'grow' }, t('scheduledFor', { date: fmtDate(doc.publishAt, true) })),
      perms.publish ? h(Button, { small: true, onClick: onSchedule }, t('change')) : null) : null,
    route && doc.slug && (!def.drafts || doc.status === 'published') ? h(SiteAddress, { key: 'address', doc, route }) : null,
  ].filter(Boolean);
  return h(Panel, { title: t('statusPanel') },
    h('dl', { className: 'kv' }, rows.map(([label, value], i) => [h('dt', { key: `t${i}` }, label), h('dd', { key: `d${i}` }, value)])),
    extra.length ? h('div', { className: 'stack', style: { gap: '10px', marginTop: '12px' } }, extra) : null);
}

// What would stop publishing (asked of the server for the stored record), and what is only worth a look.
// The panel keeps its place in the column while it has nothing to say.
export function CheckPanel({ ed, labelOf, onFocus }) {
  const { doc, dirty } = ed;
  const { data } = useLoad(() => get(`${ed.base}/${doc.id}/check`), [ed.version]);
  const errors = data?.errors || [];
  const warnings = data?.warnings || [];
  const settled = doc.status === 'published' && !doc.dirty;
  if (!data || (settled && !errors.length && !warnings.length)) return h('div');
  const showState = errors.length > 0 || !settled;
  return h('div', null, h('section', { className: 'card panel' }, h('div', { className: 'card-body' },
    showState ? h('h4', null, errors.length ? t('blockers') : t('statusPanel')) : null,
    showState ? (errors.length ? h(IssueList, { items: errors, tone: 'bad', labelOf, onFocus })
      : h('ul', { className: 'checklist' }, h('li', null, h('span', { className: 'ic-ok' }, h(Icon, { name: 'check', size: 15 })), h('span', null, t('readyToPublish'))))) : null,
    warnings.length ? h('h4', { style: { marginTop: showState ? '14px' : '0' } }, t('warnings')) : null,
    warnings.length ? h(IssueList, { items: warnings, tone: 'warn', labelOf, onFocus }) : null,
    dirty ? h('p', { className: 'muted', style: { ...SMALL, marginTop: '10px' } }, t('checkAfterSave')) : null)));
}

// For content without drafts: the warnings that came with the record.
export function WarningsPanel({ warnings, labelOf, onFocus }) {
  return h(Panel, { title: t('warnings') }, h(IssueList, { items: warnings, tone: 'warn', labelOf, onFocus }));
}

// Where a photo is used.
export function UsagePanel({ ed }) {
  const { schema } = useSession();
  const { data, error } = useLoad(() => get(`${ed.base}/${ed.doc.id}/references`), [ed.version]);
  const items = data?.items || [];
  return h(Panel, { title: t('usedIn') },
    !data ? h('div', { className: 'muted' }, error ? '·' : '...')
      : !items.length ? h('div', { className: 'muted' }, t('notUsed'))
        : h('ul', { className: 'checklist' }, items.slice(0, 12).map((r) => h('li', { key: r.global || `${r.collection}:${r.id}` },
          h('span', { className: 'muted' }, h(Icon, { name: r.global ? 'gear' : schema.collections[r.collection]?.icon || 'file', size: 14 })),
          h('a', { href: r.global ? `#/g/${r.global}` : `#/c/${r.collection}/${r.id}` }, r.title || t('untitled')))),
        items.length > 12 ? h('li', { className: 'muted' }, t('andMore', { n: items.length - 12 })) : null));
}
