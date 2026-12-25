// The first page: what the site says to search engines now, what needs a look, and the common tasks.

import { createElement as h } from 'react';
import { useSession } from '../session.js';
import { useLoad, useTitle } from '../hooks.js';
import { Icon } from '../ui/Icon.js';
import { LinkButton } from '../ui/Button.js';
import { Empty, Notice, Skeleton } from '../ui/bits.js';
import { get } from '../lib/api.js';
import { t, L } from '../lib/i18n.js';
import { fmtDate, relTime } from '../lib/format.js';
import { hashFor } from '../lib/route.js';
import { actionText } from '../content/status.js';
import { ViewError } from './ViewError.js';

// Where each kind of "needs attention" leads: the list of that collection, already filtered.
const ATTN_FILTER = {
  unverified: { 'f.verification.verified': '0' },
  altMissing: { 'f.noAlt': '1' },
  rightsOpen: { 'f.rightsCleared': '0' },
};

function Card({ icon, title, span = '', head = null, children }) {
  return h('section', { className: `card ${span}`.trim() },
    h('div', { className: 'card-head' }, h(Icon, { name: icon, size: 17 }), h('h3', { className: head ? 'grow' : undefined }, title), head), children);
}

function Hero({ user, today, site }) {
  return h('section', { className: 'hero' },
    h('div', { style: { position: 'relative', zIndex: 1 } }, h('h2', null, t('hello', { name: user.name })), h('p', null, fmtDate(today))),
    h('div', { className: 'hero-state' },
      h('div', { className: 'muted', style: { color: '#8E98A1', fontSize: '12px', fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase' } }, t('siteNow')),
      h('strong', null, h('span', { className: `hero-dot ${site.indexable ? 'is-open' : ''}` }), t(site.indexable ? 'indexOn' : 'indexOff')),
      h('div', { style: { color: '#B8C0C7', fontSize: '13px' } }, [site.siteUrl, ...site.reasons.map((r) => t(`why.${r}`))].join(' · '))));
}

function Tiles({ counts, collections }) {
  return h('div', { className: 'tiles' }, ['projects', 'records', 'people', 'media'].filter((c) => collections[c]).map((c) => {
    const n = counts[c] || { total: 0, live: 0 };
    return h('a', { className: 'tile', href: `#/c/${c}`, key: c }, h('b', null, n.total), h('span', null, L(collections[c].label)),
      collections[c].public ? h('small', { className: n.live ? '' : 'is-zero' }, t('onSite', { n: n.live })) : null);
  }));
}

function Attention({ groups, collections }) {
  return h(Card, { icon: 'alert', title: t('needsAttention'), span: 'span-8' }, h('div', { style: { padding: '6px' } },
    groups.length ? groups.map((g) => {
      const filter = ATTN_FILTER[g.code];
      const one = g.items[0];
      const href = filter ? hashFor(`c/${g.collection}`, filter) : g.count === 1 && one ? `#/c/${one.collection}/${one.id}` : `#/c/${g.collection}`;
      return h('a', { className: 'attn', href, key: `${g.collection}:${g.code}` },
        h('span', { className: `attn-n ${g.code === 'reviewDue' ? 'is-bad' : ''}` }, g.count),
        h('span', { className: 'grow' }, h('b', null, `${L(collections[g.collection]?.label)}: ${t(`attn.${g.code}`)}`),
          h('div', { className: 'muted truncate', style: { fontSize: '12.5px' } }, g.items.map((i) => i.title).join(', '), g.count > g.items.length ? ' ...' : '')),
        h(Icon, { name: 'chevRight', size: 16 }));
    }) : h(Empty, { icon: 'check', title: t('allGood'), text: t('allGoodText') })));
}

function QuickActions({ sitePath, can }) {
  const perms = can.collections;
  return h(Card, { icon: 'bolt', title: t('quickActions'), span: 'span-4' }, h('div', { className: 'card-body' }, h('div', { className: 'quick', style: { gridTemplateColumns: '1fr' } },
    h(LinkButton, { kind: 'primary', icon: 'external', href: sitePath, target: '_blank', rel: 'noopener' }, t('viewSite')),
    h(LinkButton, { icon: 'eye', href: `${sitePath}?preview=1`, target: '_blank', rel: 'noopener' }, t('previewSite')),
    can.globals.company?.update ? h(LinkButton, { icon: 'home', href: '#/g/company' }, t('pageContent')) : null,
    perms.projects?.create ? h(LinkButton, { icon: 'layers', href: '#/c/projects/new' }, t('newProject')) : null,
    perms.media?.create ? h(LinkButton, { icon: 'upload', href: '#/c/media' }, t('uploadPhotos')) : null,
    can.globals.seo?.update ? h(LinkButton, { icon: 'search', href: '#/g/seo' }, t('seoSettings')) : null)));
}

function Drafts({ drafts, scheduled, collections }) {
  return h(Card, { icon: 'edit', title: t('drafts'), span: 'span-6' },
    drafts.length ? h('ul', { className: 'card-list' }, drafts.map((it) => h('li', { key: it.id }, h('a', { href: `#/c/${it.collection}/${it.id}` }, h(Icon, { name: collections[it.collection]?.icon, size: 16 }),
      h('span', { className: 'grow truncate' }, it.title || t('untitled')), h('span', { className: 'muted', style: { fontSize: '12px' } }, relTime(it.updatedAt))))))
      : h('div', { className: 'card-body muted' }, t('noDrafts')),
    scheduled.length ? h('div', { className: 'card-foot' }, h('b', { style: { fontSize: '13px' } }, t('scheduled')),
      scheduled.map((it) => h('a', { key: it.id, className: 'row', style: { marginTop: '6px', textDecoration: 'none' }, href: `#/c/${it.collection}/${it.id}` },
        h(Icon, { name: 'calendar', size: 15 }), h('span', { className: 'grow truncate' }, it.title), h('span', { className: 'muted' }, fmtDate(it.publishAt, true))))) : null);
}

// Share of the texts of one language that are translated, out of date, or missing.
export function TranslationBar({ locale, counts, href = null }) {
  const total = counts.ok + counts.outdated + counts.missing;
  const pct = (x) => (total ? `${(x / total) * 100}%` : '0%');
  const body = [
    h('div', { className: 'row', style: { marginBottom: '8px' }, key: 'head' }, h('span', { className: 'lang' }, locale), h('b', null, t(locale)), h('span', { className: 'grow' }),
      h('span', { className: 'muted' }, total ? `${Math.round((counts.ok / total) * 100)}%` : t('trNone'))),
    h('div', { className: 'bar', key: 'bar' }, h('i', { className: 'b-ok', style: { width: pct(counts.ok) } }), h('i', { className: 'b-warn', style: { width: pct(counts.outdated) } }), h('i', { className: 'b-bad', style: { width: pct(counts.missing) } })),
    h('div', { className: 'legend', key: 'legend' },
      h('span', null, h('i', { style: { background: 'var(--ok)' } }), `${t('trOk')}: ${counts.ok}`),
      h('span', null, h('i', { style: { background: '#E0A100' } }), `${t('trOutdated')}: ${counts.outdated}`),
      h('span', null, h('i', { style: { background: 'var(--bad)' } }), `${t('trMissing')}: ${counts.missing}`)),
  ];
  return href ? h('a', { href, style: { textDecoration: 'none' } }, body) : h('div', null, body);
}

export function Dashboard() {
  const { user, schema, config, can } = useSession();
  const { data: d, error } = useLoad(() => get('/dashboard'), []);
  useTitle(t('dashboard'));
  if (error) return h(ViewError, { error });
  if (!d) return h('div', { className: 'card' }, h(Skeleton, { rows: 8 }));
  const sitePath = schema.routes.home.replace('{locale}', config.defaultLocale).replace('{slug}', '');
  return h('div', { className: 'dash' },
    h(Hero, { user, today: d.today, site: d.site }),
    config.publicPreview ? h(Notice, { icon: 'alert', tone: 'warn' }, h('span', null, t('previewOn'))) : null,
    h(Tiles, { counts: d.counts, collections: schema.collections }),
    h(Attention, { groups: d.attention, collections: schema.collections }),
    h(QuickActions, { sitePath, can }),
    h(Drafts, { drafts: d.drafts, scheduled: d.scheduled, collections: schema.collections }),
    h(Card, { icon: 'translate', title: t('translationProgress'), span: 'span-6' },
      h('div', { className: 'card-body stack' }, Object.entries(d.translation).map(([loc, n]) => h(TranslationBar, { key: loc, locale: loc, counts: n, href: '#/translations' }))),
      h('div', { className: 'card-foot' }, h(Notice, null, h('span', null, t('publicRule'))))),
    h(Card, { icon: 'history', title: t('recent'), head: can.audit ? h(LinkButton, { kind: 'ghost', small: true, href: '#/audit' }, t('audit')) : null },
      h('ul', { className: 'activity' }, d.activity.map((a, i) => h('li', { key: i }, h('span', { className: 'grow' }, actionText(a)), h('time', { title: fmtDate(a.at, true) }, relTime(a.at)))))));
}
