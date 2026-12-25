// The public page in a real browser (needs Chrome): that the React components take over the page
// the server sent, and that everything a visitor can do works with mouse, keyboard and a phone.
//
//   node --disable-warning=ExperimentalWarning test/ui/site-ui.mjs [--shots <dir>] [--only <prefix>]
//
// It starts its own throw-away copy of the application (database in memory, starting content).
// The look itself is compared with the hand-built page by parity.mjs; this script checks behaviour.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './cdp.mjs';
import { startApp, client, PASSWORD } from '../helpers.mjs';

const arg = (name, fallback = null) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const shots = arg('shots', path.join(os.tmpdir(), 'grdc-site-shots'));
const only = arg('only');

const app = await startApp({ users: [{ email: 'owner@grdc.test', role: 'owner' }] });
const BASE = app.base;
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grdc-chrome-'));
const page = await launch({ profileDir, args: ['--disable-gpu'] });
await page.cmd('Network.setCacheDisabled', { cacheDisabled: true });
// Collected in every page from its first moment: movement of content while loading, and anything the
// content security policy had to stop.
await page.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.__shift = { total: 0, list: [] };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__shift.total += e.value; window.__shift.list.push({ value: e.value, at: Math.round(e.startTime), nodes: e.sources.map((s) => s.node ? (s.node.id ? '#' + s.node.id : s.node.nodeName) : '?') }); } }).observe({ type: 'layout-shift', buffered: true });
  window.__csp = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
` });
const requests = [];
page.on((method, params) => { if (method === 'Network.requestWillBeSent') requests.push({ url: params.request.url, method: params.request.method }); });

const results = [];
let n = 0;
async function step(name, fn) {
  if (only && !name.startsWith(only)) return;
  const before = page.problems.length;
  try {
    await fn();
    const fresh = page.problems.slice(before);
    results.push({ name, ok: !fresh.length });
    console.log(`${fresh.length ? 'WARN' : 'ok  '} ${name}${fresh.length ? `  [browser: ${fresh.join(' | ')}]` : ''}`);
  } catch (err) {
    const fresh = page.problems.slice(before);
    results.push({ name, ok: false });
    console.log(`FAIL ${name}: ${err.message}${fresh.length ? `  [browser: ${fresh.join(' | ')}]` : ''}`);
    try { await page.shot(path.join(shots, `fail-${String(++n).padStart(2, '0')}.png`)); } catch { /* no picture */ }
  }
}
const assert = (cond, message) => { if (!cond) throw new Error(message); };
const same = (a, b, what) => assert(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const js = (expression) => page.eval(expression);
const ready = () => page.waitFor(`document.documentElement.dataset.ready === '1'`, { label: 'the components to take over' });
const open = async (url) => { await page.goto('about:blank'); await page.goto(BASE + url); await ready(); };
const press = async (key, code, { shift = false } = {}) => {
  const base = { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 };
  await page.cmd('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
  if (key === 'Enter') await page.cmd('Input.dispatchKeyEvent', { type: 'char', ...base, text: '\r' });
  await page.cmd('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await page.sleep(80);
};
const tab = (opts) => press('Tab', 9, opts);
// A click with the mouse where the element is now, without moving the page first.
const mouse = async (selector) => {
  const at = await js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await page.cmd('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 });
  await page.sleep(120);
};
const focused = () => js(`(() => { const e = document.activeElement; return e ? (e.id ? '#' + e.id : e.className ? e.tagName.toLowerCase() + '.' + String(e.className).split(' ')[0] : e.tagName.toLowerCase()) : ''; })()`);
const overflow = () => js(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);
const visible = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; })()`);
const allImagesLoaded = async () => {
  // Walk down the page so that the pictures waiting below the screen are asked for, then wait for them.
  await js(`(async () => { const h = document.documentElement.scrollHeight; for (let y = 0; y <= h; y += Math.round(innerHeight * 0.7)) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } scrollTo(0, 0); return true; })()`);
  await page.waitFor(`[...document.images].every((i) => i.complete && i.naturalWidth > 0)`, { timeout: 30000, label: 'every picture to load' });
};
// The parts of the page that matter, written the same way whether the server or the browser made them.
const NORMAL = `(root) => { const out = []; const walk = (el) => { for (const node of el.childNodes) { if (node.nodeType === 3) { const t = node.nodeValue.replace(/\\s+/g, ' '); if (t.trim()) out.push('"' + t + '"'); } else if (node.nodeType === 1) { const attrs = [...node.attributes].filter((a) => a.name !== 'style').map((a) => a.name + '=' + a.value).sort(); if (node.style && node.style.cssText) attrs.push('style=' + node.style.cssText); out.push('<' + node.tagName.toLowerCase() + ' ' + attrs.join(' ') + '>'); walk(node); out.push('</>'); } } }; walk(root); return out; }`;

