// What can be done with the selected rows at once. The server answers per record, so the
// message says how many went through and why the first of the others did not.

import { createElement as h } from 'react';
import { Button } from '../../ui/Button.js';
import { useOverlays } from '../../ui/Overlays.js';
import { post } from '../../lib/api.js';
import { t, errorText, apiErrorText } from '../../lib/i18n.js';

export function BulkBar({ collection, ids, perms, trashed, onDone, onClear }) {
  const { toast, confirm } = useOverlays();
  if (!ids.length) return null;
  const run = (action, label, question = null, danger = false) => async () => {
    if (question && !(await confirm({ title: label, text: question, danger }))) return;
    try {
      const res = await post(`/c/${collection}/bulk`, { ids, action });
      if (res.failed.length) {
        const first = res.failed[0];
        const why = first.errors?.[0] ? errorText(first.errors[0]) : apiErrorText({ code: first.code });
        toast(`${res.ok.length} ✓ · ${res.failed.length} ✕ (${why})`, res.ok.length ? 'ok' : 'bad', 6000);
      } else toast(`${res.ok.length} ✓`);
      onDone();
    } catch (err) { toast(apiErrorText(err), 'bad'); }
  };
  return h('div', { className: 'bulkbar', role: 'region', 'aria-label': t('selected', { n: ids.length }) },
    h('b', null, t('selected', { n: ids.length })),
    trashed ? [
      perms.trash ? h(Button, { key: 'restore', icon: 'undo', onClick: run('restore', t('restore')) }, t('restore')) : null,
      perms.destroy ? h(Button, { key: 'destroy', icon: 'trash', onClick: run('destroy', t('destroy'), t('destroyText'), true) }, t('destroy')) : null,
    ] : [
      perms.publish ? h(Button, { key: 'publish', kind: 'primary', icon: 'check', onClick: run('publish', t('publish')) }, t('publish')) : null,
      perms.publish ? h(Button, { key: 'unpublish', onClick: run('unpublish', t('unpublish'), t('unpublishText')) }, t('unpublish')) : null,
      perms.trash ? h(Button, { key: 'trash', icon: 'trash', onClick: run('trash', t('toBin'), t('toBinText')) }, t('toBin')) : null,
    ],
    h(Button, { kind: 'ghost', icon: 'x', small: true, title: t('clear'), onClick: onClear }));
}
