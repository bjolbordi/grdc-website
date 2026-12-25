// SEO building blocks: page metadata, hreflang sets, JSON-LD, sitemap, robots.
// Pure functions over already-public data. No imports, so the admin loads the same
// file (served at /shared/seo.js) for its search-result preview.

const blank = (v) => v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

export const OG_LOCALE = { ka: 'ka_GE', en: 'en_GB' };

export function clip(text, max) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if ([...s].length <= max) return s;
  const cut = [...s].slice(0, max - 1).join('');
  const at = cut.lastIndexOf(' ');
  return (at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.-]+$/, '') + '…';
}

// One URL per language the page exists in, each listing all of them, plus x-default.
export function alternates(siteUrl, routeFn, locales, defaultLocale) {
  const out = {};
  for (const l of locales) out[l] = siteUrl + routeFn(l);
  const fallback = locales.includes(defaultLocale) ? defaultLocale : locales[0];
  if (fallback) out['x-default'] = siteUrl + routeFn(fallback);
  return out;
}

// title is used as written: the home page of a one-page site carries the whole title itself.
export function buildMeta({ siteUrl, locale, locales, defaultLocale, routeFn, title, description, siteName, indexable, image = null,
  shareTitle = '', shareDescription = '' }) {
  const canonical = siteUrl + routeFn(locale);
  const fullTitle = blank(title) ? siteName : title;
  return {
    title: fullTitle,
    description: clip(description, 160),
    canonical,
    alternates: indexable ? alternates(siteUrl, routeFn, locales, defaultLocale) : {},
    robots: indexable ? 'index, follow' : 'noindex, nofollow',
    og: {
      type: 'website', title: blank(shareTitle) ? fullTitle : shareTitle, description: clip(blank(shareDescription) ? description : shareDescription, 200), url: canonical,
      siteName, locale: OG_LOCALE[locale] || locale,
      alternateLocales: locales.filter((l) => l !== locale).map((l) => OG_LOCALE[l] || l),
      image,
    },
  };
}

const compact = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => !blank(v)));

export const orgId = (siteUrl) => `${siteUrl}/#organization`;

export function websiteJsonLd({ siteUrl, url, name, locale, withPublisher = false }) {
  return compact({
    '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${siteUrl}/#website`, url, name, inLanguage: locale,
    publisher: withPublisher ? { '@id': orgId(siteUrl) } : null,
  });
}

// Only fields that are filled in are written; nothing is guessed. The caller passes this
// only once staff have marked the organisation data as confirmed.
export function organizationJsonLd({ siteUrl, url, name, legalName, email, foundingYear, address = {}, sameAs = [], logo = null }) {
  const postal = compact({ '@type': 'PostalAddress', streetAddress: address.street, addressLocality: address.locality, postalCode: address.postalCode, addressCountry: address.country });
  return compact({
    '@context': 'https://schema.org', '@type': 'Organization', '@id': orgId(siteUrl),
    name, legalName, url, email, logo,
    foundingDate: foundingYear,
    address: Object.keys(postal).length > 1 ? postal : null,
    sameAs: sameAs.filter(Boolean),
  });
}

const xml = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

// entries: [{ loc, lastmod, alternates: { ka: url, en: url, 'x-default': url } }]
export function sitemapXml(entries) {
  const rows = entries.map((e) => {
    const links = Object.entries(e.alternates || {})
      .map(([lang, href]) => `    <xhtml:link rel="alternate" hreflang="${xml(lang)}" href="${xml(href)}"/>`).join('\n');
    return `  <url>\n    <loc>${xml(e.loc)}</loc>${e.lastmod ? `\n    <lastmod>${xml(e.lastmod.slice(0, 10))}</lastmod>` : ''}${links ? '\n' + links : ''}\n  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${rows.join('\n')}${rows.length ? '\n' : ''}</urlset>\n`;
}

export function robotsTxt(siteUrl, { blockAll = false } = {}) {
  if (blockAll) return 'User-agent: *\nDisallow: /\n';
  return `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${siteUrl}/sitemap.xml\n`;
}

// What an editor should fix for search engines, per language. Codes only; the admin words them.
export function seoHealth({ title, description, noindex, locales }) {
  const out = [];
  for (const loc of locales) {
    const t = title?.[loc] || '';
    const d = description?.[loc] || '';
    if (blank(t)) continue;
    if ([...t].length > 60) out.push({ code: 'titleLong', locale: loc, level: 'warning' });
    if (blank(d)) out.push({ code: 'descMissing', locale: loc, level: 'warning' });
    else if ([...d].length < 70) out.push({ code: 'descShort', locale: loc, level: 'info' });
    else if ([...d].length > 160) out.push({ code: 'descLong', locale: loc, level: 'warning' });
  }
  if (noindex) out.push({ code: 'noindexOn', level: 'warning' });
  return out;
}
