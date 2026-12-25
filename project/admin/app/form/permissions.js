// Who may change what inside a form. The server decides again on saving; this only keeps people
// from typing into fields whose change would be refused.
//
// who: { user, canEdit, fullWrite, defaultLocale }

// May this person change the field (in this language, for a field kept per language)?
export function mayEdit(who, field, locale, roles) {
  if (!who.canEdit || field.readOnly) return false;
  if (roles && !roles.includes(who.user.role)) return false;
  if (who.fullWrite) return true;
  // A translator writes translations into their own languages, and nothing else.
  if (who.user.role === 'translator') {
    return !!field.localized && !!locale && locale !== who.defaultLocale && (who.user.locales || []).includes(locale);
  }
  return false;
}

// May this person add, remove and reorder the items of a list, or stamp a group?
export const mayRestructure = (who, roles) => who.canEdit && who.fullWrite && (!roles || roles.includes(who.user.role));
