// A record (or several) from another collection, chosen from a searchable menu.
// refs: what the form knows about the records it points to ({ id: { title } }); onRefs adds to it.
// a11y: the name and description of the whole control (it is a group of buttons).

import { createElement as h } from 'react';
import { Icon } from '../ui/Icon.js';
import { Button, LinkButton } from '../ui/Button.js';
import { useOverlays } from '../ui/Overlays.js';
import { useSession } from '../session.js';
import { get, qs } from '../lib/api.js';
import { t, lang } from '../lib/i18n.js';

export function RelationPicker({ collection, value, many = false, disabled = false, a11y = null, refs, onRefs, onChange }) {
  const { schema } = useSession();
  const { menu } = useOverlays();
  const def = schema.collections[collection];
  const ids = many ? value || [] : value ? [value] : [];
  const titleOf = (id) => refs[id]?.title || id;
  const set = (next) => onChange(many ? next : next[0] || null);

  const search = async (q) => {
    const res = await get(`/c/${collection}${qs({ q, limit: 40, sort: 'title', locale: lang() })}`);
    return res.items.map((it) => ({
      label: it.title || t('untitled'), on: ids.includes(it.id),
      onClick: () => {
        onRefs({ [it.id]: { title: it.title, collection } });
        set(many ? (ids.includes(it.id) ? ids.filter((x) => x !== it.id) : [...ids, it.id]) : [it.id]);
      },
    }));
  };
  const open = async (e) => { const anchor = e.currentTarget; menu(anchor, await search(''), { search, width: 260 }); };

  if (many) {
    return h('div', { className: 'picker', ...a11y },
      ids.map((id) => h('span', { className: 'tag', key: id }, titleOf(id),
        disabled ? null : h('button', { type: 'button', 'aria-label': `${t('remove')}: ${titleOf(id)}`, onClick: () => set(ids.filter((x) => x !== id)) }, h(Icon, { name: 'x', size: 13 })))),
      disabled ? (ids.length ? null : h('span', { className: 'muted' }, t('notChosen'))) : h(Button, { small: true, icon: 'plus', onClick: open }, t('add')));
  }
  return h('div', { className: 'picker', ...a11y },
    h('button', { className: 'picker-btn', type: 'button', disabled, onClick: open },
      h(Icon, { name: def?.icon || 'file', size: 16 }), h('span', { className: 'truncate' }, ids[0] ? titleOf(ids[0]) : h('span', { className: 'muted' }, t('notChosen'))), h(Icon, { name: 'chevDown', size: 15 })),
    ids[0] && !disabled ? h(Button, { kind: 'ghost', icon: 'x', small: true, title: t('clear'), onClick: () => set([]) }) : null,
    ids[0] ? h(LinkButton, { kind: 'ghost', small: true, icon: 'external', href: `#/c/${collection}/${ids[0]}`, title: t('open'), 'aria-label': t('open') }) : null);
}
