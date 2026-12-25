// Rules that belong to one kind of record, on top of the generic field checks.
// Each returns a list of { path, code, ... }. `level: 'warning'` does not block saving.
// ctx: { mode: 'draft'|'publish', settings, today, locales, defaultLocale, get(collection, id) }

import { isBlank } from './fields.js';

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// The calendar date in a time zone, as YYYY-MM-DD.
export function zonedDate(date, timeZone) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// Lines of the main heading: one per row, at most six, none empty.
export function heroLines(text) {
  return String(text ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

const verificationRules = (data, ctx) => {
  const e = [];
  const v = data.verification || {};
  if (v.verified && !v.verifiedOn) e.push({ path: 'verification.verifiedOn', code: 'required' });
  if (v.verified && !v.basis) e.push({ path: 'verification.basis', code: 'required' });
  if (v.verifiedOn && v.verifiedOn > ctx.today) e.push({ path: 'verification.verifiedOn', code: 'dateInFuture' });
  return e;
};

export const rules = {
  projects(data, ctx) {
    const e = verificationRules(data, ctx);
    if (ctx.mode === 'publish' && data.image) {
      const m = ctx.get('media', data.image);
      if (m && !m.decorative && isBlank(m.alt?.[ctx.defaultLocale])) e.push({ path: 'image', code: 'altMissing', level: 'warning' });
      if (m && data.hero && m.width && m.width < 1200) e.push({ path: 'image', code: 'heroImageSmall', level: 'warning', min: 1200 });
    }
    if ((data.frames || []).includes(data.image)) e.push({ path: 'frames', code: 'frameRepeatsMain' });
    return e;
  },

  records(data, ctx) {
    const e = verificationRules(data, ctx);
    if (!isBlank(data.url) && isBlank(data.source)) e.push({ path: 'source', code: 'required' });
    if (!isBlank(data.source) && isBlank(data.url) && ctx.mode === 'publish') e.push({ path: 'url', code: 'required' });
    return e;
  },

  people(data, ctx) {
    return verificationRules(data, ctx);
  },

  redirects(data, ctx) {
    const e = [];
    if (!isBlank(data.to) && !/^(\/(?!\/)|https?:\/\/)/.test(data.to)) e.push({ path: 'to', code: 'invalidUrl' });
    if (!isBlank(data.from) && /^\/(admin|api|static|app|vendor|media|shared)(\/|$)/.test(data.from)) e.push({ path: 'from', code: 'reservedPath' });
    if (!isBlank(data.from) && /[\s?#]/.test(data.from)) e.push({ path: 'from', code: 'invalidFormat' });
    if (!isBlank(data.from) && data.from === data.to) e.push({ path: 'to', code: 'redirectLoop' });
    if (!isBlank(data.to) && ctx.findRedirect && ctx.findRedirect(data.to.split(/[?#]/)[0])?.to?.split(/[?#]/)[0] === data.from) e.push({ path: 'to', code: 'redirectLoop' });
    return e;
  },

  media(data, ctx) {
    const e = [];
    if (!data.decorative && isBlank(data.alt?.[ctx.defaultLocale])) e.push({ path: 'alt', locale: ctx.defaultLocale, code: 'altMissing', level: 'warning' });
    if ((data.focusX == null) !== (data.focusY == null)) e.push({ path: data.focusX == null ? 'focusX' : 'focusY', code: 'focusNeedsBoth' });
    return e;
  },

  company(data, ctx) {
    const e = [];
    for (const loc of ctx.locales) {
      const lines = heroLines(data.heroTitle?.[loc]);
      if (lines.length > 6) e.push({ path: 'heroTitle', locale: loc, code: 'tooManyLines', max: 6 });
      if ((data.heroTitle?.[loc] || '').split('*').length % 2 === 0) e.push({ path: 'heroTitle', locale: loc, code: 'unpairedMark' });
    }
    return e;
  },

  seo(data, ctx) {
    const e = [];
    for (const loc of ctx.locales) {
      const t = data.title?.[loc] || '';
      const d = data.description?.[loc] || '';
      if ([...t].length > 60) e.push({ path: 'title', locale: loc, code: 'seoTitleLong', level: 'warning' });
      if (!isBlank(t) && isBlank(d)) e.push({ path: 'description', locale: loc, code: 'seoDescMissing', level: 'warning' });
      else if (!isBlank(d) && [...d].length > 160) e.push({ path: 'description', locale: loc, code: 'seoDescLong', level: 'warning' });
    }
    if (data.shareImage) {
      const m = ctx.get('media', data.shareImage);
      if (m && m.mime === 'image/svg+xml') e.push({ path: 'shareImage', code: 'shareImageSvg' });
      else if (m && m.width && m.height && (m.width < 600 || m.height < 315)) e.push({ path: 'shareImage', code: 'shareImageSmall', level: 'warning' });
    }
    if (data.organizationConfirmed && isBlank(data.country)) e.push({ path: 'country', code: 'required' });
    return e;
  },
};

// Tidy values before they are stored.
export const transforms = {
  redirects(data) {
    if (typeof data.from === 'string' && data.from.length > 1) data.from = data.from.replace(/\/+$/, '');
    return data;
  },
  company(data) {
    for (const loc of Object.keys(data.heroTitle || {})) data.heroTitle[loc] = heroLines(data.heroTitle[loc]).join('\n');
    if (typeof data.email === 'string') data.email = data.email.toLowerCase();
    return data;
  },
  records(data) {
    if (typeof data.year === 'string') data.year = data.year.trim();
    return data;
  },
};

// Is a published record allowed out to the public pages? GRDC has no extra gate:
// what staff publish is what the site shows. Confirmation is tracked, not enforced.
export function passesPublicGate() {
  return true;
}

// Things staff should look at, for the dashboard. Each is { code, ... }.
export function attentionFor(collection, data, { settings, today, defaultLocale = 'en' }) {
  const out = [];
  const stale = addDays(today, -Math.round((settings.verificationStaleMonths ?? 12) * 30.44));
  const ver = data.verification;
  if (ver) {
    if (!ver.verified) out.push({ code: 'unverified' });
    if (ver.verified && ver.verifiedOn && ver.verifiedOn < stale) out.push({ code: 'staleVerification', date: ver.verifiedOn });
    if (ver.reviewOn && ver.reviewOn <= today) out.push({ code: 'reviewDue', date: ver.reviewOn });
  }
  if (collection === 'media') {
    if (!data.decorative && isBlank(data.alt?.[defaultLocale])) out.push({ code: 'altMissing' });
    if (!data.rightsCleared) out.push({ code: 'rightsOpen' });
  }
  return out;
}
