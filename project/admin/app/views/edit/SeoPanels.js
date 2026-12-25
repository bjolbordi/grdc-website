// For the search settings: how the page would look as a search result and as a shared link,
// drawn from the form as it stands, with what the rest of the site adds (the lead text when no
// description is written, the picture in force, whether search engines are let in).

import { createElement as h } from 'react';
import { seoHealth, clip } from '/shared/seo.js';
import { Icon } from '../../ui/Icon.js';
import { Notice, Panel } from '../../ui/bits.js';
import { useSession } from '../../session.js';
import { useLoad } from '../../hooks.js';
import { get } from '../../lib/api.js';
import { t } from '../../lib/i18n.js';
import { count } from '../../lib/util.js';
import { indexingText } from '../../content/status.js';

const SMALL = { fontSize: '12px' };

// A length against the room a search result gives it.
function Meter({ n, good, max }) {
  return h('div', { className: 'meter' }, h('i', { className: n > max ? 'is-bad' : n < good ? 'is-warn' : '', style: { width: `${Math.min(100, (n / max) * 100)}%` } }));
}

function SearchResult({ title, description, url, siteName }) {
  const full = title || siteName;
  return h('div', { className: 'stack', style: { gap: '12px' } },
    h('div', { className: 'serp' },
      h('div', { className: 'serp-url' }, url),
      h('div', { className: 'serp-title' }, clip(full, 62)),
      h('div', { className: 'serp-desc' }, description ? clip(description, 160) : h('span', { className: 'muted' }, t('seo.descMissing')))),
    h('div', null, h('div', { className: 'muted', style: SMALL }, t('seoTitleLen', { n: count(full) })), h(Meter, { n: count(full), good: 20, max: 62 })),
    h('div', null, h('div', { className: 'muted', style: SMALL }, t('seoDescLen', { n: count(description) })), h(Meter, { n: count(description), good: 70, max: 160 })));
}

// What the previews need from outside the form. Asked once.
function useSiteContext() {
  const { config } = useSession();
  const { data } = useLoad(async () => {
    const [company, sitemap, ...perLocale] = await Promise.all([get('/g/company'), get('/sitemap'), ...config.locales.map((l) => get(`/seo?locale=${l}`))]);
    return {
      intro: company.data.intro || {}, status: sitemap.status,
      image: Object.fromEntries(config.locales.map((l, i) => [l, perLocale[i].meta.og.image?.url?.replace(config.siteUrl, '') || null])),
    };
  }, []);
  return data || { intro: {}, status: null, image: {} };
}

// data: the search settings as typed; refs: the photos the form knows; locale: the language to preview.
export function SeoPanels({ data, refs, locale }) {
  const { config, schema } = useSession();
  const site = useSiteContext();
  const siteName = data.siteName || config.siteName || 'GRDC';
  const title = data.title?.[locale] || '';
  const written = data.description?.[locale] || '';
  const description = written || site.intro[locale] || '';
  const url = config.siteUrl + schema.routes.home.replace('{locale}', locale).replace('{slug}', '');
  const notes = title ? seoHealth({ title: { [locale]: title }, description: { [locale]: written }, noindex: false, locales: [locale] }) : [];
  const picked = data.shareImage ? refs[data.shareImage]?.url : null;
  const image = picked || site.image[locale];
  const tag = locale.toUpperCase();
  return [
    h(Panel, { key: 'search', title: `${t('seoPreview')} · ${tag}` },
      title ? h(SearchResult, { title, description, url, siteName }) : h('p', { className: 'muted' }, t('seoNoLocale')),
      notes.length ? h('ul', { className: 'checklist', style: { marginTop: '12px' } }, notes.map((n) => h('li', { key: n.code },
        h('span', { className: n.level === 'info' ? 'ic-ok' : 'ic-warn' }, h(Icon, { name: n.level === 'info' ? 'info' : 'alert', size: 14 })), h('span', null, t(`seo.${n.code}`))))) : null,
      site.status ? h(Notice, { icon: site.status.indexable ? 'check' : 'alert', tone: site.status.indexable ? '' : 'warn', style: { marginTop: '12px' } }, h('span', null, indexingText(site.status))) : null,
      h('p', { className: 'muted', style: { ...SMALL, marginTop: '10px' } }, t(data.organizationConfirmed ? 'orgOn' : 'orgOff'))),
    h(Panel, { key: 'share', title: `${t('sharePreview')} · ${tag}` },
      image ? h('div', { className: 'preview-img' }, h('img', { src: image, alt: '' })) : h('p', { className: 'muted' }, t('shareNoImage')),
      h('div', { className: 'serp', style: { marginTop: '10px' } },
        h('div', { className: 'serp-url' }, siteName),
        h('div', { className: 'serp-title' }, data.shareTitle?.[locale] || title || siteName),
        h('div', { className: 'serp-desc' }, clip(data.shareDescription?.[locale] || description, 200))),
      image && !picked ? h('p', { className: 'muted', style: { ...SMALL, marginTop: '10px' } }, t('shareSavedNote')) : null),
  ];
}
