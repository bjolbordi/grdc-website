// One editor page for every collection and every global: the form, the language bar, what
// stands between the record and the site, translation state, the search-result preview,
// versions and history.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { slugify } from '/shared/translit.js';
import { Skeleton } from '../../ui/bits.js';
import { useSession } from '../../session.js';
import { useShortcut, useTitle } from '../../hooks.js';
import { t, L, lang } from '../../lib/i18n.js';
import { todayIn } from '../../lib/format.js';
import { cx } from '../../lib/util.js';
import { hasLocalized, labelFor, titleOf } from '../../content/model.js';
import { SchemaForm } from '../../form/SchemaForm.js';
import { ViewError, notFound } from '../ViewError.js';
import { useEditor } from './useEditor.js';
import { EditBar } from './EditBar.js';
import { LangBar, startingView } from './LangBar.js';
import { ErrorSummary, MediaPreview, Notices } from './Notices.js';
import { CheckPanel, StatusPanel, UsagePanel, WarningsPanel } from './StatusPanel.js';
import { TranslationPanel } from './TranslationPanel.js';
import { SeoPanels } from './SeoPanels.js';
import { HistoryDrawer, ProblemDialog, ScheduleDialog, VersionsDrawer } from './dialogs.js';

// Collections whose records say where they are used.
const SHOW_USAGE = new Set(['media']);

function Editor({ isGlobal, collection, id, query, def }) {
  const { user, schema, config } = useSession();
  const { locales, defaultLocale: first } = config;
  const others = locales.filter((l) => l !== first);
  const formRef = useRef(null);
  const [view, setView] = useState(() => startingView(query, user, locales, first));
  const [open, setOpen] = useState(null); // 'schedule' | 'versions' | 'history'

  // Go to the field a message is about, in the language it is about.
  const focusIssue = (e) => {
    if (e.locale && e.locale !== first && view.compare !== e.locale && view.locale !== e.locale) setView({ locale: e.locale, compare: e.locale });
    formRef.current?.focusPath(e.path);
  };
  const ed = useEditor({ isGlobal, collection, id, def, onFirstError: focusIssue });
  const { doc, data, isNew, trashed, canEdit, perms } = ed;

  const name = isGlobal ? L(def.label) : titleOf(data?.[def.titleField], lang(), first) || (isNew ? t('newItem', { name: L(def.singular).toLowerCase() }) : t('untitled'));
  useTitle(doc ? name : '');
  useShortcut('s', () => { if (canEdit && (ed.dirty || isNew)) ed.save(); });
  // An address may name the field to start at ("?focus=verification.verified").
  useEffect(() => {
    if (ed.loading || !query.focus) return undefined;
    const timer = setTimeout(() => formRef.current?.focusPath(query.focus), 60);
    return () => clearTimeout(timer);
  }, [ed.loading]);

  if (ed.loadError) return h(ViewError, { error: ed.loadError });
  if (!doc) return h('div', { className: 'card' }, h(Skeleton, { rows: 10 }));

  const route = isGlobal ? null : schema.routes[collection] || null;
  const localized = hasLocalized(def.fields) && locales.length > 1;
  const labelOf = (path) => labelFor(def, path);
  // "name.ka" in the change log is the Georgian text of "name".
  const changedName = (path) => {
    const segs = String(path).split('.');
    const locale = locales.includes(segs[segs.length - 1]) ? segs.pop() : null;
    return `${labelOf(segs.join('.'))}${locale ? ` (${locale.toUpperCase()})` : ''}`;
  };
  const slugSource = def.slugFrom ? data[def.slugFrom] : null;
  const slug = route && def.fields.some((f) => f.type === 'slug') ? {
    prefix: route.replace('{locale}', view.compare ? first : view.locale).replace('{slug}', ''),
    suggestion: slugify(slugSource && typeof slugSource === 'object' ? slugSource.en || slugSource[first] || '' : slugSource || ''),
  } : null;
  const compare = (locale) => setView({ locale, compare: locale });
  const recordUrl = isGlobal ? ed.base : `${ed.base}/${doc.id}`;

  return [
    h(EditBar, { key: 'bar', ed, def, isGlobal, collection, title: name, onOpen: setOpen }),
    h('div', { key: 'grid', className: cx('edit-grid', isNew && 'is-wide') },
      h('div', { className: 'stack' },
        h(Notices, { ed, def, isGlobal }),
        h(ErrorSummary, { errors: ed.errors, labelOf, onFocus: focusIssue }),
        collection === 'media' && !isGlobal && data.url ? h(MediaPreview, { def, data, altLocale: first }) : null,
        h('div', { className: 'card' },
          localized ? h(LangBar, { locales, first, view, translation: doc.translation, onView: setView }) : null,
          h(SchemaForm, {
            ref: formRef, def, data, onChange: ed.change, view, refs: ed.refs, onRefs: ed.addRefs, errors: ed.errors, slug,
            who: { user, canEdit, fullWrite: !!perms.fullWrite, defaultLocale: first },
            translation: doc.translation || {}, today: todayIn(config.timezone || 'Asia/Tbilisi'), initialTab: query.tab || null,
          }))),
      isNew ? null : h('div', { className: 'edit-aside' },
        h(StatusPanel, { ed, def, route, onSchedule: () => setOpen('schedule') }),
        def.drafts && !trashed ? h(CheckPanel, { ed, labelOf, onFocus: focusIssue })
          : (doc.warnings || []).length ? h(WarningsPanel, { warnings: doc.warnings, labelOf, onFocus: focusIssue }) : null,
        localized && others.length ? h(TranslationPanel, { ed, locales: others, labelOf, onCompare: compare, onField: (locale, path) => { compare(locale); formRef.current?.focusPath(path); } }) : null,
        isGlobal && collection === 'seo' ? h(SeoPanels, { data, refs: ed.refs, locale: view.compare || view.locale }) : null,
        !isGlobal && SHOW_USAGE.has(collection) ? h(UsagePanel, { ed }) : null)),
    open === 'schedule' ? h(ScheduleDialog, { key: 'schedule', current: doc.publishAt, onSet: ed.setSchedule, onClose: () => setOpen(null) }) : null,
    open === 'versions' ? h(VersionsDrawer, { key: 'versions', url: `${recordUrl}/versions`, mayRestore: !isGlobal && canEdit && !!perms.fullWrite, onRestore: ed.restoreVersion, onClose: () => setOpen(null) }) : null,
    open === 'history' ? h(HistoryDrawer, { key: 'history', url: `${recordUrl}/history`, fieldName: changedName, onClose: () => setOpen(null) }) : null,
    ed.problem ? h(ProblemDialog, { key: 'problem', problem: ed.problem, onReload: async () => { await ed.reload(); }, onClose: ed.clearProblem }) : null,
  ];
}

export function EditView({ kind, collection, id, query }) {
  const { schema } = useSession();
  const isGlobal = kind === 'g';
  const def = isGlobal ? schema.globals[collection] : schema.collections[collection];
  if (!def) return h(ViewError, { error: notFound() });
  return h(Editor, { isGlobal, collection, id, query, def });
}
