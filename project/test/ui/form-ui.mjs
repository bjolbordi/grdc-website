// The form engine of the admin in a real browser (needs Chrome), on the kinds of field that the
// site's own content does not use yet: words (tags), several choices, a link to another record
// (one and several), a list of blocks of different kinds, a row shown on a condition, and the
// placing of the server's refusals on rows inside folded items and on hidden rows.
//
//   node --disable-warning=ExperimentalWarning test/ui/form-ui.mjs [--shots <dir>]
//
// The collection it edits ("lab") exists only inside this process: it is added to the content
// model before the throw-away copy of the application starts and is never written to the project.
// The database is in memory, the accounts are made up here.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collections } from '../../src/schema/schema.js';
import { launch } from './cdp.mjs';
import { startApp, PASSWORD } from '../helpers.mjs';

const arg = (name, fallback = null) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const shots = arg('shots', path.join(os.tmpdir(), 'grdc-form-shots'));

const L = (ka, en) => ({ ka, en });
const opt = (value, ka, en) => ({ value, label: L(ka, en) });
collections.lab = {
  slug: 'lab', group: 'content', icon: 'layers', prefix: 'lb', drafts: true, public: false,
  label: L('სატესტო ფორმა', 'Form lab'), singular: L('სატესტო ჩანაწერი', 'Lab record'),
  titleField: 'name', search: ['name'],
  list: { columns: ['title', 'status', 'updatedAt'], sort: '-updatedAt' },
  filters: ['status'],
  tabs: [{ key: 'main', label: L('ძირითადი', 'Main') }, { key: 'parts', label: L('ნაწილები', 'Parts') }],
  fields: [
    { name: 'name', type: 'text', required: true, max: 120, tab: 'main', label: L('სახელი', 'Name') },
    { name: 'tags', type: 'tags', tab: 'main', label: L('ჭდეები', 'Tags'), help: L('მოკლე სიტყვები.', 'Short words.') },
    { name: 'channels', type: 'multiselect', tab: 'main', label: L('არხები', 'Channels'), options: [opt('web', 'ვები', 'Web'), opt('print', 'ბეჭდური', 'Print'), opt('social', 'სოციალური', 'Social')] },
    { name: 'project', type: 'relation', relationTo: 'projects', tab: 'main', label: L('პროექტი', 'Project') },
    { name: 'people', type: 'relation', relationTo: 'people', many: true, tab: 'main', label: L('ხალხი', 'People') },
    { name: 'featured', type: 'boolean', tab: 'main', label: L('გამორჩეული', 'Featured') },
    { name: 'featuredNote', type: 'text', max: 10, showIf: { field: 'featured', equals: true }, tab: 'main', label: L('გამორჩევის შენიშვნა', 'Featured note') },
    { name: 'sections', type: 'blocks', tab: 'parts', label: L('სექციები', 'Sections'), blocks: {
      quote: { label: L('ციტატა', 'Quote'), fields: [
        { name: 'text', type: 'textarea', required: true, max: 300, label: L('ტექსტი', 'Text') },
        { name: 'author', type: 'text', max: 80, label: L('ავტორი', 'Author') },
      ] },
      figure: { label: L('რიცხვი', 'Figure'), fields: [
        { name: 'value', type: 'number', required: true, min: 0, max: 1000, label: L('მნიშვნელობა', 'Value') },
        { name: 'caption', type: 'text', localized: true, max: 80, label: L('წარწერა', 'Caption') },
      ] },
    } },
    { name: 'steps', type: 'array', tab: 'parts', label: L('ნაბიჯები', 'Steps'), itemLabel: 'title', maxItems: 4, fields: [
      { name: 'title', type: 'text', required: true, max: 60, label: L('სათაური', 'Title') },
      { name: 'url', type: 'url', label: L('ბმული', 'Link') },
    ] },
  ],
};

const accounts = { owner: 'form-owner@grdc.test', viewer: 'form-viewer@grdc.test' };
const app = await startApp({ users: [{ email: accounts.owner, role: 'owner', name: 'Form Owner' }, { email: accounts.viewer, role: 'viewer', name: 'Form Viewer' }] });
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'grdc-chrome-'));
const page = await launch({ profileDir, args: ['--disable-gpu'] });
const results = [];
let failures = 0;

