import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Everything here is local configuration. No secrets live in this file:
// the only secrets (password hashes, session tokens) are created at run time
// inside the data directory, which is not committed.
export const config = {
  root,
  host: process.env.GRDC_HOST || '127.0.0.1',
  port: Number(process.env.GRDC_PORT || 3411),
  dataDir: process.env.GRDC_DATA_DIR || path.join(root, 'data'),
  // The design files of the public site that are not React code: style.css, photos/ and mobile/.
  // They are exact copies of the visual work's own files; `npm run drift` compares the two.
  designDir: process.env.GRDC_DESIGN_DIR || path.join(root, 'web', 'design'),
  // The visual work itself: the hand-built page the copies and the starting texts came from. Only read,
  // and only by `npm run drift` and the parity test. The site runs without it.
  // On the machine where it was made it lies next to this project; the repository keeps it in original/.
  originalDir: process.env.GRDC_ORIGINAL_DIR || (fs.existsSync(path.resolve(root, '..', 'content.js')) ? path.resolve(root, '..') : path.resolve(root, '..', 'original')),
  // The public look: 'original' is the design as delivered, 'premium' adds web/app/premium.css over it.
  design: process.env.GRDC_DESIGN === 'premium' ? 'premium' : 'original',
  // Public address of the site, used for canonical URLs, hreflang and the sitemap.
  // The production address is the client's decision; until it is set here the site tells search engines to stay out.
  siteUrl: (process.env.GRDC_SITE_URL || 'http://127.0.0.1:3411').replace(/\/+$/, ''),
  // Development aid: the public pages then also show unpublished drafts. Never switch on in production.
  publicPreview: process.env.GRDC_PUBLIC_PREVIEW === '1',
  // Set when the site is served over HTTPS, so the session cookie is sent only over HTTPS.
  secureCookies: process.env.GRDC_SECURE_COOKIES === '1',
  // Set only behind a reverse proxy that overwrites X-Forwarded-For.
  trustProxy: process.env.GRDC_TRUST_PROXY === '1',
  // The first language is the one the texts are written in; the others are translations of it.
  locales: ['en', 'ka'],
  defaultLocale: 'en',
  timezone: 'Asia/Tbilisi',
  sessionHours: 12,
  maxLoginAttempts: 5,
  lockMinutes: 10,
  minPasswordLength: 10,
  versionsPerDoc: 50,
  maxJsonBytes: 1024 * 1024,
  maxUploadBytes: 12 * 1024 * 1024,
  maxImagePixels: 60 * 1000 * 1000,
};

export const ROLES = ['owner', 'admin', 'editor', 'translator', 'viewer'];
