// The bar above the editor: where the record belongs, its name and state, Save, Publish and
// the menu of everything else that can be done with it.

import { createElement as h } from 'react';
import { Icon } from '../../ui/Icon.js';
import { Button } from '../../ui/Button.js';
import { useOverlays } from '../../ui/Overlays.js';
import { t, L } from '../../lib/i18n.js';
import { fmtDate } from '../../lib/format.js';
import { StatusPill } from '../../content/status.js';

function StatePills({ ed, def }) {
  const { doc, dirty, isNew, trashed } = ed;
  const state = trashed ? h('span', { className: 'pill pill-bad' }, t('bin'))
    : dirty ? h('span', { className: 'pill pill-warn' }, t('unsaved'))
      : isNew ? null
        : def.drafts ? h(StatusPill, { item: doc, def })
          : doc.updatedAt ? h('span', { className: 'pill pill-ok' }, t('status.saved')) : null;
  return h('span', { className: 'row' }, state,
    doc.publishAt && !trashed ? h('span', { className: 'pill pill-info' }, `${t('status.scheduled')}: ${fmtDate(doc.publishAt, true)}`) : null);
}

// What the "more" menu offers for this record and this person.
function moreItems({ ed, def, isGlobal, collection, onOpen }) {
  const { doc, perms, trashed } = ed;
  if (trashed) {
    return [
      perms.trash ? { label: t('restore'), icon: 'undo', onClick: ed.restore } : null,
      perms.destroy ? { label: t('destroy'), icon: 'trash', danger: true, onClick: ed.destroy } : null,
    ].filter(Boolean);
  }
  const items = [];
  if (def.drafts && perms.publish) items.push({ label: t('schedule'), icon: 'calendar', on: !!doc.publishAt, onClick: () => onOpen('schedule') });
  if (def.drafts && perms.publish && doc.status === 'published') items.push({ label: t('unpublish'), icon: 'eye', onClick: ed.unpublish });
  if (!isGlobal && perms.create && collection !== 'media') items.push({ label: t('duplicate'), icon: 'copy', onClick: ed.duplicate });
  if (items.length) items.push({ sep: true });
  items.push({ label: t('versions'), icon: 'history', onClick: () => onOpen('versions') });
  if (!isGlobal) items.push({ label: t('history'), icon: 'clock', onClick: () => onOpen('history') });
  if (!isGlobal && perms.trash) items.push({ sep: true }, { label: t('toBin'), icon: 'trash', danger: true, onClick: ed.trash });
  return items;
}

// onOpen('schedule' | 'versions' | 'history') opens the dialog of that name.
export function EditBar({ ed, def, isGlobal, collection, title, onOpen }) {
  const { menu } = useOverlays();
  const { doc, dirty, isNew, perms, trashed, canEdit } = ed;
  const pills = h(StatePills, { ed, def });
  const unpublishedWork = dirty || isNew || doc.status !== 'published' || doc.dirty;
  return h('div', { className: 'edit-bar' },
    h('div', { className: 'grow', style: { minWidth: '220px' } },
      isGlobal ? null : h('div', { className: 'crumbs' }, h('a', { href: trashed ? `${ed.listHash}?trashed=1` : ed.listHash }, L(def.label)), h(Icon, { name: 'chevRight', size: 13 }), pills),
      h('div', { className: 'row' }, h('h1', { className: 'edit-title truncate' }, title), isGlobal ? pills : null)),
    canEdit ? h(Button, { kind: def.drafts ? '' : 'primary', icon: 'save', disabled: !dirty && !isNew, onClick: () => ed.save() }, t('save')) : null,
    def.drafts && perms.publish && !trashed
      ? h(Button, { kind: 'primary', icon: 'check', disabled: !unpublishedWork, onClick: ed.publish }, doc.status === 'published' ? t('publishChanges') : t('publish')) : null,
    isNew ? null : h(Button, { icon: 'dots', title: t('more'), onClick: (e) => menu(e.currentTarget, moreItems({ ed, def, isGlobal, collection, onOpen }), { width: 240 }) }));
}
