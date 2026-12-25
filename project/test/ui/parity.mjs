// Is the React page the same page as the hand-built one?
//
//   node --disable-warning=ExperimentalWarning test/ui/parity.mjs [--shots <folder>]
//
// Both are opened in one headless Chrome, side by side in time: the hand-built page straight
// from the design folder (index.html + content.js + site.js), the React page from a throw-away
// copy of this application filled by the seed. For each screen size, language and state the two
// are compared three ways: the tree of elements with their texts and attributes, the position
// and size of every element, and the screenshot, pixel by pixel.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './cdp.mjs';
import { startApp, serveFolder, decodePng, diffPixels } from '../helpers.mjs';
import { config } from '../../src/config.js';
import { HERO_SIZES } from '../../web/app/util.js';
import { applyEdits, hasOriginals, readDesign } from '../../src/seed/extract.js';

const shotsAt = process.argv.indexOf('--shots');
const shotDir = shotsAt > 0 ? path.resolve(process.argv[shotsAt + 1]) : null;

const only = (flag, all) => { const at = process.argv.indexOf(flag); return at > 0 ? all.filter((x) => String(x).startsWith(process.argv[at + 1])) : all; };
const SIZES = only('--size', [[1440, 900], [1024, 768], [768, 1024], [390, 844], [360, 740]]);
const LANGS = only('--lang', ['en', 'ka']);

// What the page looks like to a reader and to assistive technology, as plain data.
const SNAPSHOT = `(() => {
  const keep = ['href', 'alt', 'aria-label', 'aria-pressed', 'aria-expanded', 'aria-invalid', 'aria-controls', 'aria-haspopup', 'aria-live', 'aria-atomic',
    'aria-labelledby', 'aria-describedby', 'aria-hidden', 'lang', 'role', 'for', 'type', 'required', 'readonly', 'maxlength', 'rows', 'autocomplete', 'tabindex', 'hidden', 'novalidate', 'viewBox', 'd', 'sizes'];
  const file = (u) => { try { const p = new URL(u, location.href); return /^https?:/.test(p.protocol) && p.host === location.host ? p.pathname.split('/').slice(-2).join('/').replace(/^static\\//, '') + p.hash : u; } catch { return u; } };
  const out = [];
  const walk = (el, depth) => {
    for (const child of el.children) {
      const tag = child.tagName.toLowerCase();
      if (tag === 'script' || tag === 'link' || tag === 'style') continue;
      if (child.id === 'root') { walk(child, depth); continue; }
      // What a closed dialog holds is neither shown nor reachable. (Before its first opening the React
      // page already has the close button's wording and labels in place; the hand-built page adds them on opening.)
      if (child.parentElement.closest('dialog:not([open])')) continue;
      const cs = getComputedStyle(child);
      const r = child.getBoundingClientRect();
      const attrs = {};
      for (const name of keep) {
        if (!child.hasAttribute(name)) continue;
        const raw = child.getAttribute(name);
        attrs[name] = name === 'href' && !/^(#|mailto:|https?:)/.test(raw) ? file(raw) : raw;
      }
      if (tag === 'img') { attrs.src = file(child.currentSrc || child.src); attrs.srcset = (child.getAttribute('srcset') || '').split(',').map((s) => { const [u, w] = s.trim().split(/\\s+/); return u ? file(u) + ' ' + w : ''; }).join(', '); }
      if (tag === 'use') attrs.use = child.getAttribute('href');
      if (tag === 'input' || tag === 'textarea') attrs.value = child.value;
      out.push({
        depth, tag, id: child.id || '', cls: [...child.classList].sort().join(' '),
        text: tag === 'textarea' ? '' : [...child.childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).map((n) => n.data.replace(/\\s+/g, ' ').trim()).join('|'),
        attrs,
        box: [r.x + scrollX, r.y + scrollY, r.width, r.height].map((n) => Math.round(n * 2) / 2),
        style: [cs.display, cs.visibility, cs.position, cs.color, cs.backgroundColor, cs.fontSize, cs.fontWeight, cs.fontStyle, cs.lineHeight, cs.objectPosition, cs.filter, cs.opacity, cs.textDecorationLine, cs.order].join(';'),
      });
      walk(child, depth + 1);
    }
  };
  walk(document.body, 0);
  return { title: document.title, lang: document.documentElement.lang, focus: document.activeElement ? document.activeElement.tagName + '#' + document.activeElement.id : '', scroll: Math.round(scrollY), items: out };
})()`;

const SETTLE = `(async () => {
  for (const img of document.images) img.loading = 'eager';
  await Promise.all([...document.images].map((img) => img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; })));
  await Promise.all([...document.images].map((img) => img.decode().catch(() => null)));
  await document.fonts.ready;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return [...document.images].filter((i) => !i.naturalWidth).length;
})()`;