async function step(name, fn) {
  const before = page.problems.length;
  try {
    await fn();
    const fresh = page.problems.slice(before);
    results.push({ name, ok: !fresh.length, note: fresh.join(' | ') });
    console.log(`${fresh.length ? 'WARN' : 'ok  '} ${name}${fresh.length ? `  [browser: ${fresh.join(' | ')}]` : ''}`);
  } catch (err) {
    const fresh = page.problems.slice(before);
    results.push({ name, ok: false, note: err.message });
    console.log(`FAIL ${name}: ${err.message}${fresh.length ? `  [browser: ${fresh.join(' | ')}]` : ''}`);
    try { await page.shot(path.join(shots, `fail-${String(++failures).padStart(2, '0')}.png`)); } catch { /* no picture */ }
  }
}
const assert = (cond, message) => { if (!cond) throw new Error(message); };
const same = (a, b, message) => assert(JSON.stringify(a) === JSON.stringify(b), `${message}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`);
const q = (s) => JSON.stringify(s);
const count = (sel) => page.eval(`document.querySelectorAll(${q(sel)}).length`);
const texts = (sel) => page.eval(`[...document.querySelectorAll(${q(sel)})].map((e) => e.innerText.trim())`);
const api = (url) => page.eval(`fetch(${q(url)}, { credentials: 'same-origin' }).then((r) => r.json())`);
const hash = (h) => page.eval(`(location.hash = ${q(h)}, true)`);
const shot = (name) => page.shot(path.join(shots, `${name}.png`));
const row = (p) => `[data-path="${p}"]`;
const clickNth = async (sel, i) => { assert(await page.eval(`(() => { const el = document.querySelectorAll(${q(sel)})[${i}]; if (!el) return false; el.click(); return true; })()`), `nothing to click: ${sel}[${i}]`); await page.sleep(60); };
const focusedRow = () => page.eval(`document.activeElement?.closest('[data-path]')?.dataset.path || ''`);
const toastText = () => page.waitFor(`document.querySelector('.toast:not([data-read])')?.innerText`, { label: 'a message' });
const noToasts = () => page.eval(`(document.querySelectorAll('.toast').forEach((t) => t.setAttribute('data-read', '')), true)`);
const tab = async (name) => { await page.click('.tabs .tab', { text: name }); await page.waitFor(`document.querySelector('.tabs .tab.is-on')?.innerText.includes(${q(name)})`, { label: `the ${name} tab` }); };
const menuItems = () => texts('.menu .menu-item');
const pick = async (label) => { await page.click('.menu .menu-item', { text: label }); await page.waitFor(`!document.querySelector('.menu')`, { label: 'the menu closes' }); };
const record = (id) => api(`/api/admin/c/lab/${id}`);

async function login(email) {
  await page.waitFor(`!!document.querySelector('.auth-card')`, { label: 'the sign-in form' });
  await page.fill('.auth-card input[type=email]', email);
  await page.fill('.auth-card input[type=password]', PASSWORD);
  await page.click('.auth-card button[type=submit]');
  await page.waitFor(`!!document.querySelector('.shell .hero')`, { label: 'the dashboard after sign-in' });
}
async function logout() {
  await hash('#/');
  await page.waitFor(`!!document.querySelector('.hero')`);
  await page.click('.side-user');
  await page.waitFor(`!!document.querySelector('.menu')`);
  await page.click('.menu .menu-item', { text: 'Sign out' });
  await page.waitFor(`!!document.querySelector('.auth-card')`, { label: 'the sign-in form after sign-out' });
}
async function openEditor(id, query = '') {
  await hash('#/c/lab');
  await page.waitFor(`location.hash === '#/c/lab' && !document.querySelector('.edit-bar')`, { label: 'the list' });
  await hash(`#/c/lab/${id}${query}`);
  await page.waitFor(`!!document.querySelector('.edit-bar') && !!document.querySelector('.form')`, { label: 'the editor' });
}
const publishClick = async () => { await noToasts(); await page.click('.edit-bar .btn', { text: 'Publish' }); };

let id = null;
let projects = [];
let people = [];
let stepIds = [];
const HOSTILE = '<img src=x onerror="window.__xss=1">';
const HOSTILE_TAG = '<script>window.__xss=2</script>';

