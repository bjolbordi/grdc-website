// Start the backend: database, content service, HTTP server, and a small timer
// that publishes scheduled records and refreshes date-dependent flags.

import { config } from '../config.js';
import { openDb } from '../db/db.js';
import { Content } from './content.js';
import { Auth } from './auth.js';
import { Public } from './public.js';
import { App } from './http.js';
import { registerAdmin } from './admin.js';
import { registerAdminPage } from './admin-page.js';
import { registerSite } from './site.js';
import { buildVendor } from './modules.js';

// `prepare(db)` runs on the opened database before anything reads it (used to fill a throw-away copy).
export async function start(cfg = config, file = undefined, { prepare = null } = {}) {
  const db = openDb(file, cfg);
  if (prepare) prepare(db);
  const content = new Content(db, cfg);
  const auth = new Auth(db, cfg, content);
  const pub = new Public(content, cfg);
  const app = new App({ cfg, db, content, auth, pub });
  // React is prepared for the browser once and serves both the admin and the public page.
  const vendor = buildVendor();
  registerAdmin(app);
  app.registerStatic();
  registerAdminPage(app, vendor);
  registerSite(app, vendor);

  // "Needs attention" depends on today's date, so it is recomputed at start and when the day changes.
  let day = content.today();
  content.reindex();
  const tick = () => {
    try {
      content.publishDue();
      auth.sweep();
      if (content.today() !== day) {
        day = content.today();
        content.reindex();
        content.bumpRevision();
      }
    } catch (err) {
      console.error('[timer]', err);
    }
  };
  const timer = setInterval(tick, 60000);
  timer.unref();

  const address = await app.listen();
  const stop = async () => {
    clearInterval(timer);
    await app.close();
    db.close();
  };
  return { app, db, content, auth, pub, address, stop, tick };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const running = await start();
  const { address, port } = running.address;
  console.log(`GRDC listening on http://${address}:${port}`);
  console.log(`  site        http://${address}:${port}/`);
  console.log(`  admin       http://${address}:${port}/admin/`);
  console.log(`  React ${running.app.assets.react} (${running.app.assets.build} build), database ${config.dataDir}/grdc.sqlite`);
  if (config.publicPreview) console.log('  PREVIEW MODE: the site also shows unpublished drafts. Never use on a public address.');
  if (running.auth.userCount() === 0) console.log('  No staff account yet: open the admin to create the owner account.');
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => { running.stop().then(() => process.exit(0)); });
  }
}