try {
  await step('P1 the page the server sent is taken over as it is: no rebuild, no errors', async () => {
    await open('/en');
    same(await js(`document.documentElement.dataset.hydration || ''`), '', 'the browser had to rebuild the page');
    same(await js(`[document.documentElement.lang, document.querySelectorAll('h1').length, document.querySelectorAll('main').length, document.querySelectorAll('#list article').length, location.pathname]`), ['en', 1, 1, 5, '/en'], 'the page');
    assert((await js(`document.title`)).length > 10, 'no title');
    // What the browser shows is what the server sent, element for element.
    const diff = await js(`(async () => { const norm = ${NORMAL}; const sent = new DOMParser().parseFromString(await (await fetch(location.href)).text(), 'text/html'); const a = norm(sent.getElementById('root')); const b = norm(document.getElementById('root')); for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return 'item ' + i + ': sent ' + a[i] + ' / shown ' + b[i]; return a.length > 300 ? '' : 'only ' + a.length + ' items'; })()`);
    same(diff, '', 'sent and shown differ');
    await page.shot(path.join(shots, 'p1-en.png'));
  });

  await step('P2 nothing moves while the page loads on a slow connection (measured by the browser)', async () => {
    for (const [w, h, url] of [[1440, 900, '/en'], [390, 844, '/ka']]) {
      await page.resize(w, h);
      await page.cmd('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200 * 1024, uploadThroughput: 80 * 1024 });
      await open(url);
      await allImagesLoaded();
      await page.sleep(500);
      const shift = await js(`window.__shift`);
      await page.cmd('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      console.log(`       ${w}px ${url}: layout shift ${shift.total.toFixed(4)}${shift.list.length ? ' ' + JSON.stringify(shift.list.slice(0, 4)) : ''}`);
      assert(shift.total < 0.01, `content moved while loading at ${w}px: ${shift.total.toFixed(4)} ${JSON.stringify(shift.list.slice(0, 4))}`);
    }
    await page.resize(1440, 900);
  });

  await step('P3 every request goes to this site; the content security policy stops nothing', async () => {
    requests.length = 0;
    await open('/en');
    await allImagesLoaded();
    const elsewhere = requests.filter((r) => !r.url.startsWith(BASE) && !r.url.startsWith('about:') && !r.url.startsWith('data:'));
    same(elsewhere, [], 'requests to other addresses');
    same(requests.filter((r) => r.method !== 'GET'), [], 'requests that send something');
    same(await js(`window.__csp`), [], 'stopped by the content security policy');
    const kinds = requests.map((r) => new URL(r.url).pathname.split('/')[1]).filter((v, i, a) => a.indexOf(v) === i).sort();
    console.log(`       ${requests.length} requests: /${kinds.join(', /')}`);
  });

  await step('P4 language switch: no reload, address, title and description follow, the page equals what the server sends for that language', async () => {
    await open('/en');
    await js(`(window.__same = 1, document.querySelector('#company').scrollIntoView(), true)`);
    await page.sleep(150);
    const top = (sel) => js(`Math.round(document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().top)`);
    const before = await top('#company');
    await mouse('.languages button[lang=ka]');
    await page.waitFor(`document.documentElement.lang === 'ka'`);
    same(await js(`[window.__same, location.pathname, [...document.querySelectorAll('.languages button')].map((b) => b.getAttribute('aria-pressed'))]`), [1, '/ka', ['false', 'true']], 'after switching');
    assert(/[ა-ჰ]/.test(await js(`document.querySelector('h1').innerText`)), 'the heading is not Georgian');
    // The texts differ in length between the languages; the section being read stays where it was.
    assert(Math.abs((await top('#company')) - before) <= 1, `the visitor lost their place: the section moved from ${before} to ${await top('#company')}`);
    const head = `({ title: d.title, description: d.querySelector('meta[name=description]').content, canonical: d.querySelector('link[rel=canonical]').href, ogTitle: d.querySelector('meta[property="og:title"]').content, ogUrl: d.querySelector('meta[property="og:url"]').content, ogLocale: d.querySelector('meta[property="og:locale"]').content, lang: d.documentElement.lang })`;
    const cmp = await js(`(async () => { const norm = ${NORMAL}; const sent = new DOMParser().parseFromString(await (await fetch('/ka')).text(), 'text/html'); const pick = (d) => ${head}; const a = norm(sent.getElementById('root')); const b = norm(document.getElementById('root')); let diff = ''; for (let i = 0; i < Math.max(a.length, b.length) && !diff; i++) if (a[i] !== b[i]) diff = 'item ' + i + ': sent ' + a[i] + ' / shown ' + b[i]; return { diff, sent: pick(sent), shown: pick(document) }; })()`);
    same(cmp.diff, '', 'the switched page and the page sent for /ka differ');
    same(cmp.shown, cmp.sent, 'head after switching');
    await js(`(document.querySelectorAll('#list article')[2].scrollIntoView(), true)`);
    await page.sleep(150);
    const third = await top('#list article:nth-child(3)');
    await mouse('.languages button[lang=en]');
    await page.waitFor(`document.documentElement.lang === 'en'`);
    same(await js(`[window.__same, location.pathname]`), [1, '/en'], 'back to English');
    assert(Math.abs((await top('#list article:nth-child(3)')) - third) <= 1, `the visitor lost their place in the project list: from ${third} to ${await top('#list article:nth-child(3)')}`);
    // The switch also works from the keyboard.
    await js(`(document.querySelector('.languages button[lang=ka]').focus(), true)`);
    await press('Enter', 13);
    await page.waitFor(`document.documentElement.lang === 'ka'`);
    same(await focused(), 'button', 'focus stays on the language button');
  });

  await step('P5 opening gallery: next, previous, around the end, announced to screen readers', async () => {
    await open('/en');
    const state = () => js(`({ number: document.querySelector('#number').innerText.trim().replace(/\\s+/g, ' '), name: document.querySelector('#featured').innerText, src: document.querySelector('#pictures img').getAttribute('src'), alt: document.querySelector('#pictures img').alt })`);
    const first = await state();
    const total = Number(/\/ (\d+)/.exec(first.number)[1]);
    assert(total >= 2 && first.number.startsWith('01 / '), `gallery counter: ${first.number}`);
    const seen = [first];
    for (let i = 1; i < total; i++) {
      await page.click('.gallery .controls button:last-child');
      const s = await state();
      assert(s.number.startsWith(`${String(i + 1).padStart(2, '0')} / `) && s.src !== seen[i - 1].src && s.name !== seen[i - 1].name && s.alt, `slide ${i + 1}: ${JSON.stringify(s)}`);
      seen.push(s);
    }
    await page.click('.gallery .controls button:last-child');
    same(await state(), first, 'after the last slide');
    await page.click('.gallery .controls button:first-child');
    same(await state(), seen[total - 1], 'before the first slide');
    same(await js(`[document.querySelector('.caption [aria-live]').getAttribute('aria-live'), [...document.querySelectorAll('.gallery .controls button')].every((b) => b.getAttribute('aria-label'))]`), ['polite', true], 'gallery labels');
    await page.waitFor(`document.querySelector('#pictures img').complete && document.querySelector('#pictures img').naturalWidth > 0`, { label: 'the slide picture' });
  });

  await step('P6 project view: opens as a dialog, keeps the keyboard inside, arrows and thumbnails, next project, Escape returns to the button', async () => {
    await open('/en');
    const names = await js(`[...document.querySelectorAll('#list article h3')].map((e) => e.innerText)`);
    await js(`(() => { const b = document.querySelectorAll('#list article button.action')[1]; b.scrollIntoView({ block: 'center' }); b.focus(); return true; })()`);
    await press('Enter', 13);
    await page.waitFor(`document.querySelector('dialog#project').open`, { label: 'the project view' });
    same(await js(`[document.querySelector('#projectTitle').innerText, document.querySelector('dialog#project').matches(':modal'), document.querySelector('dialog#project').getAttribute('aria-labelledby')]`), [names[1], true, 'projectTitle'], 'the project view');
    same(await focused(), '#dismiss', 'focus on opening');
    const thumbs = await js(`document.querySelectorAll('#thumbs button').length`);
    assert(thumbs >= 2, `the second project has ${thumbs} pictures in its view`);
    const legend = () => js(`document.querySelector('#legend').innerText.trim().replace(/\\s+/g, ' ')`);
    assert((await legend()).startsWith(`1 / ${thumbs}`), `legend: ${await legend()}`);
    await press('ArrowRight', 39);
    assert((await legend()).startsWith(`2 / ${thumbs}`), `after the right arrow: ${await legend()}`);
    same(await js(`[...document.querySelectorAll('#thumbs button')].map((b) => b.getAttribute('aria-pressed')).indexOf('true')`), 1, 'the pressed thumbnail');
    await press('ArrowLeft', 37); await press('ArrowLeft', 37);
    assert((await legend()).startsWith(`${thumbs} / ${thumbs}`), `around the start: ${await legend()}`);
    await page.click('#thumbs button');
    assert((await legend()).startsWith(`1 / ${thumbs}`), `after choosing the first thumbnail: ${await legend()}`);
    await page.waitFor(`document.querySelector('#frame img').complete && document.querySelector('#frame img').naturalWidth > 0`, { label: 'the large picture' });
    // The keyboard does not reach the page behind the dialog: Tab goes round the dialog (and the browser's own bar).
    const stops = [];
    for (let i = 0; i < 16; i++) { await tab(); stops.push(await js(`(() => { const e = document.activeElement; return e === document.body || e === document.documentElement ? 'browser' : e.closest('dialog#project') ? 'dialog' : 'page: ' + e.outerHTML.slice(0, 60); })()`)); }
    assert(stops.every((v) => v === 'dialog' || v === 'browser') && stops.filter((v) => v === 'dialog').length >= 8, `Tab reached the page behind the project view: ${stops.join(', ')}`);
    same(await js(`(() => { const inside = document.activeElement; const out = []; for (const sel of ['a.logo', '#nav a', '.languages button', '.cta', '#list button.action', '#sender']) { document.querySelector(sel).focus(); out.push(document.activeElement.matches(sel)); } inside.focus && inside.focus(); return out; })()`), [false, false, false, false, false, false], 'the page behind the dialog takes focus');
    await page.shot(path.join(shots, 'p6-project.png'));
    await page.click('#advance');
    await page.waitFor(`document.querySelector('#projectTitle').innerText === ${JSON.stringify(names[2])}`, { label: 'the next project' });
    assert((await legend()).startsWith('1 / ') || !/\//.test(await legend()), `the next project does not start at its first picture: ${await legend()}`);
    await press('Escape', 27);
    await page.waitFor(`!document.querySelector('dialog#project').open`, { label: 'the project view to close' });
    same(await js(`document.activeElement === document.querySelectorAll('#list article button.action')[1]`), true, 'focus after closing');
    // Outside links of a project open as ordinary links with a visible name.
    await page.click('#list article button.action');
    await page.waitFor(`document.querySelector('dialog#project').open`);
    const links = await js(`[...document.querySelectorAll('#references a')].map((a) => [a.protocol, a.innerText.trim().length > 2])`);
    assert(links.every(([proto, named]) => proto === 'https:' && named), `source links: ${JSON.stringify(links)}`);
    await page.click('#dismiss');
    await page.waitFor(`!document.querySelector('dialog#project').open`);
  });

  await step('P7 keyboard from the top: skip link first, then the header in reading order', async () => {
    await open('/en');
    await tab();
    same(await focused(), 'a.skip', 'first stop');
    assert((await js(`document.querySelector('a.skip').getBoundingClientRect().top`)) >= 0, 'the skip link stays off screen when focused');
    const order = [];
    for (let i = 0; i < 8; i++) { await tab(); order.push(await js(`(() => { const e = document.activeElement; return e.closest('nav') ? 'nav' : e.closest('.languages') ? 'language' : e.className || e.id || e.tagName; })()`)); }
    same(order, ['logo', 'nav', 'nav', 'nav', 'nav', 'language', 'language', 'cta'], 'tab order');
    await js(`(document.querySelector('a.skip').focus(), true)`);
    await press('Enter', 13);
    same(await js(`location.hash`), '#main', 'the skip link');
  });

  await step('P8 phone: menu opens and closes (button, Escape, choosing a link), language switch reachable, no sideways scroll', async () => {
    await page.resize(390, 844);
    await open('/en');
    same([await visible('#menu'), await visible('#nav'), await js(`document.querySelector('#menu').getAttribute('aria-expanded')`)], [true, false, 'false'], 'closed menu');
    same(await js(`[...document.querySelector('header').children].map((e) => e.id || e.className)`), ['logo', 'languages', 'menu', 'nav'], 'header order on a phone');
    await page.click('#menu');
    same([await visible('#nav'), await js(`document.querySelector('#menu').getAttribute('aria-expanded')`), await js(`document.querySelectorAll('#nav a').length`)], [true, 'true', 4], 'open menu');
    await page.shot(path.join(shots, 'p8-menu.png'));
    await press('Escape', 27);
    same([await visible('#nav'), await focused()], [false, '#menu'], 'after Escape');
    await page.click('#menu');
    await page.click('#nav a[href="#team"]');
    await page.sleep(200);
    same([await visible('#nav'), await js(`location.hash`)], [false, '#team'], 'after choosing a section');
    const sizes = await js(`[...document.querySelectorAll('header a.logo, #menu, .languages button')].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return [e.id || e.lang || 'logo', Math.round(r.width), Math.round(r.height)]; })`);
    console.log(`       touch targets in the header: ${sizes.map((s) => `${s[0]} ${s[1]}x${s[2]}`).join(', ')}`);
    for (const [w, h] of [[390, 844], [360, 740]]) {
      for (const lang of ['en', 'ka']) {
        await page.resize(w, h);
        await open(`/${lang}`);
        same(await overflow(), 0, `sideways overflow at ${w}px, ${lang}`);
        await page.click('#list article button.action');
        await page.waitFor(`document.querySelector('dialog#project').open`);
        same([await overflow(), await js(`(() => { const d = document.querySelector('dialog#project'); return d.scrollWidth - d.clientWidth; })()`)], [0, 0], `sideways overflow with a project open at ${w}px, ${lang}`);
        if (w === 390 && lang === 'ka') await page.shot(path.join(shots, 'p8-project-ka.png'));
      }
    }
    await page.resize(1440, 900);
  });

  await step('P9 letter form: errors are named and focused, a correct letter becomes a draft for the visitor\'s own mail program, nothing is sent', async () => {
    await open('/en');
    requests.length = 0;
    const state = () => js(`({ invalid: ['sender', 'reply', 'message'].map((id) => document.getElementById(id).getAttribute('aria-invalid')), errors: ['sender', 'reply', 'message'].map((id) => document.getElementById(id + 'Error').innerText.trim().length > 3), output: !document.getElementById('output').hidden })`);
    same(await state(), { invalid: [null, null, null], errors: [false, false, false], output: false }, 'untouched form');
    await page.click('#letter button[type=submit]');
    same(await state(), { invalid: ['true', 'true', 'true'], errors: [true, true, true], output: false }, 'empty form');
    same(await focused(), '#sender', 'focus after an empty submit');
    same(await js(`['sender', 'reply', 'message'].map((id) => document.getElementById(id).getAttribute('aria-describedby') === id + 'Error' && !!document.querySelector('label[for=' + id + ']'))`), [true, true, true], 'labels and error links');
    await page.fill('#sender', 'Test Visitor');
    await page.fill('#reply', 'not-an-address');
    await page.fill('#message', 'First line & second <b>line</b>\n100% "quoted"');
    await page.click('#letter button[type=submit]');
    same(await state(), { invalid: ['false', 'true', 'false'], errors: [false, true, false], output: false }, 'wrong address');
    same(await focused(), '#reply', 'focus on the wrong field');
    await page.fill('#reply', 'visitor@example.test');
    await page.click('#letter button[type=submit]');
    same(await state(), { invalid: ['false', 'false', 'false'], errors: [false, false, false], output: true }, 'correct letter');
    same(await focused(), '#ready', 'focus on the prepared draft');
    const out = await js(`({ draft: document.getElementById('draft').value, href: document.getElementById('handoff').getAttribute('href'), email: document.getElementById('email').innerText.trim(), readOnly: document.getElementById('draft').readOnly })`);
    same(out.draft, 'First line & second <b>line</b>\n100% "quoted"\n\nTest Visitor\nvisitor@example.test', 'the draft');
    const link = new URL(out.href);
    same([link.protocol, link.pathname, link.searchParams.get('body'), link.searchParams.get('subject').length > 3, out.readOnly], ['mailto:', out.email, out.draft.replaceAll('\n', '\r\n'), true, true], 'the mail link');
    assert(!(await js(`document.querySelector('#letter').innerHTML`)).includes('<b>line</b>'), 'typed markup became part of the page');
    // Changing the letter withdraws the prepared draft.
    await page.fill('#message', 'Changed');
    same((await state()).output, false, 'the old draft stays after the letter changed');
    same(requests.filter((r) => r.method !== 'GET' || /visitor|Visitor/.test(r.url)), [], 'the form sent something');
    await page.shot(path.join(shots, 'p9-form.png'));
  });

  await step('P10 structure for assistive technology: names, labels, headings, landmarks, languages', async () => {
    for (const lang of ['en', 'ka']) {
      await open(`/${lang}`);
      const report = await js(`(() => {
        const name = (e) => (e.getAttribute('aria-label') || e.innerText || e.getAttribute('title') || '').trim();
        const bad = [];
        const live = (e) => !e.closest('dialog:not([open])');
        for (const e of document.querySelectorAll('img')) if (!e.hasAttribute('alt')) bad.push('img without alt: ' + e.src);
        // A portrait says nothing its caption does not: its description is empty on purpose and the name follows as text.
        for (const e of document.querySelectorAll('main img')) if (live(e) && !e.closest('#thumbs, #people') && !e.alt.trim()) bad.push('content picture with an empty description: ' + e.getAttribute('src'));
        for (const li of document.querySelectorAll('#people li')) if (li.querySelector('img') && !(li.querySelector('span').innerText.trim().length > 3 && li.querySelector('small').innerText.trim().length > 3)) bad.push('a portrait without the name beside it');
        for (const e of document.querySelectorAll('#thumbs button')) if (!/^[0-9]+[.] [^ ]/.test(e.getAttribute('aria-label') || '')) bad.push('thumbnail without a description: ' + e.getAttribute('aria-label'));
        for (const e of document.querySelectorAll('button, a[href]')) if (live(e) && !name(e)) bad.push('no name: ' + e.outerHTML.slice(0, 90));
        for (const e of document.querySelectorAll('input, textarea, select')) if (!e.getAttribute('aria-label') && !(e.id && document.querySelector('label[for="' + e.id + '"]'))) bad.push('no label: ' + e.id);
        const levels = [...document.querySelectorAll('main h1, main h2, main h3, main h4, footer h2, footer h3')].map((h) => Number(h.tagName[1]));
        levels.forEach((l, i) => { if (i && l - levels[i - 1] > 1) bad.push('heading level jumps from ' + levels[i - 1] + ' to ' + l); });
        const ids = [...document.querySelectorAll('[id]')].map((e) => e.id); const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
        if (twice.length) bad.push('ids used twice: ' + twice.join(', '));
        for (const e of document.querySelectorAll('[aria-labelledby], [aria-describedby], [aria-controls]')) for (const a of ['aria-labelledby', 'aria-describedby', 'aria-controls']) if (e.getAttribute(a) && !document.getElementById(e.getAttribute(a))) bad.push(a + ' points to nothing: ' + e.getAttribute(a));
        for (const e of document.querySelectorAll('a[target=_blank]')) if (!/noopener/.test(e.rel)) bad.push('new-window link without noopener: ' + e.href);
        return { bad, h1: document.querySelectorAll('h1').length, landmarks: ['header', 'nav[aria-label]', 'main', 'footer'].map((s) => document.querySelectorAll(s).length), lang: document.documentElement.lang, buttons: [...document.querySelectorAll('.languages button')].map((b) => b.lang), viewport: document.querySelector('meta[name=viewport]').content };
      })()`);
      same(report.bad, [], `problems on /${lang}`);
      same([report.h1, report.landmarks, report.lang, report.buttons], [1, [1, 1, 1, 1], lang, ['en', 'ka']], `structure of /${lang}`);
      // The same inside every project view.
      const count = await js(`document.querySelectorAll('#list article button.action').length`);
      for (let i = 0; i < count; i++) {
        await js(`(document.querySelectorAll('#list article button.action')[${i}].click(), true)`);
        await page.waitFor(`document.querySelector('dialog#project').open`);
        const inside = await js(`(() => { const d = document.querySelector('dialog#project'); const name = (e) => (e.getAttribute('aria-label') || e.innerText || '').trim(); const bad = []; for (const e of d.querySelectorAll('button, a[href]')) if (e.getClientRects().length && !name(e)) bad.push('no name: ' + e.outerHTML.slice(0, 90)); const big = d.querySelector('#frame img'); if (big && !big.alt.trim()) bad.push('the large picture has no description: ' + big.getAttribute('src')); for (const e of d.querySelectorAll('#thumbs button')) if (!/^[0-9]+[.] [^ ]/.test(e.getAttribute('aria-label') || '')) bad.push('thumbnail without a description'); if (!d.querySelector('#projectTitle').innerText.trim()) bad.push('no title'); return bad; })()`);
        same(inside, [], `project view ${i + 1} on /${lang}`);
        await js(`(document.querySelector('dialog#project').close(), true)`);
      }
      assert(!/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\D|$)/.test(report.viewport), `zooming is blocked: ${report.viewport}`);
    }
  });

  await step('P11 with JavaScript off the page still shows everything and its links work', async () => {
    await page.cmd('Emulation.setScriptExecutionDisabled', { value: true });
    try {
      await page.goto('about:blank');
      await page.goto(`${BASE}/ka`);
      await page.sleep(600);
      const seen = await page.cmd('Runtime.evaluate', { returnByValue: true, expression: `({ ready: document.documentElement.dataset.ready || '', h1: document.querySelector('h1').innerText.length > 5, projects: document.querySelectorAll('#list article h3').length, people: document.querySelectorAll('#people li').length, hero: document.querySelector('#pictures img').complete && document.querySelector('#pictures img').naturalWidth > 0, links: [...document.querySelectorAll('#nav a')].map((a) => a.getAttribute('href')), mail: document.querySelector('#email').protocol })` });
      same(seen.result.value, { ready: '', h1: true, projects: 5, people: 3, hero: true, links: ['#company', '#projects', '#team', '#contact'], mail: 'mailto:' }, 'the page without JavaScript');
      await page.shot(path.join(shots, 'p11-no-js.png'));
    } finally {
      await page.cmd('Emulation.setScriptExecutionDisabled', { value: false });
    }
  });

  await step('P12 text typed by staff is shown as text: markup in a name or a description does not run', async () => {
    const owner = client(BASE);
    same((await owner.login('owner@grdc.test', PASSWORD)).status, 200, 'test sign-in');
    const p = (await owner.get('/api/admin/c/projects?q=Airport')).data.items[0];
    const doc = (await owner.get(`/api/admin/c/projects/${p.id}`)).data;
    const evil = { name: '<img src=x onerror="window.__ran=1">Airport', text: '</script><script>window.__ran=2</script><svg onload="window.__ran=3"> {{7*7}} &lt;b&gt;' };
    same((await owner.put(`/api/admin/c/projects/${p.id}`, { data: { ...doc.data, name: { ...doc.data.name, en: evil.name }, text: { ...doc.data.text, en: evil.text } }, baseUpdatedAt: doc.updatedAt })).status, 200, 'saving');
    same((await owner.post(`/api/admin/c/projects/${p.id}/publish`)).status, 200, 'publishing');
    await open('/en');
    const shownAs = await js(`(() => { const a = [...document.querySelectorAll('#list article')].find((e) => e.innerText.includes('Airport')); return { name: a.querySelector('h3').textContent, text: a.querySelector('p').textContent, extra: a.querySelectorAll('h3 img, p script, p svg').length, ran: window.__ran ?? null, hydration: document.documentElement.dataset.hydration || '' }; })()`);
    same(shownAs, { name: evil.name, text: evil.text, extra: 0, ran: null, hydration: '' }, 'on the page');
    await js(`(() => { const all = [...document.querySelectorAll('#list article')]; all.find((e) => e.innerText.includes('Airport')).querySelector('button.action').click(); return true; })()`);
    await page.waitFor(`document.querySelector('dialog#project').open`);
    same(await js(`[document.querySelector('#projectTitle').textContent, document.querySelector('#description').textContent, window.__ran ?? null, document.querySelectorAll('dialog#project script, dialog#project svg[onload], #projectTitle img').length]`), [evil.name, evil.text, null, 0], 'in the project view');
    await page.click('.languages button[lang=ka]');
    await page.waitFor(`document.documentElement.lang === 'ka'`);
    await page.click('.languages button[lang=en]');
    await page.waitFor(`document.documentElement.lang === 'en'`);
    same([await js(`window.__ran ?? null`), await js(`window.__csp`)], [null, []], 'after switching languages');
  });
} finally {
  await page.close();
  await app.stop();
  await new Promise((r) => setTimeout(r, 400));
  fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} steps passed.${failed.length ? ` Not passed: ${failed.map((f) => f.name.split(' ')[0]).join(', ')}` : ''}`);
console.log(`Screenshots: ${shots}`);
process.exitCode = failed.length ? 1 : 0;
