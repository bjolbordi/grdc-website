// What opens over the editor: earlier versions, the record's history, the publishing timer,
// and the two refusals that need an answer (someone else saved first; the record is in use).

import { createElement as h, useState } from 'react';
import { Icon } from '../../ui/Icon.js';
import { Button } from '../../ui/Button.js';
import { Drawer, Modal } from '../../ui/Modal.js';
import { Empty, Skeleton } from '../../ui/bits.js';
import { useOverlays } from '../../ui/Overlays.js';
import { useSession } from '../../session.js';
import { useLoad } from '../../hooks.js';
import { get } from '../../lib/api.js';
import { t, L, apiErrorText } from '../../lib/i18n.js';
import { fmtDate, relTime, toLocalInput } from '../../lib/format.js';
import { actionText } from '../../content/status.js';

const SMALL = { fontSize: '12px' };

// A list that is fetched when the drawer opens.
function LoadedList({ load, emptyText, children }) {
  const { data, error } = useLoad(load, []);
  if (error) return h(Empty, { icon: 'alert', title: apiErrorText(error) });
  if (!data) return h(Skeleton, { rows: 5 });
  if (!data.items.length) return h(Empty, { icon: 'history', title: emptyText });
  return h('ul', { className: 'activity', style: { padding: '0' } }, data.items.map(children));
}

// mayRestore: whether this person may bring an earlier version back. onRestore(versionId) does it.
export function VersionsDrawer({ url, mayRestore, onRestore, onClose }) {
  const { confirm } = useOverlays();
  const restore = async (v) => {
    if (!(await confirm({ title: t('versionRestore'), text: t('versionRestoreText'), confirm: t('versionRestore') }))) return;
    await onRestore(v.id);
    onClose();
  };
  return h(Drawer, { title: t('versions'), onClose }, h(LoadedList, { load: () => get(url), emptyText: t('noVersions') }, (v, i) => h('li', { key: v.id, style: { alignItems: 'center' } },
    h('span', { className: 'grow' }, h('b', null, t(`ver.${v.kind}`)), ` · ${v.createdBy || 'system'}`,
      h('div', { className: 'muted', style: SMALL }, `${fmtDate(v.createdAt, true)} · ${relTime(v.createdAt)}`)),
    i === 0 ? h('span', { className: 'pill pill-plain' }, t('versionCurrent'))
      : mayRestore ? h(Button, { small: true, icon: 'undo', onClick: () => restore(v) }, t('restore')) : null)));
}

// fieldName(path): the name of a changed value as people know it.
export function HistoryDrawer({ url, fieldName, onClose }) {
  return h(Drawer, { title: t('history'), onClose }, h(LoadedList, { load: () => get(url), emptyText: t('noHistory') }, (a, i) => h('li', { key: i },
    h('span', { className: 'grow' }, actionText({ userName: a.userName, action: a.action, title: '' }),
      a.detail?.changed?.length ? h('div', { className: 'muted', style: SMALL }, `${t('changedFields')}: ${[...new Set(a.detail.changed.map(fieldName))].join(', ')}`) : null,
      a.detail?.at ? h('div', { className: 'muted', style: SMALL }, fmtDate(a.detail.at, true)) : null),
    h('time', { title: fmtDate(a.at, true) }, relTime(a.at)))));
}

// current: the time already set, if any. onSet(isoTime | null) answers whether it worked.
export function ScheduleDialog({ current, onSet, onClose }) {
  const [value, setValue] = useState(current ? toLocalInput(current) : '');
  const set = async () => {
    const when = value ? new Date(value) : null;
    if (!when || Number.isNaN(when.getTime())) return;
    if (await onSet(when.toISOString())) onClose();
  };
  const cancelTimer = async () => { if (await onSet(null)) onClose(); };
  return h(Modal, {
    title: t('schedule'), onClose,
    actions: [
      h(Button, { key: 'no', onClick: onClose }, t('cancel')),
      current ? h(Button, { key: 'off', kind: 'danger', onClick: cancelTimer }, t('unschedule')) : null,
      h(Button, { key: 'yes', kind: 'primary', onClick: set }, t('schedule')),
    ],
  }, h('label', { className: 'field' }, h('div', { className: 'field-label' }, t('scheduleAt')),
    h('input', { className: 'input', type: 'datetime-local', value, min: toLocalInput(new Date().toISOString()), onChange: (e) => setValue(e.target.value) }),
    h('div', { className: 'field-help' }, t('scheduleHelp'))));
}

// problem: { kind: 'conflict', by } or { kind: 'referenced', references }.
export function ProblemDialog({ problem, onReload, onClose }) {
  const { schema } = useSession();
  if (problem.kind === 'conflict') {
    return h(Modal, {
      title: t('conflict'), onClose,
      actions: [h(Button, { key: 'stay', onClick: onClose }, t('stay')), h(Button, { key: 'reload', kind: 'primary', onClick: onReload }, t('reload'))],
    }, h('p', { className: 'muted' }, t('conflictText', { name: problem.by })));
  }
  return h(Modal, { title: t('err.referenced'), onClose, actions: [h(Button, { key: 'close', onClick: onClose }, t('close'))] },
    h('div', { className: 'stack' }, h('p', { className: 'muted' }, t('referenced')),
      h('ul', { className: 'card-list', style: { padding: '0' } }, problem.references.map((r) => h('li', { key: r.global || `${r.collection}:${r.id}` },
        h('a', { href: r.global ? `#/g/${r.global}` : `#/c/${r.collection}/${r.id}` }, h(Icon, { name: r.global ? 'gear' : schema.collections[r.collection]?.icon || 'file', size: 16 }),
          h('span', { className: 'grow truncate' }, r.title || t('untitled')), h('span', { className: 'muted' }, r.global ? '' : L(schema.collections[r.collection]?.singular))))))));
}
