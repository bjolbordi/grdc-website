// What must not be possible: signing in without the password, acting without a session or with
// someone else's, doing more than a role allows, reading files that are not meant to be served,
// and getting markup or script from stored text into a page. Every account here is made up and
// lives only in the throw-away copy each group of tests starts.

import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { startApp, client, upload, png, PASSWORD } from './helpers.mjs';

const A = '/api/admin';
const errs = (res) => (res.data?.errors || []).map((e) => `${e.path}${e.locale ? `.${e.locale}` : ''}:${e.code}`).sort();

// A request exactly as written: the path is not tidied and any header may be set.
function raw(base, method, urlPath, { headers = {}, body = null } = {}) {
  const u = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: u.hostname, port: u.port, method, path: urlPath, headers: { ...(body != null ? { 'Content-Length': Buffer.byteLength(body) } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let data = null; try { data = JSON.parse(text); } catch { /* not JSON */ } resolve({ status: res.statusCode, headers: res.headers, text, data }); });
    });
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}
const cookieOf = (c) => [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ');
const USERS = [
  { email: 'owner@grdc.test', role: 'owner' }, { email: 'admin@grdc.test', role: 'admin' }, { email: 'editor@grdc.test', role: 'editor' },
  { email: 'translator@grdc.test', role: 'translator', locales: ['ka'] }, { email: 'viewer@grdc.test', role: 'viewer' },
];
async function signedIn(app, email) {
  const c = client(app.base);
  const res = await c.login(email);
  assert.equal(res.status, 200, `sign-in of ${email}`);
  return c;
}

describe('sessions and sign-in', () => {
  let app;
  before(async () => { app = await startApp({ users: USERS }); });
  after(async () => { await app.stop(); });

  test('nothing in the admin API answers without a session', async () => {
    const anon = client(app.base);
    const gets = ['/schema', '/dashboard', '/search?q=a', '/c/projects', '/c/media', '/c/projects/x', '/c/projects/x/versions', '/c/projects/x/history', '/g/company', '/g/seo', '/g/settings',
      '/strings', '/translations', '/users', '/views?collection=projects', '/audit', '/preview/site', '/seo?locale=en', '/sitemap', '/export'];
    for (const p of gets) {
      const res = await anon.get(A + p);
      assert.equal(res.status, 401, `GET ${p}`);
      assert.deepEqual(res.data, { error: 'unauthenticated' }, `GET ${p}`);
      assert.equal(res.headers.get('cache-control'), 'no-store', `GET ${p}`);
    }
    const writes = [['POST', '/logout'], ['POST', '/c/projects'], ['PUT', '/c/projects/x'], ['POST', '/c/projects/x/publish'], ['POST', '/c/projects/x/destroy'], ['POST', '/c/projects/bulk'],
      ['PUT', '/g/seo'], ['PUT', '/strings'], ['POST', '/media'], ['POST', '/media/x/small'], ['POST', '/users'], ['PUT', '/users/x'], ['POST', '/users/x/password'], ['PUT', '/me'], ['POST', '/me/password'], ['POST', '/views'], ['DELETE', '/views/x']];
    for (const [m, p] of writes) assert.equal((await anon.call(m, A + p, {})).status, 401, `${m} ${p}`);
    const session = await anon.get(`${A}/session`);
    assert.deepEqual([session.status, session.data.user, session.data.csrf, session.data.needsSetup], [200, null, null, false]);
  });

  test('the session cookie is HttpOnly, SameSite=Strict and tied to a server-side record that stores only a hash', async () => {
    const c = client(app.base);
    const res = await c.login('editor@grdc.test');
    assert.equal(res.setCookie.length, 1);
    assert.match(res.setCookie[0], /^grdc_session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=43200$/);
    const token = c.jar.get('grdc_session');
    const rows = app.db.prepare('SELECT * FROM sessions').all();
    assert.ok(rows.length >= 1 && rows.every((r) => /^[a-f0-9]{64}$/.test(r.token_hash)));
    assert.ok(!JSON.stringify(rows).includes(token), 'the session token is stored as it is');
    const users = app.db.prepare('SELECT * FROM users').all();
    assert.ok(users.every((u) => /^[a-f0-9]{128}$/.test(u.pass_hash) && /^[a-f0-9]{32}$/.test(u.pass_salt)));
    assert.ok(!JSON.stringify(users).includes(PASSWORD), 'a password is stored as it is');
    assert.equal(new Set(users.map((u) => u.pass_salt)).size, users.length, 'accounts share a salt');
    assert.ok(!res.text.includes(token) && !/pass_|token_hash/.test(res.text), 'the sign-in answer carries a secret');
  });

  test('a made-up, altered or oversized cookie is not a session', async () => {
    const c = await signedIn(app, 'viewer@grdc.test');
    const token = c.jar.get('grdc_session');
    for (const bad of [`${token}x`, token.slice(0, -1), token.toUpperCase() === token ? 'x' : token.toUpperCase(), 'x'.repeat(5000), '', "' OR 1=1 --", '../../etc/passwd']) {
      const res = await raw(app.base, 'GET', `${A}/dashboard`, { headers: { Cookie: `grdc_session=${bad}` } });
      assert.equal(res.status, 401, bad.slice(0, 20));
    }
    assert.equal((await raw(app.base, 'GET', `${A}/dashboard`, { headers: { Cookie: `grdc_session=${token}` } })).status, 200);
  });

  test('every write needs the CSRF token of its own session', async () => {
    const a = await signedIn(app, 'editor@grdc.test');
    const b = await signedIn(app, 'admin@grdc.test');
    const body = JSON.stringify({ strings: {} });
    const send = (token) => raw(app.base, 'PUT', `${A}/strings`, { headers: { Cookie: cookieOf(a), 'Content-Type': 'application/json', ...(token == null ? {} : { 'X-CSRF-Token': token }) }, body });
    for (const [what, token] of [['no token', null], ['an empty token', ''], ['a made-up token', 'x'.repeat(32)], ["another session's token", b.csrf], ['the token with a letter changed', a.csrf.slice(0, -1) + (a.csrf.endsWith('A') ? 'B' : 'A')]]) {
      const res = await send(token);
      assert.equal(res.status, 403, what);
      assert.equal(res.data.error, 'badCsrf', what);
    }
    assert.equal((await send(a.csrf)).status, 200);
    const noBodyWrites = ['/logout', '/c/projects/x/publish'];
    for (const p of noBodyWrites) assert.equal((await raw(app.base, 'POST', A + p, { headers: { Cookie: cookieOf(a) } })).data.error, 'badCsrf', p);
    assert.equal((await a.get(`${A}/session`)).data.user.email, 'editor@grdc.test', 'a refused request ended the session');
  });

  test('requests from another site are refused, with or without the cookie', async () => {
    const c = await signedIn(app, 'editor@grdc.test');
    const login = (headers) => raw(app.base, 'POST', `${A}/login`, { headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ email: 'editor@grdc.test', password: PASSWORD }) });
    for (const headers of [{ Origin: 'https://evil.example' }, { Origin: 'null' }, { Origin: `${app.base}.evil.example` }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }]) {
      const res = await login(headers);
      assert.equal(res.status, 403, JSON.stringify(headers));
      assert.equal(res.data.error, 'crossOrigin');
      assert.equal(res.headers['set-cookie'], undefined, 'a cross-site sign-in was given a cookie');
    }
    assert.equal((await login({ Origin: app.base, 'Sec-Fetch-Site': 'same-origin' })).status, 200);
    const write = await raw(app.base, 'PUT', `${A}/strings`, { headers: { Cookie: cookieOf(c), 'X-CSRF-Token': c.csrf, 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: '{"strings":{}}' });
    assert.equal(write.data.error, 'crossOrigin');
    // The admin API never invites another origin in.
    const pre = await raw(app.base, 'OPTIONS', `${A}/dashboard`, { headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
    assert.ok(pre.status >= 400 && pre.headers['access-control-allow-origin'] === undefined);
    const get = await raw(app.base, 'GET', '/api/public/site', { headers: { Origin: 'https://evil.example' } });
    assert.equal(get.headers['access-control-allow-origin'], undefined);
  });

  test('sign-out ends the session on the server', async () => {
    const c = await signedIn(app, 'viewer@grdc.test');
    const cookie = cookieOf(c);
    const out = await c.post(`${A}/logout`);
    assert.equal(out.status, 200);
    assert.match(out.setCookie[0], /^grdc_session=; .*Max-Age=0/);
    assert.equal((await raw(app.base, 'GET', `${A}/dashboard`, { headers: { Cookie: cookie } })).status, 401, 'the old cookie still works after sign-out');
  });

  test('a session ends when its time is up, when the account is switched off, and when its role changes', async () => {
    const owner = await signedIn(app, 'owner@grdc.test');
    const v = await signedIn(app, 'viewer@grdc.test');
    const id = v.jar.get('grdc_session');
    app.db.prepare("UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z' WHERE user_id = (SELECT id FROM users WHERE email = 'viewer@grdc.test')").run();
    assert.equal((await v.get(`${A}/dashboard`)).status, 401, 'an expired session works');
    app.auth.sweep();
    assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE expires_at < '2021-01-01'").get().n, 0, 'expired sessions are kept');
    assert.ok(id);

    const users = (await owner.get(`${A}/users`)).data.items;
    const tr = users.find((u) => u.email === 'translator@grdc.test');
    const t1 = await signedIn(app, 'translator@grdc.test');
    assert.equal((await owner.put(`${A}/users/${tr.id}`, { role: 'viewer' })).status, 200);
    assert.equal((await t1.get(`${A}/dashboard`)).status, 401, 'a session outlived a role change');
    await owner.put(`${A}/users/${tr.id}`, { role: 'translator', locales: ['ka'] });
    const t2 = await signedIn(app, 'translator@grdc.test');
    assert.equal((await owner.put(`${A}/users/${tr.id}`, { active: false })).status, 200);
    assert.equal((await t2.get(`${A}/dashboard`)).status, 401, 'a session outlived its account');
    const refused = await client(app.base).login('translator@grdc.test');
    assert.deepEqual([refused.status, refused.data.error], [401, 'badCredentials'], 'a switched-off account signed in');
    await owner.put(`${A}/users/${tr.id}`, { active: true });
  });

  test('changing a password needs the current one and signs the account out everywhere else', async () => {
    const here = await signedIn(app, 'admin@grdc.test');
    const there = await signedIn(app, 'admin@grdc.test');
    assert.deepEqual(errs(await here.post(`${A}/me/password`, { current: 'wrong-password-1', password: 'a-new-long-password-7' })), ['current:wrongPassword']);
    for (const [weak, code] of [['short1', 'passwordTooShort'], ['aaaaaaaaaaaa', 'passwordTooSimple'], ['admin@grdc.test', 'passwordTooSimple'], ['x'.repeat(201), 'tooLong']]) {
      assert.deepEqual(errs(await here.post(`${A}/me/password`, { current: PASSWORD, password: weak })), [`password:${code}`], weak.slice(0, 20));
    }
    assert.equal((await here.post(`${A}/me/password`, { current: PASSWORD, password: 'a-new-long-password-7' })).status, 200);
    assert.equal((await here.get(`${A}/dashboard`)).status, 200);
    assert.equal((await there.get(`${A}/dashboard`)).status, 401, 'the other session survived a password change');
    assert.equal((await client(app.base).login('admin@grdc.test')).status, 401, 'the old password still signs in');
    assert.equal((await client(app.base).login('admin@grdc.test', 'a-new-long-password-7')).status, 200);
    assert.equal((await here.post(`${A}/me/password`, { current: 'a-new-long-password-7', password: PASSWORD })).status, 200);
  });
});

describe('guessing passwords', () => {
  test('a wrong password and an unknown account answer the same; five wrong attempts lock the account', async () => {
    const app = await startApp({ users: USERS });
    try {
      const c = client(app.base);
      const unknown = await c.login('nobody@grdc.test', 'whatever-password-1');
      const wrong = await c.login('editor@grdc.test', 'whatever-password-1');
      assert.deepEqual([unknown.status, unknown.text], [wrong.status, wrong.text]);
      assert.equal(wrong.status, 401);
      for (let i = 0; i < 3; i++) assert.equal((await c.login('editor@grdc.test', `wrong-password-${i}`)).status, 401);
      const fifth = await c.login('editor@grdc.test', 'wrong-password-x');
      assert.deepEqual([fifth.status, fifth.data.error], [429, 'locked']);
      const right = await c.login('editor@grdc.test');
      assert.deepEqual([right.status, right.data.error], [429, 'locked'], 'the right password opens a locked account');
      assert.equal(c.jar.size, 0);
      const owner = await signedIn(app, 'owner@grdc.test');
      const audit = (await owner.get(`${A}/audit?action=locked`)).data;
      assert.equal(audit.total, 1);
      const ed = (await owner.get(`${A}/users`)).data.items.find((u) => u.email === 'editor@grdc.test');
      assert.equal(ed.locked, true);
      assert.equal((await owner.put(`${A}/users/${ed.id}`, { unlock: true })).status, 200);
      assert.equal((await c.login('editor@grdc.test')).status, 200);
    } finally { await app.stop(); }
  });

  test('an address without an account locks exactly as an account does, so a lock does not tell which addresses exist', async () => {
    const app = await startApp({ users: USERS });
    try {
      const c = client(app.base);
      const shape = (r) => [r.status, r.data.error, Object.keys(r.data).sort().join(','), typeof r.data.until];
      const run = async (email) => {
        const seen = [];
        for (let i = 0; i < 6; i++) seen.push(shape(await c.login(email, `wrong-password-${i}`)));
        return seen;
      };
      const real = await run('viewer@grdc.test');
      const ghost = await run('nobody-here@grdc.test');
      assert.deepEqual(ghost, real, 'the two addresses are told apart by their answers');
      assert.deepEqual(real.map((r) => r[0]), [401, 401, 401, 401, 429, 429]);
      // Another unknown address starts its own count; the lock above is not for everyone.
      assert.equal((await c.login('someone-else@grdc.test', 'wrong-password-0')).status, 401);
      // Nothing about an address without an account is written to the database or the change log.
      const owner = await signedIn(app, 'owner@grdc.test');
      assert.equal((await owner.get(`${A}/audit?action=locked`)).data.total, 1);
      assert.equal((await owner.get(`${A}/users`)).data.items.some((u) => u.email.startsWith('nobody')), false);
      // The lock ends by itself: once its time has passed the address is asked for a password again.
      app.auth.unknown.get('nobody-here@grdc.test').until = Date.now() - 1;
      assert.equal((await c.login('nobody-here@grdc.test', 'wrong-password-9')).status, 401);
      // The memory of such addresses is bounded.
      for (let i = 0; i < 5100; i++) app.auth.unknown.set(`filler-${i}@grdc.test`, { failed: 1, until: null });
      await c.login('one-more@grdc.test', 'wrong-password-0');
      assert.equal(app.auth.unknown.size, 5000);
      assert.ok(app.auth.unknown.has('one-more@grdc.test') && !app.auth.unknown.has('nobody-here@grdc.test'), 'the oldest addresses are the ones forgotten');
    } finally { await app.stop(); }
  });

  test('one address may try to sign in twenty times in ten minutes, whatever it claims in X-Forwarded-For', async () => {
    const app = await startApp({ users: USERS });
    try {
      let last = null;
      for (let i = 0; i < 21; i++) {
        last = await raw(app.base, 'POST', `${A}/login`, { headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.0.${i}` }, body: JSON.stringify({ email: `nobody${i}@grdc.test`, password: 'x' }) });
        if (i < 20) assert.equal(last.status, 401, `attempt ${i + 1}`);
      }
      assert.deepEqual([last.status, last.data.error], [429, 'tooManyRequests']);
      const right = await raw(app.base, 'POST', `${A}/login`, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'owner@grdc.test', password: PASSWORD }) });
      assert.equal(right.status, 429, 'the limit does not hold for a right password');
    } finally { await app.stop(); }
  });

  test('the first account can be created once, from the site itself, with a real password', async () => {
    const app = await startApp();
    try {
      assert.equal((await client(app.base).get(`${A}/session`)).data.needsSetup, true);
      const setup = (body, headers = {}) => raw(app.base, 'POST', `${A}/setup`, { headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
      const good = { name: 'First Owner', email: 'first@grdc.test', password: 'first-owner-password-1' };
      assert.equal((await setup(good, { Origin: 'https://evil.example' })).data.error, 'crossOrigin');
      assert.deepEqual(errs(await setup({ ...good, password: 'short' })), ['password:passwordTooShort']);
      assert.deepEqual(errs(await setup({ ...good, email: 'not-an-email', name: '' })), ['email:invalidEmail', 'name:required']);
      assert.equal(app.auth.userCount(), 0);
      const made = await setup({ ...good, role: 'viewer' });
      assert.equal(made.status, 200);
      assert.equal(made.data.user.role, 'owner');
      assert.match(made.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
      const second = await setup({ name: 'Second', email: 'second@grdc.test', password: 'second-owner-password-1' });
      assert.deepEqual([second.status, second.data.error], [409, 'alreadySetUp']);
      assert.equal(app.auth.userCount(), 1);
    } finally { await app.stop(); }
  });
});

describe('roles', () => {
  let app, owner, admin, editor, translator, viewer;
  before(async () => {
    app = await startApp({ users: USERS });
    [owner, admin, editor, translator, viewer] = await Promise.all(USERS.map((u) => signedIn(app, u.email)));
  });
  after(async () => { await app.stop(); });

  test('a viewer reads and changes nothing', async () => {
    const p = (await viewer.get(`${A}/c/projects`)).data.items[0];
    const doc = (await viewer.get(`${A}/c/projects/${p.id}`)).data;
    assert.deepEqual(doc.permissions, { create: false, update: false, publish: false, trash: false, destroy: false, fullWrite: false });
    for (const [m, url, body] of [
      ['POST', '/c/projects', { data: { name: { en: 'x' } } }], ['PUT', `/c/projects/${p.id}`, { data: doc.data }], ['POST', `/c/projects/${p.id}/publish`, {}], ['POST', `/c/projects/${p.id}/unpublish`, {}],
      ['POST', `/c/projects/${p.id}/trash`, {}], ['POST', `/c/projects/${p.id}/duplicate`, {}], ['POST', `/c/projects/${p.id}/schedule`, { at: null }], ['PUT', '/g/company', { data: {} }], ['PUT', '/g/seo', { data: {} }],
      ['PUT', '/g/settings', { data: {} }], ['PUT', '/strings', { strings: {} }], ['POST', '/users', { email: 'x@grdc.test', name: 'x', role: 'viewer', password: 'long-enough-password-1' }],
    ]) assert.equal((await viewer.call(m, A + url, body)).status, 403, `${m} ${url}`);
    for (const url of ['/users', '/audit', '/export']) assert.equal((await viewer.get(A + url)).status, 403, url);
  });

  test('an editor edits content but not accounts, settings, redirects, indexing or the change log', async () => {
    for (const url of ['/users', '/audit', '/export']) assert.equal((await editor.get(A + url)).status, 403, url);
    const seo = (await editor.get(`${A}/g/seo`)).data;
    assert.equal((await editor.put(`${A}/g/seo`, { data: { ...seo.data, title: { ...seo.data.title, en: 'GRDC | An editor may write this' } } })).status, 200);
    for (const patch of [{ indexing: true }, { organizationConfirmed: true, country: 'GE' }, { googleVerification: 'abcdefghijklmnop' }]) {
      const res = await editor.put(`${A}/g/seo`, { data: { ...seo.data, ...patch } });
      assert.deepEqual([res.status, res.data.error], [403, 'fieldForbidden'], JSON.stringify(patch));
    }
    assert.equal((await owner.put(`${A}/g/seo`, { data: seo.data })).status, 200);
    assert.equal((await editor.post(`${A}/c/redirects`, { data: { from: '/a', to: '/en' } })).status, 403);
    assert.equal((await editor.post(`${A}/users`, { email: 'x@grdc.test', name: 'x', role: 'viewer', password: 'long-enough-password-1' })).status, 403);
  });

  test('a translator changes Georgian text only and cannot confirm facts or rights', async () => {
    const p = (await translator.get(`${A}/c/projects`)).data.items[0];
    const doc = (await translator.get(`${A}/c/projects/${p.id}`)).data;
    const tryIt = async (patch) => (await translator.put(`${A}/c/projects/${p.id}`, { data: { ...doc.data, ...patch } })).status;
    assert.equal(await tryIt({ verification: { ...doc.data.verification, verified: true, verifiedOn: '2026-12-01', basis: 'client' } }), 403);
    assert.equal(await tryIt({ hero: !doc.data.hero }), 403);
    assert.equal(await tryIt({ image: null }), 403);
    assert.equal(await tryIt({ links: [] }), 403);
    assert.equal(await tryIt({ name: { ...doc.data.name, en: 'Renamed' } }), 403);
    const m = (await translator.get(`${A}/c/media`)).data.items[0];
    const media = (await translator.get(`${A}/c/media/${m.id}`)).data;
    assert.equal((await translator.put(`${A}/c/media/${m.id}`, { data: { ...media.data, rightsCleared: true } })).status, 403);
    assert.equal((await translator.put(`${A}/c/media/${m.id}`, { data: { ...media.data, alt: { ...media.data.alt, ka: 'ახალი აღწერა' } } })).status, 200);
    assert.equal((await translator.post(`${A}/c/projects`, { data: { name: { ka: 'ახალი' } } })).status, 403);
    assert.equal((await translator.post(`${A}/c/projects/${p.id}/trash`)).status, 403);
  });

  test('accounts: an admin manages the roles below admin; nobody changes their own role; the last owner stays', async () => {
    const users = (await owner.get(`${A}/users`)).data.items;
    const id = (email) => users.find((u) => u.email === email).id;
    assert.ok(!/pass_|salt|hash|failed/.test(JSON.stringify(users)), 'the account list carries password data');
    const make = (c, role, email) => c.post(`${A}/users`, { email, name: 'New Person', role, password: 'long-enough-password-1' });
    assert.equal((await make(admin, 'owner', 'a1@grdc.test')).status, 403);
    assert.equal((await make(admin, 'admin', 'a2@grdc.test')).status, 403);
    assert.equal((await make(admin, 'editor', 'a3@grdc.test')).status, 200);
    assert.deepEqual(errs(await make(owner, 'editor', 'A3@GRDC.test')), ['email:notUnique']);
    assert.deepEqual(errs(await make(owner, 'superuser', 'a4@grdc.test')), ['role:invalidOption']);
    assert.deepEqual(errs(await owner.post(`${A}/users`, { email: 'a5@grdc.test', name: 'P', role: 'viewer', password: 'short' })), ['password:passwordTooShort']);
    assert.equal((await admin.put(`${A}/users/${id('owner@grdc.test')}`, { active: false })).status, 403);
    assert.equal((await admin.post(`${A}/users/${id('owner@grdc.test')}/password`, { password: 'taken-over-password-1' })).status, 403);
    assert.equal((await admin.put(`${A}/users/${id('editor@grdc.test')}`, { role: 'admin' })).status, 403, 'an admin made another admin');
    assert.equal((await admin.put(`${A}/users/${id('admin@grdc.test')}`, { role: 'owner' })).status, 403);
    assert.equal((await editor.put(`${A}/me`, { name: 'Editor', uiLang: 'en', role: 'owner', active: true, email: 'other@grdc.test' })).status, 200);
    const me = (await editor.get(`${A}/session`)).data.user;
    assert.deepEqual([me.role, me.email], ['editor', 'editor@grdc.test'], 'the profile form changed a role or an address');
    assert.deepEqual([(await owner.put(`${A}/users/${id('owner@grdc.test')}`, { role: 'viewer' })).data.error], ['cannotChangeSelf']);
    app.db.prepare("UPDATE users SET role = 'owner' WHERE email = 'admin@grdc.test'").run();
    const second = await signedIn(app, 'admin@grdc.test');
    assert.equal((await second.put(`${A}/users/${id('owner@grdc.test')}`, { active: false })).status, 200);
    const lone = await owner.get(`${A}/dashboard`);
    assert.equal(lone.status, 401);
    const res = await owner.login('owner@grdc.test');
    assert.equal(res.status, 401);
    app.db.prepare("UPDATE users SET active = 1 WHERE email = 'owner@grdc.test'").run();
    app.db.prepare("UPDATE users SET role = 'admin' WHERE email = 'admin@grdc.test'").run();
    app.db.prepare("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = 'admin@grdc.test')").run();
    owner = await signedIn(app, 'owner@grdc.test');
    admin = await signedIn(app, 'admin@grdc.test');
    const last = await owner.put(`${A}/users/${id('owner@grdc.test')}`, { active: false });
    assert.equal(last.status, 403, 'an owner switched their own account off');
  });

  test('the last owner cannot be removed by another route either', () => {
    const ownerRow = app.db.prepare("SELECT * FROM users WHERE email = 'owner@grdc.test'").get();
    const actor = { id: 'someone-else', role: 'owner', active: true };
    assert.throws(() => app.auth.updateUser(actor, ownerRow.id, { active: false }), (e) => e.code === 'lastOwner');
    assert.throws(() => app.auth.updateUser(actor, ownerRow.id, { role: 'admin' }), (e) => e.code === 'lastOwner');
  });

  test('what happened is written down, and only owners and admins read it', async () => {
    const audit = (await owner.get(`${A}/audit?limit=200`)).data;
    for (const action of ['login', 'update', 'userCreate', 'userUpdate']) assert.ok(audit.actions.includes(action), action);
    assert.ok(audit.items.every((i) => i.at && i.action));
    assert.ok(!/long-enough-password|local-test-only/.test(JSON.stringify(audit)), 'a password is in the change log');
    assert.equal((await admin.get(`${A}/audit`)).status, 200);
  });
});

describe('what is sent and what is served', () => {
  let app, owner;
  before(async () => { app = await startApp({ users: USERS, onDisk: true }); owner = await signedIn(app, 'owner@grdc.test'); });
  after(async () => { await app.stop(); });

  test('request bodies: JSON only, an object, well formed, within the size limit', async () => {
    const put = (body, type = 'application/json') => raw(app.base, 'PUT', `${A}/strings`, { headers: { Cookie: cookieOf(owner), 'X-CSRF-Token': owner.csrf, 'Content-Type': type }, body });
    assert.deepEqual([(await put('{"strings":{}}', 'text/plain')).status, (await put('{"strings":{}}', 'application/x-www-form-urlencoded')).status], [415, 415]);
    assert.equal((await put('{"strings":')).data.error, 'badJson');
    assert.equal((await put('[1,2]')).data.error, 'badJson');
    assert.equal((await put('"text"')).data.error, 'badJson');
    const big = await put(JSON.stringify({ strings: { 'nav.team': { en: 'x'.repeat(1024 * 1024 + 10), ka: '' } } }));
    assert.deepEqual([big.status, big.data.error], [413, 'tooLarge']);
    assert.equal((await put('{"__proto__":{"role":"owner"},"strings":{}}')).status, 200);
    assert.equal({}.role, undefined, 'a request reached the prototype of every object');
  });

  test('an upload over the size limit is refused before it is read', async () => {
    const small = await startApp({ users: USERS, maxUploadBytes: 20000 });
    try {
      const c = await signedIn(small, 'owner@grdc.test');
      const res = await upload(c, Buffer.concat([png(40, 30), Buffer.alloc(30000)]));
      assert.deepEqual([res.status, res.data.error], [413, 'tooLarge']);
      assert.ok(!fs.existsSync(path.join(small.dataDir, 'uploads')));
    } finally { await small.stop(); }
  });

  test('files outside the served folders cannot be reached by any spelling of the address', async () => {
    const tries = [
      '/static/../project/package.json', '/static/photos/../../content.js', '/static/%2e%2e/content.js', '/static/photos/..%2f..%2fcontent.js', '/static/photos/..%5c..%5ccontent.js',
      '/static/photos/%2e%2e%2f%2e%2e%2fREADME.md', '/static//etc/passwd', '/static/photos//etc/passwd', '/static/style.css/../content.js', '/static/photos/mitarbi.jpg%00.html',
      '/media/../grdc.sqlite', '/media/%2e%2e%2fgrdc.sqlite', '/media/..%2f..%2f..%2fpackage.json', '/media/grdc.sqlite', '/media/dev-accounts.json',
      '/admin/../src/config.js', '/admin/js/..%2f..%2f..%2fpackage.json', '/admin/%2e%2e/package.json', '/admin/js/%2e%2e%2f%2e%2e%2f%2e%2e%2fsrc%2fserver%2fauth.js', '/admin/..%2fdata%2fgrdc.sqlite',
      '/admin//etc/passwd.txt', '/admin/index.html%00.js', '/shared/../server/auth.js', '/shared/..%2fserver%2fauth.js', '/shared/access.js', '/shared/rules.js', '/shared/strings.js',
      '/app/..%2f..%2fpackage.json', '/app/%2e%2e%2f%2e%2e%2fpackage.json', '/vendor/..%2f..%2fnode_modules%2freact%2fpackage.json', '/app/client.js.map',
      '/package.json', '/package-lock.json', '/.gitignore', '/.env', '/src/config.js', '/src/server/auth.js', '/data/grdc.sqlite', '/data/dev-accounts.json', '/node_modules/react/package.json',
      '/test/helpers.mjs', '/web/app/client.js', '/content.js', '/site.js', '/index.html', '/README.md', '/proof/1.jpg', '//etc/passwd', '/..%2f..%2fetc%2fpasswd', '/%2e%2e/%2e%2e/etc/passwd',
    ];
    const secret = /"name": ?"grdc"|scryptSync|SQLite format 3|const copy\s*=|GRDC_DATA_DIR|pass_hash|root:.*:0:0|lockfileVersion|node_modules/;
    for (const p of tries) {
      const res = await raw(app.base, 'GET', p);
      const isAdminPage = res.status === 200 && /^text\/html/.test(res.headers['content-type']) && res.text.includes('<div id="app">');
      const isLostPage = res.status === 404;
      assert.ok(isLostPage || res.status === 400 || isAdminPage, `${p} answered ${res.status} ${res.headers['content-type']}`);
      assert.ok(!secret.test(res.text), `${p} gave away a file`);
    }
    assert.ok(fs.existsSync(app.file), 'the database of this copy is a real file next to the uploads');
    assert.equal((await raw(app.base, 'GET', '/admin/%E0%A4%A')).status, 400, 'a broken address is answered as a server fault');
  });

  test('of the design folder only the stylesheet and the photos are served', async () => {
    for (const ok of ['/static/style.css', '/static/photos/mitarbi.jpg', '/static/mobile/mitarbi.jpg']) assert.equal((await raw(app.base, 'GET', ok)).status, 200, ok);
    for (const no of ['/static/content.js', '/static/site.js', '/static/art.js', '/static/index.html', '/static/README.md', '/static/proof/1.jpg', '/static/project/package.json', '/static/photos/', '/static/', '/static/photos/.DS_Store', '/static/style.css.bak', '/static/photos/mitarbi.jpg.html']) {
      assert.equal((await raw(app.base, 'GET', no)).status, 404, no);
    }
  });

  test('security headers are on every kind of answer', async () => {
    const c = cookieOf(owner);
    for (const [p, headers] of [['/en', {}], ['/ka', {}], ['/nope', {}], ['/admin/', {}], ['/admin/app/main.js', {}], ['/admin/css/admin.css', {}], [`${A}/session`, {}], [`${A}/dashboard`, { Cookie: c }], ['/api/public/site', {}], ['/static/style.css', {}], ['/app/client.js', {}], ['/robots.txt', {}], ['/sitemap.xml', {}], ['/healthz', {}], ['/x.png', {}]]) {
      const h = (await raw(app.base, 'GET', p, { headers })).headers;
      assert.equal(h['x-content-type-options'], 'nosniff', p);
      assert.equal(h['x-frame-options'], 'DENY', p);
      assert.equal(h['referrer-policy'], 'strict-origin-when-cross-origin', p);
      assert.equal(h['cross-origin-opener-policy'], 'same-origin', p);
      assert.ok(h['permissions-policy'].includes('camera=()'), p);
      assert.equal(h['x-powered-by'], undefined, p);
      assert.equal(h.server, undefined, p);
      assert.equal(h['strict-transport-security'], undefined, `${p}: HSTS over plain HTTP`);
    }
    const page = (await raw(app.base, 'GET', '/en')).headers['content-security-policy'];
    for (const part of ["default-src 'self'", "script-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'"]) assert.ok(page.includes(part), `page CSP: ${part}`);
    assert.ok(!/script-src[^;]*unsafe/.test(page) && !/default-src[^;]*\*/.test(page), 'the page allows inline or foreign script');
    const adminCsp = (await raw(app.base, 'GET', '/admin/')).headers['content-security-policy'];
    assert.ok(adminCsp.includes("script-src 'self'") && adminCsp.includes("style-src 'self'") && !adminCsp.includes('unsafe'), 'admin CSP');
    assert.equal((await raw(app.base, 'GET', '/nope')).headers['content-security-policy'], page, 'the not-found page has no policy');
    assert.equal((await raw(app.base, 'GET', `${A}/dashboard`, { headers: { Cookie: c } })).headers['cache-control'], 'no-store');
  });

  test('over HTTPS the cookie is Secure and the browser is told to stay on HTTPS', async () => {
    const tls = await startApp({ users: USERS, secureCookies: true });
    try {
      const res = await client(tls.base).login('owner@grdc.test');
      assert.match(res.setCookie[0], /; HttpOnly; SameSite=Strict; Max-Age=43200; Secure$/);
      assert.equal(res.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains');
    } finally { await tls.stop(); }
  });

  test('stored text cannot become markup or script on the public page', async () => {
    const evil = '</script><script>alert(1)</script><img src=x onerror=alert(2)>"\'><svg onload=alert(3)>';
    const co = (await owner.get(`${A}/g/company`)).data;
    const seo = (await owner.get(`${A}/g/seo`)).data;
    const p = (await owner.get(`${A}/c/projects`)).data.items[0];
    const doc = (await owner.get(`${A}/c/projects/${p.id}`)).data;
    assert.equal((await owner.put(`${A}/g/company`, { data: { ...co.data, intro: { en: evil, ka: evil }, address: { en: evil, ka: evil }, heroTitle: { en: `GRDC\n*${evil}*`, ka: co.data.heroTitle.ka } } })).status, 200);
    assert.equal((await owner.put(`${A}/g/seo`, { data: { ...seo.data, title: { en: `</title>${evil}`.slice(0, 70), ka: seo.data.title.ka }, description: { en: evil, ka: '' }, siteName: '</script><script>alert(9)</script>' } })).status, 200);
    assert.equal((await owner.put(`${A}/c/projects/${p.id}`, { data: { ...doc.data, name: { en: evil.slice(0, 80), ka: doc.data.name.ka }, text: { en: evil, ka: doc.data.text.ka } } })).status, 200);
    // A link is refused when it carries quotes, angle brackets, spaces, another scheme or a "name@" part.
    for (const url of ['https://example.test/"><script>alert(4)</script>', 'https://example.test/a b', 'javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'https://grdc.ge@evil.example/', 'https://user:pw@evil.example/', '//evil.example', 'https://', 'vbscript:x', ' https://example.test']) {
      const res = await owner.put(`${A}/c/projects/${p.id}`, { data: { ...doc.data, links: [{ label: { en: 'Source', ka: '' }, url }] } });
      if (url.trim() === url) assert.deepEqual(errs(res).map((e) => e.split(':')[1]), ['invalidUrl'], url);
    }
    const media = (await owner.get(`${A}/c/media/${doc.data.image}`)).data;
    assert.equal((await owner.put(`${A}/c/media/${doc.data.image}`, { data: { ...media.data, alt: { en: '" onload="alert(5)" x="', ka: media.data.alt.ka } } })).status, 200);
    assert.equal((await owner.post(`${A}/c/projects/${p.id}/publish`)).status, 200);

    for (const lang of ['en', 'ka']) {
      const html = (await raw(app.base, 'GET', `/${lang}`)).text;
      const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
      assert.equal(scripts.length, 3, `${lang}: stored text added a script element`);
      assert.ok(scripts.every((s) => /type="(module|application\/json|application\/ld\+json)"/.test(s[1])), `${lang}: an unexpected kind of script`);
      const outside = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
      assert.ok(!outside.includes('<img src=x') && !outside.includes('<svg onload') && !outside.includes('<script>alert'), `${lang}: raw markup in the page`);
      assert.doesNotThrow(() => JSON.parse(scripts.find((s) => s[1].includes('grdc-data'))[2]), `${lang}: the page data is broken`);
      assert.doesNotThrow(() => JSON.parse(scripts.find((s) => s[1].includes('ld+json'))[2]), `${lang}: the structured data is broken`);
      assert.match(html, /<title>[^<]*<\/title>/);
    }
    const en = (await raw(app.base, 'GET', '/en')).text;
    assert.ok(en.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'the text is not shown as text');
    const data = JSON.parse(/<script type="application\/json" id="grdc-data">([\s\S]*?)<\/script>/.exec(en)[1]);
    assert.equal(data.page.en.intro, evil, 'the stored text does not come back unchanged');
    assert.ok(en.includes('alt="&quot; onload=&quot;alert(5)&quot; x=&quot;"'), 'a description broke out of its attribute');
    // With the quoted values taken out of every tag, no tag may be left holding an event attribute.
    const tags = en.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').match(/<[a-zA-Z][^>]*>/g).map((t) => t.replace(/"[^"]*"/g, '""'));
    assert.deepEqual(tags.filter((t) => /\son[a-z]+\s*=/i.test(t)), [], 'stored text added an event attribute to an element');
    const lost = (await raw(app.base, 'GET', '/nope')).text;
    assert.ok(!lost.includes('<script>alert(9)</script>'), 'the not-found page prints the site name as markup');

    await owner.put(`${A}/g/company`, { data: co.data });
    await owner.put(`${A}/g/seo`, { data: seo.data });
    await owner.put(`${A}/c/projects/${p.id}`, { data: doc.data });
    await owner.post(`${A}/c/projects/${p.id}/publish`);
    await owner.put(`${A}/c/media/${doc.data.image}`, { data: media.data });
  });

  test('a file with a picture header and something else inside is served as a picture only', async () => {
    const res = await upload(owner, Buffer.concat([png(60, 40), Buffer.from('<script>alert(1)</script><html>')]), 'x.html', 'text/html');
    assert.equal(res.status, 200);
    assert.match(res.data.data.url, /^\/media\/[a-f0-9]{20}\.png$/);
    const got = await raw(app.base, 'GET', res.data.data.url);
    assert.equal(got.headers['content-type'], 'image/png');
    assert.equal(got.headers['x-content-type-options'], 'nosniff');
    assert.equal(got.headers['content-security-policy'], "default-src 'none'; sandbox");
  });

  test('list addresses cannot carry database commands', async () => {
    const total = app.db.prepare('SELECT COUNT(*) AS n FROM docs').get().n;
    for (const q of ['sort=order;DROP TABLE docs', "sort=order' DESC--", "f.status=draft' OR '1'='1", "f.hero=1); DELETE FROM docs;--", "q=' OR 1=1 --", 'q="))) OR 1=1 --', "f.verification.verified=0' OR 1=1--",
      "f.kind=x'); DROP TABLE docs;--", 'limit=999999999', 'page=-5', "locale=en';DROP TABLE docs;--&sort=title", 'f.__proto__=1', 'f.constructor=1', 'f.data=1']) {
      for (const col of ['projects', 'media']) {
        const res = await owner.get(`${A}/c/${col}?${q.replace(/ /g, '%20')}`);
        assert.equal(res.status, 200, `${col}?${q}`);
        assert.ok(Array.isArray(res.data.items) && res.data.items.length <= 200, `${col}?${q}`);
      }
    }
    assert.equal((await owner.get(`${A}/c/projects?f.status=${encodeURIComponent("draft' OR '1'='1")}`)).data.total, 5, 'an unknown filter value is ignored, not run');
    assert.equal((await owner.get(`${A}/c/${encodeURIComponent("projects' OR '1'='1")}`)).status, 404);
    assert.equal((await owner.get(`${A}/c/projects/${encodeURIComponent("x' OR '1'='1")}`)).status, 404);
    assert.equal((await owner.get(`${A}/audit?q=${encodeURIComponent("%' OR 1=1 --")}`)).data.total, 0);
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM docs').get().n, total);
  });

  test('the address in links and metadata comes from the configuration, never from the request', async () => {
    const res = await raw(app.base, 'GET', '/en', { headers: { Host: 'evil.example', 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'https' } });
    assert.equal(res.status, 200);
    assert.ok(!res.text.includes('evil.example'), 'the page repeats the Host header');
    assert.ok(res.text.includes(`<link rel="canonical" href="${app.base}/en">`));
    const map = await raw(app.base, 'GET', '/robots.txt', { headers: { Host: 'evil.example' } });
    assert.ok(!map.text.includes('evil.example'));
    for (const p of ['/?lang=//evil.example', '/?lang=https://evil.example', '/?lang=en%0d%0aSet-Cookie:x=1']) {
      const r = await raw(app.base, 'GET', p);
      assert.deepEqual([r.status, r.headers.location], [302, '/en'], p);
    }
    const slash = await raw(app.base, 'GET', '/en/?next=//evil.example');
    assert.deepEqual([slash.status, slash.headers.location], [301, '/en?next=//evil.example']);
  });

  test('a draft is shown only to a member of staff who asks for the preview', async () => {
    const made = await owner.post(`${A}/c/records`, { data: { year: '2096', title: { en: 'Unpublished entry', ka: '' }, body: { en: 'Draft text', ka: '' } } });
    const anon = await raw(app.base, 'GET', '/en?preview=1');
    assert.ok(!anon.text.includes('Unpublished entry'));
    assert.equal(anon.headers['cache-control'], 'no-cache');
    const forged = await raw(app.base, 'GET', '/en?preview=1', { headers: { Cookie: 'grdc_session=made-up' } });
    assert.ok(!forged.text.includes('Unpublished entry'));
    const staff = await raw(app.base, 'GET', '/en?preview=1', { headers: { Cookie: cookieOf(owner) } });
    assert.ok(staff.text.includes('Unpublished entry'));
    assert.equal(staff.headers['cache-control'], 'no-store');
    assert.equal(staff.headers['x-robots-tag'], 'noindex, nofollow');
    assert.equal(staff.headers.etag, undefined);
    const plain = await raw(app.base, 'GET', '/en', { headers: { Cookie: cookieOf(owner) } });
    assert.ok(!plain.text.includes('Unpublished entry'), 'staff see drafts without asking for the preview');
    assert.ok(!(await raw(app.base, 'GET', '/api/public/site', { headers: { Cookie: cookieOf(owner) } })).text.includes('Unpublished entry'));
    await owner.post(`${A}/c/records/${made.data.id}/trash`);
    await owner.post(`${A}/c/records/${made.data.id}/destroy`);
  });

  test('what the public page receives holds no internal field', async () => {
    const text = (await raw(app.base, 'GET', '/api/public/site')).text;
    for (const key of ['verification', 'sourceNote', 'rightsCleared', 'license', 'sourceUrl', 'verifiedOn', 'updatedBy', 'createdBy', 'reviewOn', 'grdc.test', 'Authorship, date and reuse rights']) {
      assert.ok(!text.includes(key), `"${key}" is in the public data`);
    }
    const html = (await raw(app.base, 'GET', '/en')).text;
    assert.ok(!html.includes('Not confirmed by the client') && !html.includes('reuse rights are unknown'), 'an internal note is on the page');
  });

  test('wrong methods and unknown actions', async () => {
    assert.equal((await raw(app.base, 'DELETE', `${A}/session`)).status, 405);
    assert.equal((await raw(app.base, 'GET', `${A}/login`)).status, 405);
    assert.equal((await raw(app.base, 'POST', '/en')).status, 405);
    assert.equal((await raw(app.base, 'PUT', '/static/style.css', { body: 'x' })).status, 405);
    const p = (await owner.get(`${A}/c/projects`)).data.items[0];
    assert.equal((await owner.post(`${A}/c/projects/${p.id}/explode`)).status, 404);
    assert.equal((await owner.post(`${A}/c/projects/${p.id}/constructor`)).status, 404);
    assert.equal((await owner.get(`${A}/g/__proto__`)).status, 404);
    assert.equal((await owner.get(`${A}/c/constructor`)).status, 404);
    const head = await raw(app.base, 'HEAD', '/en');
    assert.deepEqual([head.status, head.text], [200, '']);
  });
});
