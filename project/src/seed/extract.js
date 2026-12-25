// Read the content of the hand-built public page (content.js, and the few texts kept in site.js,
// index.html and README.md) into one data file, src/seed/data/source.json. Nothing is written
// outside this project; the design folder is only read.
//
//   node src/seed/extract.js            write source.json
//   node src/seed/extract.js --check    (npm run drift) compare the design folder with source.json, and its
//                                       stylesheet and photos with the copies in web/design, and report
//                                       what moved. Exit code 0: nothing, 2: something, 3: no design folder here
//
// content.js is a plain data file of the same owner. It is evaluated in an empty context with a
// time limit, so it can neither read files nor reach the network from here.

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SOURCE_FILE = path.join(here, 'data', 'source.json');
// The intended differences from the hand-built page as first delivered: texts worded differently on
// the site, and chronology entries left out of it. Every other difference is reported by --check.
const EDITS = JSON.parse(fs.readFileSync(path.join(here, 'data', 'edits.json'), 'utf8'));
const TRACKED = ['content.js', 'site.js', 'index.html', 'style.css', 'README.md'];

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// "Georgian<br> Reconstruction<br> <em>and</em> Development<br> <span>Company</span>"
// becomes one row per line with *and* marking the italic word; the underlined last line needs no mark.
function titleLines(html) {
  return html.split(/<br\s*\/?>/i).map((s) => s.replace(/<em>(.*?)<\/em>/gi, '*$1*').replace(/<[^>]+>/g, '').trim()).filter(Boolean);
}

export function readDesign(designDir = config.originalDir) {
  const read = (name) => fs.readFileSync(path.join(designDir, name));
  const files = Object.fromEntries(TRACKED.filter((n) => fs.existsSync(path.join(designDir, n))).map((n) => [n, sha(read(n))]));
  const src = read('content.js').toString('utf8');
  const ctx = vm.createContext(Object.create(null));
  const data = vm.runInContext(`${src}\n;({ copy, email, records, projects, people, projectArchive })`, ctx, { timeout: 2000, filename: 'content.js' });
  const plain = JSON.parse(JSON.stringify(data));

  const site = read('site.js').toString('utf8');
  const h1 = /one\('h1'\)\.innerHTML=language\?'([^']*)':'([^']*)'/.exec(site);
  const langLabel = /setAttribute\('aria-label',language\?'([^']*)':'([^']*)'\)/.exec(site);
  const widths = /\(p\.file==='(\w+)'\?(\d+):(\d+)\)\+'w'/.exec(site);
  const report = /add\(sources,'a','([^']*) ↗'\)\.href=info\.report/.exec(site);
  const html = read('index.html').toString('utf8');
  const desc = /<meta name="description" content="([^"]*)"/.exec(html);
  const title = /<title>([^<]*)<\/title>/.exec(html);
  const robots = /<meta name="robots" content="([^"]*)"/.exec(html);

  // The image ledger of README.md: where each file came from. Used for the internal rights notes.
  const ledger = {};
  if (files['README.md']) {
    const md = read('README.md').toString('utf8');
    for (const m of md.matchAll(/^\| \[([\w.-]+\.jpg)\]\((https:\/\/[^)]+)\) \| ([\d×x ]+) \| (.*) \|$/gm)) {
      ledger[m[1].replace(/\.jpg$/, '')] = { sourceUrl: m[2], pixels: m[3].trim(), note: m[4].trim() };
    }
    for (const m of md.matchAll(/^\| \[[^\]]+\]\((https:\/\/[^)]+)\) \| ([\d.]+) \| photos\/([\w-]+)\.jpg \| (.*) \|$/gm)) {
      ledger[m[3]] = { sourceUrl: m[1], offsetSeconds: Number(m[2]), note: m[4].trim() };
    }
  }

  return {
    files,
    ...plain,
    heroTitle: h1 ? { en: titleLines(h1[2]), ka: titleLines(h1[1]) } : null,
    languageLabel: langLabel ? { en: langLabel[2], ka: langLabel[1] } : null,
    heroWidths: widths ? { [widths[1]]: Number(widths[2]), other: Number(widths[3]) } : null,
    reportLabel: report ? report[1] : null,
    staticHead: { title: title?.[1] ?? null, description: desc?.[1] ?? null, robots: robots?.[1] ?? null },
    ledger,
  };
}

// Apply the intended differences to an extracted tree, in place. Only texts that are exactly the
// recorded ones are touched. Returns what was done: { texts: [[from, to]], records: [index] }.
export function applyEdits(tree, edits = EDITS) {
  const texts = new Map();
  const records = (tree.records || []).map((r, i) => (edits.removedRecords.includes(sha(JSON.stringify(r))) ? i : -1)).filter((i) => i >= 0);
  if (records.length) tree.records = tree.records.filter((_, i) => !records.includes(i));
  const walk = (node) => {
    for (const [k, v] of Object.entries(node)) {
      if (v && typeof v === 'object') walk(v);
      else if (typeof v === 'string' && Object.hasOwn(edits.texts, sha(v))) { node[k] = edits.texts[sha(v)]; texts.set(v, node[k]); }
    }
  };
  walk(tree);
  for (const [name, f] of Object.entries(edits.files)) if (tree.files?.[name] === f.delivered) tree.files[name] = f.kept;
  return { texts: [...texts], records };
}

