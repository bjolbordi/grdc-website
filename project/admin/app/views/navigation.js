// The places of the admin, grouped as in the sidebar. Built from the content model and from
// what this person may open, so the sidebar and the quick find always agree.

import { t, L } from '../lib/i18n.js';

export function navGroups(schema) {
  const groups = schema.sidebar.map((g) => ({ key: g.key, label: L(g.label), items: [] }));
  const byKey = Object.fromEntries(groups.map((g) => [g.key, g]));
  for (const d of Object.values(schema.collections)) byKey[d.group]?.items.push({ href: `#/c/${d.slug}`, label: L(d.label), icon: d.icon, match: `c/${d.slug}` });
  for (const d of Object.values(schema.globals)) byKey[d.group]?.items.push({ href: `#/g/${d.slug}`, label: L(d.label), icon: d.icon, match: `g/${d.slug}` });
  byKey.content.items.push({ href: '#/translations', label: t('translations'), icon: 'translate', match: 'translations' });
  if (schema.permissions.strings) byKey.content.items.push({ href: '#/strings', label: t('strings'), icon: 'text', match: 'strings' });
  if (schema.permissions.users) byKey.system.items.push({ href: '#/users', label: t('users'), icon: 'users', match: 'users' });
  if (schema.permissions.audit) byKey.system.items.push({ href: '#/audit', label: t('audit'), icon: 'history', match: 'audit' });
  return groups.filter((g) => g.items.length);
}
