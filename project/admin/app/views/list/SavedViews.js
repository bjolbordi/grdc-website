// "Views": a search with its filters and sorting, kept under a name, for oneself or for everyone.

import { createElement as h, useState } from 'react';
import { Button } from '../../ui/Button.js';
import { Modal } from '../../ui/Modal.js';
import { useOverlays } from '../../ui/Overlays.js';
import { useSession } from '../../session.js';
import { get, post, del, qs } from '../../lib/api.js';
import { t, apiErrorText } from '../../lib/i18n.js';
import { go, hashFor } from '../../lib/route.js';

function SaveViewDialog({ collection, query, onClose }) {
  const { can } = useSession();
  const { toast } = useOverlays();
  const [name, setName] = useState('');
  const [shared, setShared] = useState(false);
  const save = async () => {
    if (!name.trim()) return;
    try {
      await post('/views', { collection, name: name.trim(), query, shared });
      toast(t('saved'));
      onClose();
    } catch (err) { toast(apiErrorText(err), 'bad'); }
  };
  return h(Modal, {
    title: t('saveView'), onClose,
    actions: [h(Button, { key: 'no', onClick: onClose }, t('cancel')), h(Button, { key: 'yes', kind: 'primary', onClick: save }, t('save'))],
  }, h('div', { className: 'stack' },
    h('label', { className: 'field' }, h('div', { className: 'field-label' }, t('viewName')),
      h('input', { className: 'input', type: 'text', maxLength: 60, autoFocus: true, value: name, onChange: (e) => setName(e.target.value) })),
    can.users ? h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: shared, onChange: (e) => setShared(e.target.checked) }), t('shareView')) : null));
}

// query: the list's current search, filters and sorting, as they stand in the address (without the page).
export function SavedViews({ collection, query }) {
  const { can } = useSession();
  const { menu, toast } = useOverlays();
  const [saving, setSaving] = useState(false);

  const open = async (e) => {
    const anchor = e.currentTarget;
    let views = [];
    try { views = (await get(`/views${qs({ collection })}`)).items; } catch { /* shown as none */ }
    const items = [];
    if (!views.length) items.push({ title: t('noViews') });
    for (const v of views) items.push({ label: v.name, hint: v.shared ? t('shareView') : '', icon: 'star', onClick: () => go(hashFor(`c/${collection}`, v.query)) });
    items.push({ sep: true }, { label: t('saveView'), icon: 'save', onClick: () => setSaving(true) });
    const removable = views.filter((v) => v.mine || can.users);
    if (removable.length) {
      items.push({ sep: true }, { title: t('delete') });
      for (const v of removable) {
        items.push({ label: v.name, icon: 'trash', danger: true, onClick: async () => { try { await del(`/views/${v.id}`); toast(t('destroyed')); } catch (err) { toast(apiErrorText(err), 'bad'); } } });
      }
    }
    menu(anchor, items, { width: 240 });
  };

  return [
    h(Button, { key: 'button', icon: 'star', onClick: open }, t('views')),
    saving ? h(SaveViewDialog, { key: 'dialog', collection, query, onClose: () => setSaving(false) }) : null,
  ];
}
