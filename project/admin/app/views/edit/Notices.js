// What a person should know before editing: a note about the content, the bin, what their role
// allows, what needs attention, and whether saving changes the site at once.

import { createElement as h } from 'react';
import { Button } from '../../ui/Button.js';
import { Notice } from '../../ui/bits.js';
import { useSession } from '../../session.js';
import { t, L } from '../../lib/i18n.js';
import { fmtBytes, fmtDate } from '../../lib/format.js';

export function Notices({ ed, def, isGlobal }) {
  const { user } = useSession();
  const { doc, perms, trashed, canEdit } = ed;
  const attention = trashed ? [] : doc.attentionItems || [];
  const list = [
    def.siteNote ? h(Notice, { key: 'note' }, h('span', null, L(def.siteNote))) : null,
    trashed ? h(Notice, { key: 'bin', icon: 'trash', tone: 'warn' }, h('span', { className: 'grow' }, t('inBinNotice')),
      perms.trash ? h(Button, { small: true, icon: 'undo', onClick: ed.restore }, t('restore')) : null)
      : !canEdit ? h(Notice, { key: 'role', icon: 'lock' }, h('span', null, t('readOnlyRole')))
        : user.role === 'translator' ? h(Notice, { key: 'role', icon: 'translate' }, h('span', null, t('translatorRole', { langs: (user.locales || []).map((l) => t(l)).join(', ') || '·' }))) : null,
    attention.length ? h(Notice, { key: 'attention', icon: 'alert', tone: 'warn' }, h('span', null, h('b', null, `${t('needsAttention')}: `),
      attention.map((a) => `${t(`attn.${a.code}`)}${a.date ? ` (${fmtDate(a.date)})` : ''}`).join(' · '))) : null,
    !def.drafts && canEdit && (isGlobal || def.public) ? h(Notice, { key: 'live' }, h('span', null, t('liveOnSave'))) : null,
  ].filter(Boolean);
  return list.length ? h('div', { className: 'stack', style: { gap: '10px' } }, list) : null;
}

// The server's refusals, listed above the form. A click on one goes to its field.
export function ErrorSummary({ errors, labelOf, onFocus }) {
  if (!errors.length) return null;
  return h(Notice, { icon: 'alert', tone: 'bad', role: 'alert' }, h('div', null,
    h('b', null, t('errorsTitle', { n: errors.length })),
    h('ul', null, errors.map((e, i) => h('li', { key: i }, h('button', { type: 'button', onClick: () => onFocus(e.raw) }, `${labelOf(e.raw.path)}: ${e.text}`))))));
}

// A photo shows itself above its form.
export function MediaPreview({ def, data, altLocale }) {
  const label = (name) => L(def.fields.find((f) => f.name === name)?.label);
  return h('div', { className: 'card' }, h('div', { className: 'card-body stack' },
    h('div', { className: 'preview-img' }, h('img', { src: data.url, alt: data.alt?.[altLocale] || '' })),
    h('dl', { className: 'kv' },
      h('dt', null, label('mime')), h('dd', null, data.mime || ''),
      h('dt', null, label('size')), h('dd', null, fmtBytes(data.size)),
      data.width && data.height ? [h('dt', { key: 't' }, 'px'), h('dd', { key: 'd' }, `${data.width} × ${data.height}`)] : null,
      h('dt', null, label('url')), h('dd', { className: 'mono truncate' }, data.url))));
}