// What differs between two extracted trees, as dotted paths.
export function diffTrees(a, b, base = '', out = []) {
  if (a === b) return out;
  const isObj = (v) => v && typeof v === 'object';
  if (!isObj(a) || !isObj(b) || Array.isArray(a) !== Array.isArray(b)) { out.push({ path: base, before: a, after: b }); return out; }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diffTrees(a[k], b[k], base ? `${base}.${k}` : k, out);
  return out;
}

// The files the site serves (style.css, photos/, mobile/), as { "photos/a.jpg": sha }.
function servedFiles(dir) {
  const out = {};
  const add = (rel) => { out[rel] = sha(fs.readFileSync(path.join(dir, rel))); };
  if (fs.existsSync(path.join(dir, 'style.css'))) add('style.css');
  for (const sub of ['photos', 'mobile']) {
    if (!fs.existsSync(path.join(dir, sub))) continue;
    for (const e of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) if (e.isFile() && !e.name.startsWith('.')) add(`${sub}/${e.name}`);
  }
  return out;
}

// How the copies in web/design differ from the originals.
export function compareCopies(originalDir = config.originalDir, designDir = config.designDir) {
  const from = servedFiles(originalDir);
  const to = servedFiles(designDir);
  const names = [...new Set([...Object.keys(from), ...Object.keys(to)])].sort();
  return {
    same: names.filter((n) => from[n] && from[n] === to[n]),
    changed: names.filter((n) => from[n] && to[n] && from[n] !== to[n]),
    missing: names.filter((n) => from[n] && !to[n]),
    extra: names.filter((n) => !from[n]),
  };
}

export const hasOriginals = (dir = config.originalDir) => ['content.js', 'site.js', 'index.html', 'style.css'].every((n) => fs.existsSync(path.join(dir, n)));

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!hasOriginals()) {
    console.log(`The hand-built page is not in ${config.originalDir}, so there is nothing to compare with or read. Set GRDC_ORIGINAL_DIR to its folder. The site itself does not need it.`);
    process.exit(3);
  }
  const now = readDesign();
  const edits = applyEdits(now);
  if (edits.texts.length || edits.records.length) console.log(`Intended differences (edits.json): ${edits.texts.length} texts reworded, ${edits.records.length} chronology entry left out.`);
  if (process.argv.includes('--check')) {
    if (!fs.existsSync(SOURCE_FILE)) { console.log('No source.json yet. Run without --check first.'); process.exit(1); }
    const kept = JSON.parse(fs.readFileSync(SOURCE_FILE, 'utf8'));
    const changedFiles = Object.keys({ ...kept.files, ...now.files }).filter((n) => kept.files[n] !== now.files[n]);
    const { files: _a, extractedAt: _b, ...before } = kept;
    const { files: _c, ...after } = now;
    const diffs = diffTrees(before, after);
    console.log(changedFiles.length ? `Design files changed since ${kept.extractedAt}: ${changedFiles.join(', ')}` : `Design files are unchanged since ${kept.extractedAt}.`);
    console.log(diffs.length ? `Content differences: ${diffs.length}` : 'Content read from them is the same as in source.json.');
    for (const d of diffs.slice(0, 60)) console.log(`  ${d.path}\n    was: ${JSON.stringify(d.before)?.slice(0, 160)}\n    now: ${JSON.stringify(d.after)?.slice(0, 160)}`);
    const copies = compareCopies();
    const moved = [...copies.changed, ...copies.missing];
    console.log(moved.length || copies.extra.length
      ? `Copies in ${path.relative(config.root, config.designDir)}: ${copies.same.length} the same, ${copies.changed.length} changed, ${copies.missing.length} missing, ${copies.extra.length} only in the copy.`
      : `Copies in ${path.relative(config.root, config.designDir)}: all ${copies.same.length} files are the same as the originals.`);
    for (const n of copies.extra) console.log(`  only in the copy: ${n}`);
    if (moved.length) console.log('To bring the originals over (this replaces the copies):');
    for (const n of moved) console.log(`  cp -p '${path.join(config.originalDir, n)}' '${path.join(config.designDir, n)}'`);
    process.exit(changedFiles.length || diffs.length || moved.length || copies.extra.length ? 2 : 0);
  }
  fs.mkdirSync(path.dirname(SOURCE_FILE), { recursive: true });
  fs.writeFileSync(SOURCE_FILE, JSON.stringify({ extractedAt: new Date().toISOString(), ...now }, null, 1) + '\n');
  console.log(`Wrote ${path.relative(config.root, SOURCE_FILE)}: ${Object.keys(now.copy).length} strings, ${now.records.length} chronology entries, ${now.projects.length} projects, ${now.people.length} people, ${Object.keys(now.ledger).length} image sources.`);
}
