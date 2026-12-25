// What every row of a form needs to know. SchemaForm gives it once; rows read it with useForm().
//
//   who          { user, canEdit, fullWrite, defaultLocale }: see permissions.js
//   view         { locale, compare }: the language shown, and the one shown beside the first
//   refs/onRefs  what is known about the records and photos the form points to
//   translation  the stored state of each translation, by language
//   today        today's date on the site's clock (for "verified today")
//   slug         { prefix, suggestion } for the address field
//   errorFor(path)            the message on a row, or null
//   revealed                  rows shown although their condition hides them (an error is on them)
//   isOpen(id, byDefault), toggleItem(id, open), openItem(id): which list items are unfolded

import { createContext, useContext } from 'react';

export const FormContext = createContext(null);
export const useForm = () => useContext(FormContext);
