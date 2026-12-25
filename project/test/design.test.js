// The design files the site serves are copies kept inside the project. These tests check that the
// project carries its own copies and that `npm run drift` notices when they and the originals part.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { config } from '../src/config.js';
import crypto from 'node:crypto';
import { applyEdits, compareCopies } from '../src/seed/extract.js';

const EXTRACT = path.join(config.root, 'src', 'seed', 'extract.js');
const check = (env) => spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', EXTRACT, '--check'], { encoding: 'utf8', env: { ...process.env, ...env } });

test('the stylesheet and photos the site serves are inside the project', { skip: Boolean(process.env.GRDC_DESIGN_DIR) }, () => {
  assert.equal(path.relative(config.root, config.designDir), path.join('web', 'design'));
  assert.ok(fs.existsSync(path.join(config.designDir, 'style.css')));
});

test('changed, missing and extra copies are each reported', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grdc-design-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  put('from/style.css', 'a'); put('to/style.css', 'b');
  put('from/photos/same.jpg', '1'); put('to/photos/same.jpg', '1');
  put('from/photos/new.jpg', '2');
  put('to/mobile/old.jpg', '3');
  put('from/photos/.DS_Store', 'x');
  assert.deepEqual(compareCopies(path.join(dir, 'from'), path.join(dir, 'to')), {
    same: ['photos/same.jpg'], changed: ['style.css'], missing: ['photos/new.jpg'], extra: ['mobile/old.jpg'],
  });
});

test('without the hand-built page, drift says so instead of failing or claiming that nothing changed', (t) => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'grdc-empty-'));
  t.after(() => fs.rmSync(empty, { recursive: true, force: true }));
  const out = check({ GRDC_ORIGINAL_DIR: empty });
  assert.equal(out.status, 3, out.stderr);
  assert.match(out.stdout, /nothing to compare with/);
});

test('only the recorded texts and entries are edited; anything else is left to be reported', () => {
  const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const gone = ['1999', 'X'];
  const edits = { files: { 'content.js': { delivered: 'd', kept: 'k' } }, removedRecords: [sha(JSON.stringify(gone))], texts: { [sha('long')]: 'short' } };
  const tree = { files: { 'content.js': 'd' }, copy: { a: ['long', 'long and new'] }, records: [['1998', 'X'], gone] };
  assert.deepEqual(applyEdits(tree, edits), { texts: [['long', 'short']], records: [1] });
  assert.deepEqual(tree, { files: { 'content.js': 'k' }, copy: { a: ['short', 'long and new'] }, records: [['1998', 'X']] });
  const other = { files: { 'content.js': 'changed' }, copy: { a: ['longer'] }, records: [['1999', 'Y']] };
  assert.deepEqual(applyEdits(other, edits), { texts: [], records: [] });
  assert.equal(other.files['content.js'], 'changed');
});

test('mobile.css and the later corrections in premium.css cannot reach a desktop window', () => {
  const read = (f) => fs.readFileSync(path.join(config.root, 'web/app', f), 'utf8');
  const premium = read('premium.css');
  for (const css of [read('mobile.css'), premium.slice(premium.indexOf('/* Phones and tablets: corrections'))]) {
    let depth = 0, head = '';
    const heads = [];
    for (const c of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
      if (c === '{') { if (!depth++) heads.push(head.trim()); head = ''; } else if (c === '}') { depth--; head = ''; } else head += c;
    }
    assert.ok(heads.length >= 3);
    for (const h of heads) assert.ok(/^@media/.test(h) && Number(/max-width:(\d+)px/.exec(h)?.[1]) <= 1100, h);
  }
});
