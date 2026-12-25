// Georgian/Latin normalisation for search, sorting and slugs.
// Pure: no imports, runs in Node and in the browser (served at /shared/translit.js).

const KA_TO_LAT = {
  ა: 'a', ბ: 'b', გ: 'g', დ: 'd', ე: 'e', ვ: 'v', ზ: 'z', თ: 't', ი: 'i', კ: 'k', ლ: 'l', მ: 'm', ნ: 'n',
  ო: 'o', პ: 'p', ჟ: 'zh', რ: 'r', ს: 's', ტ: 't', უ: 'u', ფ: 'p', ქ: 'k', ღ: 'gh', ყ: 'q', შ: 'sh',
  ჩ: 'ch', ც: 'ts', ძ: 'dz', წ: 'ts', ჭ: 'ch', ხ: 'kh', ჯ: 'j', ჰ: 'h',
};

// A coarse sound code. Georgian letters and the Latin spellings people use for
// them land on the same code, so "zara", "ზარა" and "birja"/"ბირჟა" meet.
const KA_SKELETON = {
  ა: 'a', ბ: 'b', გ: 'g', დ: 'd', ე: 'e', ვ: 'v', ზ: 'z', თ: 't', ი: 'i', კ: 'k', ლ: 'l', მ: 'm', ნ: 'n',
  ო: 'o', პ: 'p', ჟ: 'j', რ: 'r', ს: 's', ტ: 't', უ: 'u', ფ: 'p', ქ: 'k', ღ: 'g', ყ: 'k', შ: 's',
  ჩ: 'c', ც: 'c', ძ: 'z', წ: 'c', ჭ: 'c', ხ: 'x', ჯ: 'j', ჰ: 'h',
};
const LAT_DIGRAPH = { sh: 's', ch: 'c', ts: 'c', tz: 'c', dz: 'z', zh: 'j', kh: 'x', gh: 'g', ph: 'p', ck: 'k', qu: 'k', th: 't' };
const LAT_SINGLE = { q: 'k', w: 'v', y: 'i', f: 'p' };

// Georgian QWERTY layout: what a Georgian word looks like when typed with the Latin layout on.
const LAYOUT = {
  a: 'ა', b: 'ბ', g: 'გ', d: 'დ', e: 'ე', v: 'ვ', z: 'ზ', T: 'თ', i: 'ი', k: 'კ', l: 'ლ', m: 'მ', n: 'ნ',
  o: 'ო', p: 'პ', J: 'ჟ', r: 'რ', s: 'ს', t: 'ტ', u: 'უ', f: 'ფ', q: 'ქ', R: 'ღ', y: 'ყ', S: 'შ', C: 'ჩ',
  c: 'ც', Z: 'ძ', w: 'წ', W: 'ჭ', x: 'ხ', j: 'ჯ', h: 'ჰ',
};

const GEORGIAN = /[\u10D0-\u10FF]/;

// Lower-case, Mtavruli and Asomtavruli capitals to Mkhedruli, accents removed.
export function fold(text) {
  let out = '';
  for (const ch of String(text ?? '')) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x1c90 && cp <= 0x1cbf) out += String.fromCodePoint(cp - 0xbc0);
    else if (cp >= 0x10a0 && cp <= 0x10c5) out += String.fromCodePoint(cp + 0x30);
    else out += ch;
  }
  return out.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

export function isGeorgian(text) {
  return GEORGIAN.test(String(text ?? ''));
}

export function romanize(text) {
  let out = '';
  for (const ch of fold(text)) out += KA_TO_LAT[ch] ?? ch;
  return out;
}

export function layoutToGeorgian(text) {
  let out = '';
  for (const ch of String(text ?? '')) out += LAYOUT[ch] ?? ch;
  return out;
}

