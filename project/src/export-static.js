// A static showcase copy of the public pages, for any plain file host.
//
//   node --disable-warning=ExperimentalWarning src/export-static.js
//
// Writes preview-static/ (replaced on every run): the two languages in both looks, with relative
// addresses, so it works at the root of a domain or in a subfolder. It is drawn by a throw-away copy
// of the application: in-memory database, starting content only, its own free port. The admin, the
// API and the database are not part of it. Search engines are told to stay out. Nothing is uploaded.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.js';
import { seed } from './seed/seed.js';
import { start } from './server/main.js';
import { esc, jsonForScript } from './server/site.js';

const OUT = path.join(config.root, 'preview-static');
const PAGES = [
  { dir: 'ka', from: '/ka?design=original' }, { dir: 'en', from: '/en?design=original' },
  { dir: 'premium/ka', from: '/ka?design=premium' }, { dir: 'premium/en', from: '/en?design=premium' },
];
const FORM_NOTE = {
  en: 'Showcase version: this form is switched off and sends nothing.',
  ka: 'საჩვენებელი ვერსია: ფორმა გამორთულია და წერილს არ აგზავნის.',
};
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'";

// Replace, and stop if the source no longer looks as expected.
function swap(text, from, to, times = 1) {
  const n = text.split(from).length - 1;
  if (n !== times) throw new Error(`export: expected ${times} of ${JSON.stringify(String(from).slice(0, 80))}, found ${n}`);
  return text.replaceAll(from, () => to);
}

// A JPEG without its Exif and XMP blocks (author, software, dates). The picture itself is untouched.
function plainJpeg(buf) {
  const out = [buf.subarray(0, 2)];
  let at = 2;
  while (buf[at] === 0xff && buf[at + 1] !== 0xda) {
    const end = at + 2 + buf.readUInt16BE(at + 2);
    if (buf[at + 1] !== 0xe1) out.push(buf.subarray(at, end));
    at = end;
  }
  return Buffer.concat([...out, buf.subarray(at)]);
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grdc-export-'));
const cfg = { ...config, host: '127.0.0.1', port: 0, dataDir, design: 'original', publicPreview: false, siteUrl: 'http://127.0.0.1' };
const running = await start(cfg, ':memory:', { prepare: (db) => seed(db, cfg, { log: () => {} }) });
try {
  const base = `http://127.0.0.1:${running.address.port}`;
  const get = async (url) => {
    const res = await fetch(base + url);
    if (!res.ok) throw new Error(`export: ${res.status} ${url}`);
    return Buffer.from(await res.arrayBuffer());
  };
  fs.rmSync(OUT, { recursive: true, force: true });
  const write = (rel, body) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
  const wanted = new Set(['/favicon.svg']);

  for (const page of PAGES) {
    const lang = page.dir.slice(-2);
    const up = '../'.repeat(page.dir.split('/').length);
    let html = (await get(page.from)).toString('utf8');

    const found = /<script type="application\/json" id="grdc-data">([\s\S]*?)<\/script>/.exec(html);
    const data = JSON.parse(found[1]);
    const instructions = data.t[lang]['form.instructions'];
    data.paths = { ka: '../ka/', en: '../en/' };
    for (const l of data.locales) { data.head[l].canonical = null; data.t[l]['form.instructions'] = FORM_NOTE[l]; }
    html = swap(html, found[0], '@@DATA@@');

    // The letter form is off: the same markup the changed Contact.js below draws.
    html = swap(html, esc(instructions), esc(FORM_NOTE[lang]));
    html = swap(html, '<button class="action" type="submit">', '<button class="action" type="submit" disabled="">');
    for (const [tag, id] of [['input', 'sender'], ['input', 'reply'], ['textarea', 'message']]) html = swap(html, `<${tag} id="${id}"`, `<${tag} disabled="" id="${id}"`);

    // Tags that need the address of the real site.
    html = html.replace(/^<link rel="(?:canonical|alternate)"[^\n]*\n/gm, '').replace(/^<meta property="og:(?:url|image[^"]*)"[^\n]*\n/gm, '')
      .replace(/^<script type="application\/ld\+json">[^\n]*\n/gm, '');
    html = html.replace(/<meta name="robots"[^>]*>/, '<meta name="robots" content="noindex, nofollow, noarchive">');
    html = swap(html, '<meta charset="utf-8">', `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">`);

    html = html.replace('@@DATA@@', () => `<script type="application/json" id="grdc-data">${jsonForScript(data)}</script>`);
    for (const m of html.matchAll(/\/(?:static|app|vendor)\/[A-Za-z0-9_./-]+/g)) wanted.add(m[0]);
    html = html.replace(/(["\s,])\/(static|app|vendor)\//g, `$1${up}$2/`).replaceAll('"/favicon.svg"', `"${up}favicon.svg"`);
    write(`${page.dir}/index.html`, html);
  }

  for (const url of wanted) {
    let body = await get(url);
    if (url.endsWith('.js')) {
      let js = body.toString('utf8');
      if (url === '/app/Contact.js') {
        js = swap(js, "id: name, ref: refs[name], required: true,", "disabled: true, id: name, ref: refs[name], required: true,");
        js = swap(js, "{ className: 'action', type: 'submit' }", "{ className: 'action', type: 'submit', disabled: true }");
      }
      if (url.startsWith('/app/')) js = js.replace(/(['"])\/app\//g, '$1./').replace(/(['"])\/vendor\//g, '$1../vendor/');
      body = js;
    }
    if (url.endsWith('.jpg')) body = plainJpeg(body);
    if (url === '/app/app.css') body = `${body}\n/* Showcase copy: the letter form is off. */\n#letter :disabled{opacity:.45;cursor:not-allowed}\n#letter .action:disabled:hover{background:var(--paper)}\n@media(max-width:960px){#letter .action:disabled{opacity:1;background:transparent;color:#c8cfc9;border:1px solid #84928c}#letter .action:disabled svg{color:inherit}}\n`;
    write(url.slice(1), body);
  }
  write('.nojekyll', '');
  write('robots.txt', 'User-agent: *\nDisallow: /\n');
  write('index.html', '<!doctype html>\n<html lang="ka"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex, nofollow, noarchive"><meta http-equiv="refresh" content="0; url=ka/"><title>GRDC</title></head>\n<body><p><a href="ka/">ქართული</a> | <a href="en/">English</a></p></body></html>\n');
  console.log(`Wrote ${path.relative(config.root, OUT)}/`);
} finally {
  await running.stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
}
