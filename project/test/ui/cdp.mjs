// Drives a real Chrome through its debugging protocol, with nothing installed:
// Node's built-in WebSocket and child_process only. Used by the scripts in this folder.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean);

export async function launch({ profileDir, width = 1440, height = 900, args = [] }) {
  const bin = CHROME_PATHS.find((p) => fs.existsSync(p));
  if (!bin) throw new Error('No Chrome found. Set CHROME_PATH.');
  fs.mkdirSync(profileDir, { recursive: true });
  const proc = spawn(bin, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check',
    '--enable-unsafe-swiftshader', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--disable-component-update', '--hide-scrollbars',
    `--window-size=${width},${height}`, ...args, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chrome did not start in time')), 20000);
    proc.stderr.on('data', (d) => {
      buf += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Chrome exited (${code})`)); });
  });

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('cannot connect to Chrome')); });
  let nextId = 1;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message} ${msg.error.data || ''}`)); else resolve(msg.result);
    } else if (msg.method) {
      for (const fn of listeners) fn(msg);
    }
  };
  const send = (method, params = {}, sessionId = undefined) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const cmd = (method, params) => send(method, params, sessionId);
  await cmd('Page.enable');
  await cmd('Runtime.enable');
  await cmd('Log.enable');
  await cmd('Network.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

  const problems = [];
  listeners.push((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      problems.push(`exception: ${d.exception?.description || d.text}`);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      problems.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 400)}`);
    } else if (msg.method === 'Log.entryAdded' && ['error', 'warning'].includes(msg.params.entry.level)) {
      problems.push(`log ${msg.params.entry.level}: ${msg.params.entry.text.slice(0, 300)} ${msg.params.entry.url || ''}`);
    }
  });

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const page = {
    problems,
    cmd,
    sleep,
    // Hear what the browser reports about this tab (network requests, for example).
    on(fn) { listeners.push((msg) => { if (msg.sessionId === sessionId && msg.method) fn(msg.method, msg.params); }); },
    async goto(url) {
      await cmd('Page.navigate', { url });
      await sleep(250);
    },
    // Run an expression in the page and return its value. Promises are awaited.
    async eval(expression) {
      const res = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (res.exceptionDetails) throw new Error(`page error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
      return res.result.value;
    },
    async waitFor(expression, { timeout = 8000, label = expression } = {}) {
      const start = Date.now();
      for (;;) {
        let value;
        try { value = await page.eval(expression); } catch { value = false; }
        if (value) return value;
        if (Date.now() - start > timeout) throw new Error(`timed out waiting for: ${label}`);
        await sleep(80);
      }
    },
    async click(selector, { text = null } = {}) {
      const ok = await page.eval(`(() => {
        const all = [...document.querySelectorAll(${JSON.stringify(selector)})];
        const el = ${text == null ? 'all[0]' : `all.find((e) => e.textContent.trim().includes(${JSON.stringify(text)}))`};
        if (!el) return false;
        el.scrollIntoView({ block: 'center' });
        el.click();
        return true;
      })()`);
      if (!ok) throw new Error(`nothing to click: ${selector}${text ? ` "${text}"` : ''}`);
      await sleep(60);
    },
    // Put text into a field the way typing does: the value changes and the page hears "input".
    async fill(selector, value, { index = 0 } = {}) {
      const ok = await page.eval(`(() => {
        const el = document.querySelectorAll(${JSON.stringify(selector)})[${index}];
        if (!el) return false;
        el.focus();
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      if (!ok) throw new Error(`nothing to fill: ${selector}[${index}]`);
      await sleep(40);
    },
    async key(key, { meta = false } = {}) {
      const base = { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, modifiers: meta ? 4 : 0, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : key === 'Enter' ? 13 : key === 'Escape' ? 27 : 0 };
      await cmd('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
      await cmd('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      await sleep(60);
    },
    async resize(w, h) {
      await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
      await sleep(150);
    },
    async shot(file, { full = false } = {}) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const res = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full });
      fs.writeFileSync(file, Buffer.from(res.data, 'base64'));
      return file;
    },
    async close() {
      try { await send('Browser.close'); } catch { /* already gone */ }
      ws.close();
      proc.kill();
      // A helper Chrome leaves behind (its updater) can hold this pipe for minutes and keep the finished test from ending.
      proc.stderr.destroy();
    },
  };
  return page;
}