// xVariant: Georgians also write ხ as a bare "x"; brand names use x for "ks".
function skeletonOf(token, xAsKh) {
  const s = fold(token);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (KA_SKELETON[ch]) { out += KA_SKELETON[ch]; continue; }
    const two = s.slice(i, i + 2);
    if (LAT_DIGRAPH[two]) { out += LAT_DIGRAPH[two]; i++; continue; }
    if (ch === 'c') { out += /[eiy]/.test(s[i + 1] || '') ? 's' : 'k'; continue; }
    if (ch === 'x') { out += xAsKh ? 'x' : 'ks'; continue; }
    out += LAT_SINGLE[ch] ?? ch;
  }
  return out.replace(/(.)\1+/g, '$1');
}

export function skeleton(token) {
  return skeletonOf(token, false);
}

export function tokens(text) {
  return fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

// Everything a record should be findable by: the folded words, their sound
// codes, and the words run together ("H&M" is found by "hm").
export function searchKeys(texts) {
  const out = new Set();
  for (const text of [].concat(texts || [])) {
    const toks = tokens(text);
    for (const t of toks) {
      out.add(t);
      out.add(skeleton(t));
    }
    if (toks.length > 1) {
      const joined = toks.join('');
      if (joined.length <= 24) {
        out.add(joined);
        out.add(skeleton(joined));
      }
    }
  }
  out.delete('');
  return [...out].join(' ');
}

// The stem of a Georgian noun typed in the nominative or plural, or null.
function georgianStem(word) {
  if (!GEORGIAN.test(word)) return null;
  const m = /^(.{3,}?)(ები|ი)$/u.exec(word);
  return m ? m[1] : null;
}

// The forms one typed word may match under: as typed, its sound code, the
// "x means ხ" reading, and the wrong-keyboard-layout reading.
export function queryForms(word) {
  const forms = new Set();
  const raw = fold(word);
  if (!raw) return [];
  forms.add(raw);
  forms.add(skeletonOf(raw, false));
  forms.add(skeletonOf(raw, true));
  // "წიგნი" should find "წიგნები": matching is by prefix, so the bare stem is enough.
  const stem = georgianStem(raw);
  if (stem) {
    forms.add(stem);
    forms.add(skeletonOf(stem, false));
  }
  if (!isGeorgian(word) && /[A-Za-z]/.test(word)) {
    const ka = layoutToGeorgian(word);
    if (isGeorgian(ka)) {
      for (const t of tokens(ka)) {
        forms.add(t);
        forms.add(skeleton(t));
      }
    }
  }
  forms.delete('');
  // A sound code that collapsed to a letter or two ("qqqq" becomes "k") would match half the list.
  const min = Math.min([...raw].length, 3);
  return [...forms].filter((f) => /^[\p{L}\p{N}]+$/u.test(f) && [...f].length >= min);
}

// An SQLite FTS5 MATCH expression: every typed word must match (as a prefix) in one of its forms.
export function ftsQuery(q) {
  const words = String(q ?? '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 6);
  const parts = [];
  for (const w of words) {
    const forms = queryForms(w);
    if (forms.length) parts.push('(' + forms.map((f) => `"${f}"*`).join(' OR ') + ')');
  }
  return parts.join(' AND ');
}

// Words a slug may not be where it would become the first part of an address: the server's own
// paths and the languages of the site.
const RESERVED_SLUGS = new Set(['admin', 'api', 'app', 'static', 'vendor', 'media', 'shared', 'en', 'ka', 'sitemap', 'robots', 'healthz', 'new']);

export function slugify(text) {
  return romanize(text)
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

// scope 'top': the slug would be the first part of an address. No scope: nothing is reserved.
// (The site is one page today and no slug is part of an address, so no field asks for a scope yet.)
export function isReservedSlug(slug, scope = null) {
  return scope === 'top' && RESERVED_SLUGS.has(slug);
}

export function isValidSlug(slug) {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(slug ?? '')) && String(slug).length <= 80;
}

// A string whose plain byte order gives the order people expect in a list:
// in Georgian lists Georgian-script names come first, then Latin ones.
export function sortKey(locale, text) {
  const s = fold(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (locale === 'ka') return (isGeorgian(s[0] || '') ? '0' : '1') + s;
  return (isGeorgian(s[0] || '') ? '1' : '0') + s;
}