// The states a visitor can put the page into. Each runs the same steps on both pages.
const STATES = [
  { name: 'first view', wholePage: true, steps: [] },
  { name: 'second gallery image', steps: [`document.querySelectorAll('.gallery .controls button')[1].click()`] },
  { name: 'project 2 open', steps: [`document.querySelectorAll('#list .action')[1].click()`] },
  { name: 'project 2, third image', steps: [`document.querySelectorAll('#list .action')[1].click()`, `document.querySelectorAll('#thumbs button')[2].click()`] },
  { name: 'project 1 then next project twice', steps: [`document.querySelectorAll('#list .action')[0].click()`, `document.getElementById('advance').click()`, `document.getElementById('advance').click()`] },
  { name: 'project 5 open then closed', steps: [`document.querySelectorAll('#list .action')[4].click()`, `document.getElementById('dismiss').click()`] },
  { name: 'menu open', compactOnly: true, steps: [`document.getElementById('menu').click()`] },
  { name: 'form with errors', steps: [`document.querySelector('#letter .action').click()`] },
  {
    name: 'form with a prepared draft',
    steps: [`(() => { const set = (id, v) => { const el = document.getElementById(id); const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
      set('sender', 'Test Visitor'); set('reply', 'visitor@example.test'); set('message', 'First line\\nSecond line'); })()`, `document.querySelector('#letter .action').click()`],
  },
  { name: 'language switched on the page', steps: [`window.scrollTo(0, document.getElementById('projects').offsetTop + 200)`, `[...document.querySelectorAll('.languages button')].find((b) => b.getAttribute('aria-pressed') === 'false').click()`] },
];

function compare(a, b) {
  const out = [];
  if (a.title !== b.title) out.push(`title: "${a.title}" / "${b.title}"`);
  if (a.lang !== b.lang) out.push(`html lang: ${a.lang} / ${b.lang}`);
  if (a.focus !== b.focus) out.push(`focus: ${a.focus} / ${b.focus}`);
  if (Math.abs(a.scroll - b.scroll) > 1) out.push(`scroll position: ${a.scroll} / ${b.scroll}`);
  if (a.items.length !== b.items.length) out.push(`element count: ${a.items.length} / ${b.items.length}`);
  const n = Math.min(a.items.length, b.items.length);
  for (let i = 0; i < n; i++) {
    const x = a.items[i], y = b.items[i];
    const where = `${x.tag}${x.id ? '#' + x.id : ''}${x.cls ? '.' + x.cls.replace(/ /g, '.') : ''} [${i}]`;
    if (x.tag !== y.tag || x.id !== y.id || x.cls !== y.cls || x.depth !== y.depth) { out.push(`${where}: element differs (${y.tag}#${y.id}.${y.cls} depth ${y.depth})`); break; }
    if (x.text !== y.text) out.push(`${where}: text "${x.text}" / "${y.text}"`);
    const keys = new Set([...Object.keys(x.attrs), ...Object.keys(y.attrs)]);
    for (const k of keys) if (String(x.attrs[k]) !== String(y.attrs[k])) out.push(`${where}: ${k} "${x.attrs[k]}" / "${y.attrs[k]}"`);
    if (x.box.some((v, j) => Math.abs(v - y.box[j]) > 0.5)) out.push(`${where}: box ${x.box} / ${y.box}`);
    if (x.style !== y.style) out.push(`${where}: style ${x.style} / ${y.style}`);
  }
  return out;
}

if (!hasOriginals()) { console.log(`Not run: the hand-built page is not in ${config.originalDir}. Set GRDC_ORIGINAL_DIR to its folder.`); process.exit(3); }
const app = await startApp();
// The intended differences (src/seed/data/edits.json) are made on the hand-built side too, so everything else must match exactly.
const edits = applyEdits(readDesign());
if (edits.texts.length || edits.records.length) console.log(`Intended differences applied to the hand-built side: ${edits.texts.length} texts, ${edits.records.length} chronology entry.`);
// The corrections for phones and tablets are made there too (web/app/mobile.css; no rule in it reaches a desktop window).
const mobileCss = fs.readFileSync(path.join(config.root, 'web/app/mobile.css'), 'utf8');
const design = await serveFolder(app.cfg.originalDir, (name, text) => (name === 'style.css' ? `${text}\n${mobileCss}`
  // The opening picture's size hint for phones (web/app/util.js, HERO_SIZES), and the plain arrow:
  // without U+FE0E an iPhone draws it as a blue emoji.
  : name !== 'content.js' ? text.replaceAll('(max-width:760px) 100vw, 55vw', HERO_SIZES).replaceAll('↗', '↗\uFE0E')
  : edits.texts.reduce((s, [from, to]) => { if (!s.includes(from)) throw new Error('an edited text was not found in content.js'); return s.replaceAll(from, () => to); }, text)
    + edits.records.toReversed().map((i) => `\n;records.splice(${i}, 1);`).join('')));
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grdc-chrome-'));
// Chrome draws in software here: its GPU path scales photographs slightly differently from one
// load to the next, which shows up as stray pixel differences inside photos (measured: none in software).
const page = await launch({ profileDir, args: process.argv.includes('--gpu') ? [] : ['--disable-gpu'] });
// Every page load starts cold, so both pages choose among a photo's sizes from the same position.
await page.cmd('Network.setCacheDisabled', { cacheDisabled: true });
let failed = 0;
let checked = 0;
const worst = { pixels: 0, where: '' };

