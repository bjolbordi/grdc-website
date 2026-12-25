// Set a staff account's password from the server's own command line:
//
//   npm run password -- name@example.com
//
// The new password is asked for twice and is not shown or written anywhere. It lifts a lock and
// signs the account out everywhere. There is no reset by e-mail: the server sends no messages.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { config } from '../config.js';
import { openDb } from './db.js';
import { Content } from '../server/content.js';
import { Auth } from '../server/auth.js';

const fail = (message) => { console.error(message); process.exit(1); };
const email = process.argv[2];
if (!email) fail('Usage: npm run password -- name@example.com');
const file = path.join(config.dataDir, 'grdc.sqlite');
if (!fs.existsSync(file)) fail(`There is no database at ${file}.`);

let muted = false;
const output = new Writable({ write(chunk, enc, done) { if (!muted) process.stdout.write(chunk, enc); done(); } });
const terminal = !!process.stdin.isTTY;
const lines = readline.createInterface({ input: process.stdin, output, terminal });
const queue = lines[Symbol.asyncIterator]();
const ask = async (label) => {
  process.stdout.write(label);
  muted = true;
  const { value = '' } = await queue.next();
  muted = false;
  process.stdout.write('\n');
  return value;
};

const password = await ask('New password: ');
const again = await ask('The same once more: ');
lines.close();
if (password !== again) fail('The two passwords differ. Nothing was changed.');

const db = openDb(file);
try {
  new Auth(db, config, new Content(db, config)).resetPassword(email, password);
  console.log('Password changed. The account is unlocked and signed out everywhere.');
} catch (err) {
  const why = err.code === 'notFound' ? 'No account has this e-mail.'
    : err.code === 'invalid' ? `The password was refused: ${err.data.errors.map((e) => e.code).join(', ')} (at least ${config.minPasswordLength} characters).` : err.message;
  console.error(why);
  process.exitCode = 1;
} finally {
  db.close();
}
