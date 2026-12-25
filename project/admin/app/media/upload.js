// Sending photos to the server. A large photo also gets a narrower copy for phones, made here
// in the browser; nothing is sent anywhere but this server.

import { api, uploadFile, firstError } from '../lib/api.js';
import { t, errorText, apiErrorText } from '../lib/i18n.js';

// Width of the phone copy, as in the page's own phone copies.
const SMALL_WIDTH = 1140;

async function makeSmall(file, doc) {
  if (!doc.data?.width || doc.data.width < SMALL_WIDTH * 1.25 || doc.data.smallUrl) return false;
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = SMALL_WIDTH;
  canvas.height = Math.round((bitmap.height / bitmap.width) * SMALL_WIDTH);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  if (!blob) throw new Error('no blob');
  await api('POST', `/media/${doc.id}/small`, blob, { raw: true, headers: { 'Content-Type': 'image/jpeg' } });
  return true;
}

// Upload files one after another and say what happened to each: a failure is reported by the
// file's name. Returns the records of the photos that are now stored.
export async function uploadMany(files, toast) {
  toast(t('uploading', { n: files.length }));
  const done = [];
  let small = 0;
  for (const file of files) {
    try {
      const doc = await uploadFile(file);
      done.push(doc);
      if (doc.duplicate) { toast(`${t('alreadyUploaded')}: ${file.name}`, 'ok'); continue; }
      try { if (await makeSmall(file, doc)) small++; } catch { toast(t('smallFailed', { name: file.name }), 'bad', 6000); }
    } catch (err) {
      const first = firstError(err);
      toast(`${t('uploadFailed', { name: file.name })}. ${first ? errorText(first) : apiErrorText(err)}`, 'bad', 6000);
    }
  }
  if (small) toast(t('smallMade', { n: small }), 'ok');
  if (done.length) toast(t('uploaded', { n: done.length }));
  return done;
}