// A picture of the screen once it has stopped changing: Chrome draws photos in passes, so the
// screen is taken until two pictures in a row are the same.
const viewShot = async () => {
  let last = null;
  for (let i = 0; i < 12; i++) {
    const shot = Buffer.from((await page.cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64');
    if (last && shot.equals(last)) return shot;
    last = shot;
    await page.sleep(90);
  }
  return last;
};

// The pictures are of the screen, as a visitor sees it: where the state left the page, and for
// the whole-page states also every screenful from top to bottom.
async function capture(url, ready, state, shotFile) {
  await page.cmd('Network.clearBrowserCache');
  await page.goto('about:blank');
  await page.goto(url);
  await page.waitFor(ready, { label: `page ready at ${url}` });
  await page.eval(SETTLE);
  for (const step of state.steps) { await page.eval(step); await page.sleep(120); }
  // A text cursor blinks on its own clock, so a picture could catch it on one page and miss it on the other.
  await page.eval(`(document.querySelectorAll('input, textarea').forEach((el) => { el.style.caretColor = 'transparent'; }), true)`);
  const missing = await page.eval(SETTLE);
  await page.sleep(200);
  const snap = await page.eval(SNAPSHOT);
  const shots = [await viewShot()];
  if (state.wholePage) {
    const { height, view } = await page.eval(`({ height: document.documentElement.scrollHeight, view: innerHeight })`);
    for (let y = 0; y < height; y += view) {
      await page.eval(`window.scrollTo(0, ${y})`);
      await page.sleep(120);
      shots.push(await viewShot());
    }
  }
  if (shotFile) {
    fs.mkdirSync(path.dirname(shotFile), { recursive: true });
    shots.forEach((buf, i) => fs.writeFileSync(shotFile.replace('.png', `-${i}.png`), buf));
  }
  return { snap, shots, missing };
}

try {
  for (const [w, h] of SIZES) {
    await page.resize(w, h);
    for (const lang of LANGS) {
      for (const state of STATES) {
        if (state.compactOnly && w > 760) continue;
        const label = `${w}x${h} ${lang} · ${state.name}`;
        const slug = label.replace(/[^a-z0-9]+/gi, '-');
        const old = await capture(`${design.base}/index.html?lang=${lang}`, `document.querySelectorAll('#list article').length > 0`, state, shotDir && `${shotDir}/${slug}-static.png`);
        const neu = await capture(`${app.base}/${lang}`, `document.documentElement.dataset.ready === '1'`, state, shotDir && `${shotDir}/${slug}-react.png`);
        const hydration = await page.eval(`document.documentElement.dataset.hydration || ''`);
        const diffs = compare(old.snap, neu.snap);
        const px = { sameSize: old.shots.length === neu.shots.length, where: [], count: 0, total: 0, shots: old.shots.length, a: old.shots.length, b: neu.shots.length };
        for (let i = 0; px.sameSize && i < old.shots.length; i++) {
          const d = diffPixels(decodePng(old.shots[i]), decodePng(neu.shots[i]));
          if (!d.sameSize) { px.sameSize = false; px.a = d.a; px.b = d.b; break; }
          px.count += d.count; px.total += d.total;
          if (d.count) px.where.push(`screen ${i}: x ${d.box.left}..${d.box.right}, y ${d.box.top}..${d.box.bottom}`);
        }
        checked++;
        const pixelNote = px.sameSize ? `${px.shots} screen${px.shots > 1 ? 's' : ''}, ${px.count} of ${px.total} pixels differ` : `screenshots differ: ${px.a} / ${px.b}`;
        if (px.sameSize && px.count > worst.pixels) { worst.pixels = px.count; worst.where = label; }
        const bad = diffs.length || !px.sameSize || px.count > 0 || hydration || old.missing || neu.missing;
        if (bad) failed++;
        console.log(`${bad ? 'DIFF' : 'same'}  ${label}: ${neu.snap.items.length} elements, ${pixelNote}${hydration ? ', HYDRATION RECOVERED' : ''}${old.missing || neu.missing ? `, images not loaded ${old.missing}/${neu.missing}` : ''}`);
        for (const d of px.where) console.log(`        pixels differ in ${d}`);
        for (const d of diffs.slice(0, 12)) console.log(`        ${d}`);
        if (diffs.length > 12) console.log(`        … and ${diffs.length - 12} more`);
      }
    }
  }
  const problems = page.problems.filter((p) => !/favicon/.test(p));
  console.log(`\n${checked} comparisons, ${failed} with differences. Largest pixel difference: ${worst.pixels}${worst.where ? ` (${worst.where})` : ''}.`);
  if (problems.length) { console.log(`Browser console problems (${problems.length}):`); for (const p of [...new Set(problems)].slice(0, 20)) console.log(`  ${p}`); }
  process.exitCode = failed || problems.length ? 1 : 0;
} finally {
  await page.close();
  await design.stop();
  await app.stop();
  await new Promise((r) => setTimeout(r, 400));
  fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
