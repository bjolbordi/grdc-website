// What the public page is allowed to know: published records only, internal fields dropped,
// plus the metadata search engines and link previews read. Nothing here writes.

import { collections, routes } from '../schema/schema.js';
import { stringsFor } from '../core/strings.js';
import { heroLines } from '../core/rules.js';
import { isBlank } from '../core/fields.js';
import * as seo from '../core/seo.js';

const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/;

export class Public {
  constructor(content, cfg) {
    this.c = content;
    this.db = content.db;
    this.cfg = cfg;
    this.cache = new Map();
    this.cacheKey = '';
  }

  locale(value) {
    return this.cfg.locales.includes(value) ? value : this.cfg.defaultLocale;
  }

  // Answers are kept until anything is written or the calendar day changes.
  memo(key, fn) {
    const stamp = `${this.c.revision()}|${this.c.today()}`;
    if (stamp !== this.cacheKey) {
      this.cache.clear();
      this.cacheKey = stamp;
    }
    if (!this.cache.has(key)) this.cache.set(key, fn());
    return this.cache.get(key);
  }

  // Published records in the order staff gave them. A preview reads the working copy and includes drafts.
  rows(collection, preview = false) {
    const sql = preview
      ? 'SELECT id, data AS doc, updated_at, created_at FROM docs WHERE collection = ? AND deleted_at IS NULL'
      : "SELECT id, published AS doc, updated_at, created_at FROM docs WHERE collection = ? AND deleted_at IS NULL AND is_public = 1 AND status = 'published'";
    return this.memo(`rows:${collection}:${preview}`, () =>
      this.db.prepare(sql).all(collection)
        .map((r) => ({ id: r.id, updatedAt: r.updated_at, createdAt: r.created_at, d: JSON.parse(r.doc) }))
        .sort((a, b) => (a.d.order ?? 0) - (b.d.order ?? 0) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)));
  }

  mediaData(id) {
    if (!id) return null;
    const all = this.memo('media', () => new Map(
      this.db.prepare("SELECT id, data FROM docs WHERE collection = 'media' AND deleted_at IS NULL").all().map((r) => [r.id, JSON.parse(r.data)])));
    return all.get(id) || null;
  }

  // A photo as the page needs it. Internal notes (licence, source, rights) stay behind.
  image(id) {
    const m = this.mediaData(id);
    if (!m || !m.url) return null;
    const pair = (v) => Object.fromEntries(this.cfg.locales.map((l) => [l, m.decorative ? '' : v?.[l] || '']));
    return {
      src: m.url, w: m.width || null, h: m.height || null,
      small: m.smallUrl || null, smallW: m.smallUrl ? m.smallWidth || null : null,
      focus: m.focusX != null && m.focusY != null ? `${m.focusX}% ${m.focusY}%` : null,
      alt: pair(m.alt), kind: m.kind || null,
    };
  }

  text(v) {
    return Object.fromEntries(this.cfg.locales.map((l) => [l, typeof v?.[l] === 'string' ? v[l] : '']));
  }

  // Everything the page draws, in every language, so the language switch needs no second request.
  payload(preview = false) {
    return this.memo(`payload:${preview}`, () => {
      const { locales } = this.cfg;
      const co = this.c.getGlobal('company');
      const overrides = this.c.getStrings();
      const page = {};
      for (const l of locales) {
        page[l] = {
          name: co.name[l], sector: co.sector[l], heroLines: heroLines(co.heroTitle[l]),
          intro: co.intro[l], history: co.history[l], partners: co.partners[l],
          recordsTitle: co.recordsTitle[l], recordsNote: co.recordsNote[l],
          projectsTitle: co.projectsTitle[l], projectsNote: co.projectsNote[l],
          teamLead: co.teamLead[l], teamNote: co.teamNote[l],
          address: co.address[l], contactNote: co.contactNote[l], footerNote: co.footerNote[l],
        };
      }
      const head = {};
      for (const l of locales) {
        const m = this.seoFor(l, preview).meta;
        head[l] = { title: m.title, description: m.description, canonical: m.canonical, ogTitle: m.og.title, ogDescription: m.og.description, ogLocale: m.og.locale, ogImageAlt: m.og.image?.alt?.[l] ?? null };
      }
      return {
        locales, defaultLocale: this.cfg.defaultLocale,
        paths: Object.fromEntries(locales.map((l) => [l, routes.home(l)])),
        t: Object.fromEntries(locales.map((l) => [l, stringsFor(l, overrides)])),
        page, head,
        email: co.email || '',
        records: this.rows('records', preview).map((r) => ({
          id: r.id, year: r.d.year, source: r.d.source || '', url: r.d.url || null, title: this.text(r.d.title), body: this.text(r.d.body),
        })),
        projects: this.rows('projects', preview).map((r) => ({
          id: r.id, slug: r.d.slug, icon: r.d.icon || 'building', hero: r.d.hero === true,
          image: this.image(r.d.image),
          name: this.text(r.d.name), type: this.text(r.d.type), place: this.text(r.d.place), text: this.text(r.d.text), notes: this.text(r.d.notes),
          frames: (r.d.frames || []).map((id) => this.image(id)).filter(Boolean),
          links: (r.d.links || []).filter((x) => x.url).map((x) => ({ id: x.id, label: this.text(x.label), url: x.url })),
        })),
        people: this.rows('people', preview).map((r) => ({
          id: r.id, name: this.text(r.d.name), title: this.text(r.d.title), photo: this.image(r.d.photo),
        })),
      };
    });
  }

  // -------------------------------------------------------------------- seo

  // May search engines index the site? Only on its real HTTPS address, with the switch on, and never in preview.
  status() {
    const s = this.c.getGlobal('seo');
    const reasons = [];
    if (LOCAL.test(this.cfg.siteUrl)) reasons.push('localAddress');
    else if (!this.cfg.siteUrl.startsWith('https://')) reasons.push('notHttps');
    if (s.indexing !== true) reasons.push('switchOff');
    if (this.cfg.publicPreview) reasons.push('previewMode');
    return { siteUrl: this.cfg.siteUrl, indexable: reasons.length === 0, reasons, organizationConfirmed: s.organizationConfirmed === true };
  }

  indexable() {
    return this.status().indexable;
  }

  siteName() {
    return this.c.getGlobal('seo').siteName || 'GRDC';
  }

  shareImage(preview = false) {
    const s = this.c.getGlobal('seo');
    const own = this.image(s.shareImage);
    if (own) return { ...own, mime: this.mediaData(s.shareImage).mime };
    const first = this.rows('projects', preview).find((r) => r.d.hero && r.d.image && this.image(r.d.image));
    return first ? { ...this.image(first.d.image), mime: this.mediaData(first.d.image).mime } : null;
  }

  // Metadata and structured data of the page in one language.
  seoFor(locale, preview = false) {
    const { siteUrl, locales, defaultLocale } = this.cfg;
    const s = this.c.getGlobal('seo');
    const co = this.c.getGlobal('company');
    const siteName = this.siteName();
    const indexable = this.indexable() && !preview;
    const img = this.shareImage(preview);
    const meta = seo.buildMeta({
      siteUrl, locale, locales, defaultLocale, routeFn: routes.home, siteName, indexable,
      title: s.title?.[locale] || [siteName, co.name?.[locale]].filter(Boolean).join(' | '),
      description: s.description?.[locale] || co.intro?.[locale] || '',
      shareTitle: s.shareTitle?.[locale] || '', shareDescription: s.shareDescription?.[locale] || '',
      image: img ? { url: siteUrl + img.src, width: img.w, height: img.h, type: img.mime, alt: img.alt } : null,
    });
    // The other language versions of this address, for the language switch (kept even when the page is not indexed).
    meta.languages = Object.fromEntries(locales.map((l) => [l, routes.home(l)]));
    meta.verification = indexable && !isBlank(s.googleVerification) ? s.googleVerification : null;
    const url = meta.canonical;
    const jsonLd = [seo.websiteJsonLd({ siteUrl, url, name: siteName, locale, withPublisher: s.organizationConfirmed === true })];
    // The company's name, email and address are published as structured data only once staff confirm them.
    if (s.organizationConfirmed === true) {
      jsonLd.push(seo.organizationJsonLd({
        siteUrl, url, name: co.name?.[locale], legalName: s.legalName, email: co.email, foundingYear: s.foundingYear,
        address: { street: s.streetAddress?.[locale], locality: s.locality?.[locale], postalCode: s.postalCode, country: s.country },
        sameAs: (s.sameAs || []).map((x) => x.url),
      }));
    }
    return { path: routes.home(locale), locale, meta, jsonLd };
  }

  lastModified() {
    const a = this.db.prepare("SELECT MAX(updated_at) AS t FROM docs WHERE deleted_at IS NULL AND is_public = 1 AND collection IN ('projects', 'records', 'people')").get().t;
    const b = this.db.prepare("SELECT MAX(updated_at) AS t FROM globals WHERE key IN ('company', 'seo', 'strings')").get().t;
    return [a, b].filter(Boolean).sort().pop() || null;
  }

  sitemapEntries() {
    if (!this.indexable()) return [];
    const { siteUrl, locales, defaultLocale } = this.cfg;
    const alt = seo.alternates(siteUrl, routes.home, locales, defaultLocale);
    const lastmod = this.lastModified();
    return locales.map((l) => ({ loc: siteUrl + routes.home(l), lastmod, alternates: alt }));
  }

  sitemap() {
    return this.memo('sitemap', () => seo.sitemapXml(this.sitemapEntries()));
  }

  robots() {
    // A site that is not on its real address yet, or not released for indexing, stays out of search engines.
    return seo.robotsTxt(this.cfg.siteUrl, { blockAll: !this.indexable() });
  }

  redirectFor(pathname) {
    const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    const row = this.db.prepare("SELECT data FROM docs WHERE collection = 'redirects' AND slug = ? AND deleted_at IS NULL").get(p);
    if (!row) return null;
    const d = JSON.parse(row.data);
    return { to: d.to, code: d.code === '302' ? 302 : 301 };
  }

  // What the admin shows about one collection's place on the site.
  static publicCollections() {
    return Object.values(collections).filter((d) => d.public).map((d) => d.slug);
  }
}