try {
  await page.goto(`${app.base}/admin/`);
  await step('F0 a browser with no language of its own shows the sign-in in Georgian and then the language saved in the account', async () => {
    await page.waitFor(`!!document.querySelector('.auth-card')`, { label: 'the sign-in form' });
    same(await page.eval(`[document.documentElement.lang, localStorage.getItem('grdc.uiLang')]`), ['ka', null], 'before signing in');
    await login(accounts.owner);
    same(await page.eval(`[document.documentElement.lang, localStorage.getItem('grdc.uiLang')]`), ['en', 'en'], 'after signing in to an account kept in English');
  });
  projects = (await api('/api/admin/c/projects?limit=40&sort=title&locale=en')).items;
  people = (await api('/api/admin/c/people?limit=40&sort=title&locale=en')).items;
  assert(projects.length >= 2 && people.length >= 2, 'the starting content has too few projects or people for this test');

  await step('F1 a collection with every kind of field opens as an empty list and as a new form', async () => {
    await hash('#/c/lab');
    await page.waitFor(`location.hash === '#/c/lab' && !!document.querySelector('.empty')`, { label: 'the empty list' });
    await hash('#/c/lab/new');
    await page.waitFor(`!!document.querySelector('.edit-bar') && !!document.querySelector('.form')`, { label: 'the new form' });
    same(await texts('.tabs .tab'), ['Main', 'Parts'], 'the tabs');
    for (const sel of [`${row('tags')} .tags-box`, `${row('channels')} .checks`, `${row('project')} .picker-btn`, `${row('people')} .picker`, `${row('featured')} .switch`, row('sections'), row('steps')]) {
      assert((await count(sel)) === 1, `missing on the form: ${sel}`);
    }
    await page.fill(`${row('name')} input`, 'Form lab one');
  });

  await step('F2 words: Enter and a comma add, a repeat is not added twice, Backspace and the cross remove, leaving the field keeps what was typed', async () => {
    const input = `${row('tags')} input`;
    const tags = () => page.eval(`[...document.querySelectorAll(${q(`${row('tags')} .tag`)})].map((e) => e.firstChild.textContent)`);
    await page.fill(input, 'alpha'); await page.key('Enter');
    same(await tags(), ['alpha'], 'after Enter');
    await page.fill(input, 'beta, gamma'); await page.key('Enter');
    same(await tags(), ['alpha', 'beta', 'gamma'], 'several at once');
    await page.fill(input, 'beta'); await page.key('Enter');
    same(await tags(), ['alpha', 'beta', 'gamma'], 'a repeated word');
    await page.fill(input, 'delta'); await page.key(',');
    same(await tags(), ['alpha', 'beta', 'gamma', 'delta'], 'after a comma');
    assert((await page.eval(`document.querySelector(${q(input)}).value`)) === '', 'the field is not emptied after a word is added');
    await page.key('Backspace');
    same(await tags(), ['alpha', 'beta', 'gamma'], 'after Backspace in the empty field');
    await page.click(`${row('tags')} .tag button[aria-label="Remove: alpha"]`);
    same(await tags(), ['beta', 'gamma'], 'after the cross');
    await page.fill(input, 'omega');
    await page.eval(`(document.activeElement.blur(), true)`);
    await page.sleep(80);
    same(await tags(), ['beta', 'gamma', 'omega'], 'after leaving the field');
    assert((await page.eval(`document.querySelector(${q(input)}).getAttribute('aria-label')`)) === 'Tags', 'the words field is not named after its label');
  });

  await step('F3 several choices: boxes can be ticked in any order and are named as one group', async () => {
    const boxes = `${row('channels')} .checks input`;
    await clickNth(boxes, 2);
    await clickNth(boxes, 0);
    same(await page.eval(`[...document.querySelectorAll(${q(boxes)})].map((e) => e.checked)`), [true, false, true], 'the ticked boxes');
    same(await page.eval(`(() => { const g = document.querySelector(${q(`${row('channels')} .checks`)}); return [g.getAttribute('role'), g.getAttribute('aria-label')]; })()`), ['group', 'Channels'], 'the group of boxes');
  });

  await step('F4 one linked record: the menu lists the records, searching narrows it, a choice can be opened, cleared and made again', async () => {
    const target = projects[1];
    await page.click(`${row('project')} .picker-btn`);
    await page.waitFor(`document.querySelectorAll('.menu .menu-item').length === ${projects.length}`, { label: 'every project in the menu' });
    await page.fill('.menu .menu-search input', target.title);
    await page.waitFor(`(() => { const items = [...document.querySelectorAll('.menu .menu-item')]; return items.length >= 1 && items.length < ${projects.length} && items.some((e) => e.innerText.includes(${q(target.title)})); })()`, { label: 'the search narrows the menu' });
    await pick(target.title);
    assert((await page.eval(`document.querySelector(${q(`${row('project')} .picker-btn`)}).innerText`)).includes(target.title), 'the chosen project is not shown');
    assert((await count(`${row('project')} a[href="#/c/projects/${target.id}"]`)) === 1, 'no link to the chosen project');
    await page.click(`${row('project')} button[title="Clear"]`);
    assert((await page.eval(`document.querySelector(${q(`${row('project')} .picker-btn`)}).innerText`)).includes('Not chosen'), 'the choice was not cleared');
    await page.click(`${row('project')} .picker-btn`);
    await page.waitFor(`document.querySelectorAll('.menu .menu-item').length === ${projects.length}`);
    await pick(target.title);
    same(await page.eval(`(() => { const g = document.querySelector(${q(`${row('project')} .picker`)}); return [g.getAttribute('role'), g.getAttribute('aria-label')]; })()`), ['group', 'Project'], 'the picker as a group');
  });

  await step('F5 several linked records: add, the menu marks what is chosen, a second click takes it away, the cross removes', async () => {
    const [a, b] = people;
    const chosen = () => page.eval(`[...document.querySelectorAll(${q(`${row('people')} .tag`)})].map((e) => e.firstChild.textContent)`);
    const openMenu = async () => { await page.click(`${row('people')} .btn`, { text: 'Add' }); await page.waitFor(`document.querySelectorAll('.menu .menu-item').length === ${people.length}`, { label: 'every person in the menu' }); };
    await openMenu(); await pick(a.title);
    same(await chosen(), [a.title], 'after the first choice');
    await openMenu();
    same(await texts('.menu .menu-item.is-on'), [a.title], 'the mark on what is already chosen');
    await pick(b.title);
    same(await chosen(), [a.title, b.title], 'after the second choice');
    await openMenu(); await pick(a.title);
    same(await chosen(), [b.title], 'a second click on a chosen record');
    await openMenu(); await pick(a.title);
    same(await chosen(), [b.title, a.title], 'the order of choosing');
    await page.click(`${row('people')} .tag button[aria-label=${q(`Remove: ${b.title}`)}]`);
    same(await chosen(), [a.title], 'after the cross');
    await openMenu(); await pick(b.title);
    same(await chosen(), [a.title, b.title], 'the final choice');
  });

  await step('F6 a row with a condition is hidden until its condition holds, and keeps its text while hidden', async () => {
    const hidden = () => page.eval(`document.querySelector(${q(row('featuredNote'))}).hidden`);
    assert(await hidden(), 'the conditional row is shown before its condition holds');
    await page.click(`${row('featured')} input`);
    assert(!(await hidden()), 'the conditional row stays hidden');
    await page.fill(`${row('featuredNote')} input`, 'short');
    await page.click(`${row('featured')} input`);
    assert(await hidden(), 'the conditional row is still shown');
    await page.click(`${row('featured')} input`);
    assert((await page.eval(`document.querySelector(${q(`${row('featuredNote')} input`)}).value`)) === 'short', 'the text of the hidden row was lost');
  });

  await step('F7 blocks: a kind is chosen on adding, the new block takes the cursor, blocks move, fold and go', async () => {
    await tab('Parts');
    const kinds = () => page.eval(`[...document.querySelectorAll(${q(`${row('sections')} .item .item-type`)})].map((e) => e.textContent)`); // drawn in capitals by the style sheet
    const add = async (kind) => { await page.click(`${row('sections')} .btn`, { text: 'Add a block' }); await page.waitFor(`document.querySelectorAll('.menu .menu-item').length === 2`, { label: 'the kinds of block' }); same(await menuItems(), ['Quote', 'Figure'], 'the kinds offered'); await pick(kind); };
    await add('Quote');
    same(await kinds(), ['Quote'], 'after the first block');
    await page.waitFor(`!!document.activeElement.closest(${q(`${row('sections')} .item`)})`, { label: 'the cursor in the new block' });
    await page.fill(`${row('sections')} .item [data-path$=".author"] input`, 'Anon');
    await add('Figure');
    same(await kinds(), ['Quote', 'Figure'], 'after the second block');
    await page.fill(`${row('sections')} .item [data-path$=".value"] input`, '42');
    await page.fill(`${row('sections')} .item [data-path$=".caption"] input`, 'Answer');
    same(await page.eval(`[...document.querySelectorAll(${q(`${row('sections')} .item`)})].map((it) => [it.querySelector('button[title="Move up"]').disabled, it.querySelector('button[title="Move down"]').disabled])`), [[true, false], [false, true]], 'which way each block can move');
    await clickNth(`${row('sections')} .item button[title="Move up"]`, 1);
    same(await kinds(), ['Figure', 'Quote'], 'after moving the second block up');
    await clickNth(`${row('sections')} .item .chev`, 0);
    same(await page.eval(`(() => { const it = document.querySelector(${q(`${row('sections')} .item`)}); return [it.classList.contains('is-closed'), it.querySelector('.chev').getAttribute('aria-expanded'), it.querySelector('.item-head b').innerText]; })()`), [true, 'false', '42'], 'the folded block');
    await clickNth(`${row('sections')} .item .chev`, 0);
    assert(!(await page.eval(`document.querySelector(${q(`${row('sections')} .item`)}).classList.contains('is-closed')`)), 'the block did not unfold');
    await add('Quote');
    same(await kinds(), ['Figure', 'Quote', 'Quote'], 'after a third block');
    await clickNth(`${row('sections')} .item button[title="Remove"]`, 2);
    same(await kinds(), ['Figure', 'Quote'], 'after removing the third block');
  });

  await step('F8 a list with a limit: the count is shown, adding stops at the limit and comes back after a removal', async () => {
    const adder = `${row('steps')} > div > .btn`;
    const counter = () => page.eval(`document.querySelector(${q(`${row('steps')} > .field-label .count`)}).innerText`);
    for (let i = 0; i < 4; i++) await page.click(adder, { text: 'Add' });
    assert((await counter()) === '4/4', `the count reads ${await counter()}`);
    assert((await count(adder)) === 0, 'adding is still offered at the limit');
    await clickNth(`${row('steps')} .item button[title="Remove"]`, 3);
    assert((await counter()) === '3/4' && (await count(adder)) === 1, 'adding did not come back after a removal');
    stepIds = await page.eval(`[...document.querySelectorAll(${q(`${row('steps')} .item`)})].map((e) => e.dataset.item)`);
    await page.fill(`${row(`steps.#${stepIds[0]}.title`)} input`, 'First step');
    await page.fill(`${row(`steps.#${stepIds[1]}.title`)} input`, 'Second step');
    await page.fill(`${row(`steps.#${stepIds[1]}.url`)} input`, 'https://example.org/second');
    await shot('f8-parts');
  });

  await step('F9 a draft saves with everything in it and comes back the same after a reload', async () => {
    await noToasts();
    await page.click('.edit-bar .btn', { text: 'Save' });
    await toastText();
    await page.waitFor(`/^#\\/c\\/lab\\/lb_?[\\w-]+$/.test(location.hash) || /^#\\/c\\/lab\\/(?!new)[\\w-]+$/.test(location.hash)`, { label: 'the address of the new record' });
    id = (await page.eval(`location.hash`)).split('/').pop();
    const { data } = await record(id);
    same(data.tags, ['beta', 'gamma', 'omega'], 'stored words');
    same(data.channels, ['web', 'social'], 'stored choices (in the order of the options)');
    same([data.project, data.people], [projects[1].id, [people[0].id, people[1].id]], 'stored links');
    same([data.featured, data.featuredNote], [true, 'short'], 'stored condition and its text');
    same(data.sections.map((s) => [s.blockType, s.value ?? null, s.caption?.en ?? null, s.author ?? null]), [['figure', 42, 'Answer', null], ['quote', null, null, 'Anon']], 'stored blocks');
    same(data.steps.map((s) => [s.id, s.title, s.url]), [[stepIds[0], 'First step', null], [stepIds[1], 'Second step', 'https://example.org/second'], [stepIds[2], '', null]], 'stored list');

    await openEditor(id);
    same(await page.eval(`[...document.querySelectorAll(${q(`${row('tags')} .tag`)})].map((e) => e.firstChild.textContent)`), ['beta', 'gamma', 'omega'], 'words after a reload');
    same(await page.eval(`[...document.querySelectorAll(${q(`${row('channels')} .checks input`)})].map((e) => e.checked)`), [true, false, true], 'choices after a reload');
    assert((await page.eval(`document.querySelector(${q(`${row('project')} .picker-btn`)}).innerText`)).includes(projects[1].title), 'the linked project is shown by its id, not by its name');
    same(await page.eval(`[...document.querySelectorAll(${q(`${row('people')} .tag`)})].map((e) => e.firstChild.textContent)`), [people[0].title, people[1].title], 'linked people after a reload');
    await tab('Parts');
    same(await page.eval(`[...document.querySelectorAll(${q(`${row('steps')} .item`)})].map((e) => e.classList.contains('is-closed'))`), [true, true, true], 'a list of more than two items starts folded');
    same(await texts(`${row('steps')} .item .item-head b`), ['First step', 'Second step', 'Untitled'], 'the names of the folded items');
    same(await page.eval(`[...document.querySelectorAll(${q(`${row('sections')} .item`)})].map((e) => e.classList.contains('is-closed'))`), [false, false], 'a list of two items starts unfolded');
  });

  await step('F10 a refusal on a hidden row brings that row into view with its message', async () => {
    await tab('Main');
    await page.fill(`${row('featuredNote')} input`, 'much longer than ten');
    assert((await page.eval(`document.querySelector(${q(`${row('featuredNote')} .count`)}).className`)).includes('is-over'), 'the count does not warn about a text over its limit');
    await page.click(`${row('featured')} input`);
    assert(await page.eval(`document.querySelector(${q(row('featuredNote'))}).hidden`), 'the row is not hidden');
    await tab('Parts');
    await publishClick();
    await page.waitFor(`!!document.querySelector('.notice-box.is-bad')`, { label: 'the list of problems' });
    same(await texts('.notice-box.is-bad li'), ['Featured note: Too long (maximum 10)'], 'the problems listed');
    await page.waitFor(`document.querySelector('.tabs .tab.is-on')?.innerText.includes('Main')`, { label: 'the tab of the first problem' });
    assert(!(await page.eval(`document.querySelector(${q(row('featuredNote'))}).hidden`)), 'the row with the problem stays hidden');
    await page.waitFor(`document.activeElement?.closest('[data-path]')?.dataset.path === 'featuredNote'`, { label: 'the cursor in the field with the problem' });
    same(await page.eval(`(() => { const r = document.querySelector(${q(row('featuredNote'))}); const i = r.querySelector('input'); return [r.classList.contains('has-error'), i.getAttribute('aria-invalid'), r.querySelector('.field-error')?.innerText || '']; })()`), [true, 'true', 'Too long (maximum 10)'], 'the row with the problem');
    same(await texts('.tabs .tab .tab-err'), ['1'], 'the count of problems on the tabs');
    await page.fill(`${row('featuredNote')} input`, 'brief');
    assert(!(await page.eval(`document.querySelector(${q(row('featuredNote'))}).classList.contains('has-error')`)), 'the message stays after the field was corrected');
    same(await texts('.tabs .tab .tab-err'), [], 'the count of problems after the correction');
    page.problems.length = 0; // the refused request is logged by the browser as a 422
  });

  await step('F11 a refused publish puts each message on its row: in a block and in a folded item, which unfolds', async () => {
    await publishClick();
    await page.waitFor(`document.querySelectorAll('.notice-box.is-bad li').length === 2`, { label: 'two problems listed' });
    same(await texts('.notice-box.is-bad li'), ['Sections / Text: This field is required', 'Steps / Title: This field is required'], 'the problems listed');
    same((await record(id)).data.featuredNote, 'brief', 'the corrected text was stored before the publish was refused');
    await page.waitFor(`document.querySelector('.tabs .tab.is-on')?.innerText.includes('Parts')`, { label: 'the tab of the first problem' });
    same(await page.eval(`[...document.querySelectorAll('.tabs .tab')].map((e) => e.querySelector('.tab-err')?.innerText || '')`), ['', '2'], 'the count of problems on the tabs');
    await page.waitFor(`(document.activeElement?.closest('[data-path]')?.dataset.path || '').endsWith('.text')`, { label: 'the cursor in the block with the problem' });
    assert((await focusedRow()).startsWith('sections.#'), `the cursor is in ${await focusedRow()}`);

    const third = `steps.#${stepIds[2]}.title`;
    assert(await page.eval(`document.querySelector(${q(`[data-item="${stepIds[2]}"]`)}).classList.contains('is-closed')`), 'the third item is already unfolded');
    await page.click('.notice-box.is-bad li button', { text: 'Steps' });
    await page.waitFor(`!document.querySelector(${q(`[data-item="${stepIds[2]}"]`)}).classList.contains('is-closed')`, { label: 'the folded item unfolds' });
    await page.waitFor(`document.activeElement?.closest('[data-path]')?.dataset.path === ${q(third)}`, { label: 'the cursor in the field of the folded item' });
    same(await page.eval(`(() => { const r = document.querySelector(${q(row(third))}); return [r.classList.contains('has-error'), r.querySelector('input').getAttribute('aria-invalid'), r.querySelector('.field-error')?.innerText || '']; })()`), [true, 'true', 'This field is required'], 'the row inside the item');
    same(await page.eval(`[...document.querySelectorAll(${q(`${row('steps')} .item`)})].map((e) => e.classList.contains('is-closed'))`), [true, true, false], 'only the item with the problem unfolds');
    await shot('f11-errors');
    await page.fill(`${row(third)} input`, 'Third step');
    same(await page.eval(`[...document.querySelectorAll('.tabs .tab')].map((e) => e.querySelector('.tab-err')?.innerText || '')`), ['', '1'], 'the count after one correction');
    await page.click('.notice-box.is-bad li button', { text: 'Sections' });
    await page.waitFor(`(document.activeElement?.closest('[data-path]')?.dataset.path || '').endsWith('.text')`, { label: 'the cursor back in the block' });
    await page.fill(`${row('sections')} .item [data-path$=".text"] textarea`, 'Measured twice.');
    await publishClick();
    await page.waitFor(`document.querySelector('.edit-bar .pill')?.innerText.includes('Published') || !!document.querySelector('.notice-box.is-bad')`, { label: 'published, or a list of problems' });
    assert((await count('.notice-box.is-bad')) === 0, `publish refused: ${await texts('.notice-box.is-bad li')}`);
    const doc = await record(id);
    same([doc.status, doc.data.steps[2].title, doc.data.sections[1].text], ['published', 'Third step', 'Measured twice.'], 'the published record');
    page.problems.length = 0; // the refused request is logged by the browser as a 422
  });

  await step('F12 an address can name the field to start at, also inside a folded item on another tab', async () => {
    const target = `steps.#${stepIds[2]}.url`;
    await openEditor(id, `?focus=${encodeURIComponent(target)}`);
    await page.waitFor(`document.querySelector('.tabs .tab.is-on')?.innerText.includes('Parts')`, { label: 'the tab of the named field' });
    await page.waitFor(`document.activeElement?.closest('[data-path]')?.dataset.path === ${q(target)}`, { label: 'the cursor in the named field' });
    same(await page.eval(`[...document.querySelectorAll(${q(`${row('steps')} .item`)})].map((e) => e.classList.contains('is-closed'))`), [true, true, false], 'only the named item unfolds');
    await page.fill(`${row(target)} input`, 'not a link');
    await noToasts();
    await page.click('.edit-bar .btn', { text: 'Save' });
    await page.waitFor(`!!document.querySelector('.notice-box.is-bad')`, { label: 'the refusal' });
    same(await texts('.notice-box.is-bad li'), ['Steps / Link: A link must start with https://'], 'a link that is not one');
    await page.fill(`${row(target)} input`, 'https://example.org/third');
    await noToasts();
    await page.click('.edit-bar .btn', { text: 'Save' });
    await toastText();
    same((await record(id)).data.steps[2].url, 'https://example.org/third', 'the corrected link');
    page.problems.length = 0; // the refused request is logged by the browser as a 422
  });

  await step('F13 text that looks like markup stays text: in a name, a word and the list', async () => {
    await tab('Main');
    await page.fill(`${row('name')} input`, HOSTILE);
    await page.fill(`${row('tags')} input`, HOSTILE_TAG); await page.key('Enter');
    await noToasts();
    await page.click('.edit-bar .btn', { text: 'Save' });
    await toastText();
    assert((await page.eval(`document.querySelector('.edit-title').innerText`)) === HOSTILE, 'the name is not shown as typed');
    same((await page.eval(`[...document.querySelectorAll(${q(`${row('tags')} .tag`)})].map((e) => e.firstChild.textContent)`)).at(-1), HOSTILE_TAG, 'the word as typed');
    await hash('#/c/lab');
    await page.waitFor(`location.hash === '#/c/lab' && document.querySelectorAll('.table tbody tr').length === 1`, { label: 'the list with one record' });
    assert((await page.eval(`document.querySelector('.table tbody tr').innerText`)).includes(HOSTILE), 'the list does not show the name as typed');
    same(await page.eval(`[typeof window.__xss, document.querySelectorAll('img[src="x"]').length, document.querySelectorAll('#app script').length]`), ['undefined', 0, 0], 'markup in text was run or built');
    const stored = (await record(id)).data;
    same([stored.name, stored.tags.at(-1)], [HOSTILE, HOSTILE_TAG], 'stored exactly as typed');
  });

  await step('F14 every control has a name for screen readers, on both tabs', async () => {
    await openEditor(id);
    const check = async (where) => {
      const unlabeled = await page.eval(`[...document.querySelectorAll('.form:not([hidden]) input:not([type=hidden]), .form:not([hidden]) textarea, .form:not([hidden]) select')].filter((el) => !(el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.closest('label'))).map((el) => el.closest('[data-path]')?.dataset.path || el.outerHTML.slice(0, 80))`);
      same(unlabeled, [], `fields without a name on ${where}`);
      const nameless = await page.eval(`[...document.querySelectorAll('#app button, #app a')].filter((el) => !(el.innerText.trim() || el.getAttribute('aria-label') || el.title)).map((el) => el.outerHTML.slice(0, 90))`);
      same(nameless, [], `buttons without a name on ${where}`);
    };
    await check('Main');
    same(await page.eval(`['channels', 'project', 'people'].map((p) => { const g = document.querySelector('[data-path="' + p + '"] [role=group]'); return g ? g.getAttribute('aria-label') : null; })`), ['Channels', 'Project', 'People'], 'the groups of controls');
    await tab('Parts');
    await clickNth(`${row('steps')} .item .chev`, 0);
    await check('Parts');
    same(await page.eval(`[...document.querySelectorAll(${q(`${row('steps')} .item .chev`)})].map((e) => [e.tagName, e.getAttribute('aria-expanded'), e.getAttribute('aria-label')])`), [['BUTTON', 'true', 'First step'], ['BUTTON', 'false', 'Second step'], ['BUTTON', 'false', 'Third step']], 'the fold buttons');
  });

  await step('F15 a viewer sees every value and can change none', async () => {
    await logout();
    await login(accounts.viewer);
    await openEditor(id);
    same(await page.eval(`[...document.querySelectorAll(${q(`${row('tags')} .tag`)})].map((e) => e.firstChild.textContent)`), ['beta', 'gamma', 'omega', HOSTILE_TAG], 'the words a viewer sees');
    const state = await page.eval(`({
      tagsInput: document.querySelector(${q(`${row('tags')} input`)}).disabled,
      tagCrosses: document.querySelectorAll(${q(`${row('tags')} .tag button`)}).length,
      boxes: [...document.querySelectorAll(${q(`${row('channels')} input`)})].every((e) => e.disabled),
      picker: document.querySelector(${q(`${row('project')} .picker-btn`)}).disabled,
      clear: document.querySelectorAll(${q(`${row('project')} button[title="Clear"]`)}).length,
      peopleButtons: document.querySelectorAll(${q(`${row('people')} button`)}).length,
      switch: document.querySelector(${q(`${row('featured')} input`)}).disabled,
      texts: [...document.querySelectorAll('.form input[type=text], .form textarea, .form input[type=number]')].every((e) => e.disabled),
      save: [...document.querySelectorAll('.edit-bar .btn')].filter((b) => /Save|Publish/.test(b.innerText)).length,
    })`);
    same(state, { tagsInput: true, tagCrosses: 0, boxes: true, picker: true, clear: 0, peopleButtons: 0, switch: true, texts: true, save: 0 }, 'what a viewer may change');
    await tab('Parts');
    same(await page.eval(`[document.querySelectorAll('.form .item-head button:not(.chev)').length, [...document.querySelectorAll('.form .btn')].filter((b) => /Add/.test(b.innerText)).length]`), [0, 0], 'the list buttons a viewer has');
    await clickNth(`${row('steps')} .item .chev`, 0);
    assert(!(await page.eval(`document.querySelector(${q(`${row('steps')} .item`)}).classList.contains('is-closed')`)), 'a viewer cannot unfold an item to read it');
    // The same change sent straight to the server, with the viewer's own session and its CSRF token.
    const res = await page.eval(`fetch('/api/admin/session', { credentials: 'same-origin' }).then((r) => r.json()).then((s) => fetch('/api/admin/c/lab/${id}', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf }, body: JSON.stringify({ data: { name: 'changed by a viewer' } }) })).then((r) => r.json().then((b) => [r.status, b.error?.code || b.code || '']))`);
    assert(res[0] === 403, `the server answered ${res} to a viewer's change`);
    same((await record(id)).data.name, HOSTILE, 'the record after the refused change');
    await logout();
    page.problems.length = 0;
  });
} finally {
  await page.close();
  await new Promise((r) => setTimeout(r, 400));
  try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); } catch { /* Chrome was still writing; the folder is in the system temp directory */ }
  await app.stop();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} steps passed. Screenshots: ${shots}`);
for (const f of failed) console.log(` - ${f.name}: ${f.note}`);
process.exit(failed.length ? 1 : 0);
