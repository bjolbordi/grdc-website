// Who may do what. Pure functions; the server calls them on every request and
// the admin uses the same answers to hide what a person cannot do.

const WRITE_DEFAULT = ['owner', 'admin', 'editor'];
const RANK = { owner: 5, admin: 4, editor: 3, translator: 2, viewer: 1 };

export const writeRoles = (def) => def.roles?.write || WRITE_DEFAULT;

export function canRead(user) {
  return !!user && user.active !== false && RANK[user.role] > 0;
}

export function canCreate(user, def) {
  const roles = def.roles?.create || writeRoles(def);
  return canRead(user) && roles.includes(user.role);
}

// Translators may open a record for editing, limited to translatable text (see deniedChanges).
export function canUpdate(user, def) {
  if (!canRead(user)) return false;
  if (writeRoles(def).includes(user.role)) return true;
  return user.role === 'translator' && hasLocalized(def.fields);
}

export function canPublish(user, def, settings = {}) {
  if (!canRead(user) || !def.drafts) return false;
  if (user.role === 'owner' || user.role === 'admin') return writeRoles(def).includes(user.role);
  if (user.role === 'editor') return settings.editorCanPublish !== false && writeRoles(def).includes('editor');
  if (user.role === 'translator') return settings.translatorCanPublish === true;
  return false;
}

export function canTrash(user, def) {
  return canRead(user) && writeRoles(def).includes(user.role);
}

export function canDestroy(user) {
  return canRead(user) && (user.role === 'owner' || user.role === 'admin');
}

export function canViewAudit(user) {
  return canRead(user) && (user.role === 'owner' || user.role === 'admin');
}

// An owner manages everyone; an admin manages the roles below admin.
export function canManageUser(actor, targetRole) {
  if (!canRead(actor)) return false;
  if (actor.role === 'owner') return true;
  return actor.role === 'admin' && RANK[targetRole] < RANK.admin;
}

function hasLocalized(fields) {
  return fields.some((f) =>
    f.localized || (f.fields && hasLocalized(f.fields)) ||
    (f.blocks && Object.values(f.blocks).some((b) => hasLocalized(b.fields))));
}

// Given the leaves a save would change (from diffLeaves), return those the user may not change.
export function deniedChanges(user, def, changes, { defaultLocale }) {
  const denied = [];
  const fullWrite = writeRoles(def).includes(user.role);
  for (const c of changes) {
    if (c.field.readOnly) { denied.push({ path: c.path, code: 'readOnly' }); continue; }
    if (c.roles && !c.roles.includes(user.role)) { denied.push({ path: c.path, code: 'fieldForbidden' }); continue; }
    if (fullWrite) continue;
    if (user.role === 'translator') {
      const ok = !c.structural && c.field.localized && c.locale && c.locale !== defaultLocale &&
        (user.locales || []).includes(c.locale);
      if (!ok) denied.push({ path: c.path, locale: c.locale, code: 'translatorOnlyTranslations' });
      continue;
    }
    denied.push({ path: c.path, code: 'forbidden' });
  }
  return denied;
}

// What the admin needs to know to draw the right buttons.
export function permissionsFor(user, def, settings) {
  return {
    create: canCreate(user, def),
    update: canUpdate(user, def),
    publish: canPublish(user, def, settings),
    trash: canTrash(user, def),
    destroy: canDestroy(user),
    fullWrite: writeRoles(def).includes(user.role),
  };
}
