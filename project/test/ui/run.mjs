// Run the browser tests one after another (they need Chrome) and say plainly which passed.
//
//   npm run test:ui                 the public page, the admin, the admin's form engine, and the comparison with the hand-built page
//   npm run test:ui -- site admin   only the ones named
//
// Each script starts its own throw-away copy of the application and its own Chrome profile in a
// temporary folder, and removes both when it ends.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ALL = { site: 'site-ui.mjs', admin: 'admin-ui.mjs', form: 'form-ui.mjs', parity: 'parity.mjs' };
const asked = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const unknown = asked.filter((a) => !ALL[a]);
if (unknown.length) { console.error(`Unknown: ${unknown.join(', ')}. Choose from: ${Object.keys(ALL).join(', ')}.`); process.exit(2); }
const names = asked.length ? asked : Object.keys(ALL);

const outcome = [];
for (const name of names) {
  console.log(`\n=== ${name} (${ALL[name]}) ===`);
  const started = Date.now();
  const code = await new Promise((resolve) => {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(here, ALL[name])], { stdio: 'inherit' });
    child.on('close', resolve);
  });
  outcome.push({ name, code, seconds: Math.round((Date.now() - started) / 1000) });
}
console.log('\n=== browser tests ===');
for (const o of outcome) console.log(`${o.code === 0 ? 'passed' : o.code === 3 ? 'NOT RUN' : 'FAILED'}  ${o.name} (${o.seconds} s)`);
process.exitCode = outcome.some((o) => o.code !== 0) ? 1 : 0;
