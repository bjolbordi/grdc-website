// One record (or one global) being edited: loading it, the values as typed, what the server
// refused, and everything that can be done to it. The page (EditView) only draws what this holds.
//
//   const ed = useEditor({ isGlobal, collection, id, def, onFirstError });
//   ed.doc, ed.data, ed.dirty, ed.isNew, ed.errors, ed.refs, ed.perms, ed.canEdit, ed.trashed
//   ed.change(nextData), ed.addRefs({...}), ed.save(), ed.publish(), ed.trash() ...

import { useEffect, useRef, useState } from 'react';
import { useOverlays } from '../../ui/Overlays.js';
import { useSession } from '../../session.js';
import { useAlive } from '../../hooks.js';
import { ApiError, get, post, put, firstError } from '../../lib/api.js';
import { t, errorText, apiErrorText } from '../../lib/i18n.js';
import { fmtDate } from '../../lib/format.js';
import { go, useLeaveGuard } from '../../lib/route.js';
import { blankData } from '../../content/model.js';
import { placeErrors } from '../../form/errors.js';

const NO_ERRORS = [];

export function useEditor({ isGlobal, collection, id, def, onFirstError }) {
  const { can } = useSession();
  const { toast, confirm } = useOverlays();
  const alive = useAlive();
  const base = isGlobal ? `/g/${collection}` : `/c/${collection}`;
  const listHash = `#/c/${collection}`;

  const [state, setState] = useState({ loading: true, loadError: null, doc: null, data: null, dirty: false, isNew: !isGlobal && id === 'new', refs: {}, errors: NO_ERRORS, version: 0, problem: null });
  // The same state, readable at once by an action that is in the middle of its work
  // (publishing saves first and then needs the record as the save left it).
  const now = useRef(state);
  const update = (patch) => { now.current = { ...now.current, ...patch }; if (alive.current) setState(now.current); };
  const adopt = (doc, more = {}) => update({ doc, data: doc.data, dirty: false, refs: doc.refs || {}, errors: NO_ERRORS, version: now.current.version + 1, loading: false, problem: null, ...more });
  const firstErrorRef = useRef(onFirstError);
  firstErrorRef.current = onFirstError;

  useLeaveGuard(() => now.current.dirty);

  useEffect(() => {
    if (now.current.isNew) {
      const perms = can.collections[collection];
      if (!perms.create) { update({ loading: false, loadError: new ApiError(403, { error: 'forbidden' }) }); return; }
      adopt({ id: null, data: blankData(def), status: 'draft', dirty: false, translation: {}, warnings: [], attentionItems: [], refs: {}, permissions: perms });
      return;
    }
    get(isGlobal ? base : `${base}/${id}`).then((doc) => adopt(doc), (loadError) => update({ loading: false, loadError }));
  }, []);

  const { doc, isNew } = state;
  const perms = doc?.permissions || {};
  const trashed = !!doc?.deletedAt;
  const canEdit = !!doc && !trashed && !!(isNew ? perms.create : perms.update);
  const mayEditNow = () => { const s = now.current; return !!s.doc && !s.doc.deletedAt && !!(s.isNew ? s.doc.permissions?.create : s.doc.permissions?.update); };

  const showErrors = (raw) => {
    const errors = placeErrors(def, now.current.data, raw);
    update({ errors });
    return errors;
  };

  // What a refused request means for the page.
  const failed = (err) => {
    if (err.code === 'invalid' && err.data.errors) {
      const list = showErrors(err.data.errors);
      toast(t('fixErrors'), 'bad');
      if (list[0]) firstErrorRef.current?.(list[0].raw);
    } else if (err.code === 'fieldForbidden' && err.data.denied) {
      showErrors(err.data.denied);
      toast(t('err.fieldForbidden'), 'bad');
    } else if (err.code === 'conflict') {
      update({ problem: { kind: 'conflict', by: err.data.updatedBy || '?' } });
    } else if (err.code === 'referenced') {
      update({ problem: { kind: 'referenced', references: err.data.references || [] } });
    } else {
      toast(apiErrorText(err), 'bad');
    }
  };

  const reload = async () => {
    try { adopt(await get(isGlobal ? base : `${base}/${now.current.doc.id}`)); } catch (err) { toast(apiErrorText(err), 'bad'); }
  };

  // reviewed: { locale } says "this translation was checked against the changed original".
  const save = async ({ reviewed = null, quiet = false } = {}) => {
    if (!mayEditNow()) return false;
    const { doc: before, data } = now.current;
    const created = !isGlobal && !before.id;
    try {
      const saved = isGlobal ? await put(base, { data, baseUpdatedAt: before.updatedAt, reviewed })
        : created ? await post(base, { data })
          : await put(`${base}/${before.id}`, { data, baseUpdatedAt: before.updatedAt, reviewed });
      adopt(saved, { isNew: false });
      // The address now names the record; the page already shows it.
      if (created) go(`#/c/${collection}/${saved.id}`, { replace: true, silent: true });
      if (!quiet) toast(created ? t('created') : def.drafts && saved.status === 'published' && saved.dirty ? t('savedNotPublished') : t('saved'));
      return true;
    } catch (err) {
      failed(err);
      return false;
    }
  };

  // An action of the server on the stored record. done(result) replaces the usual "show the record as it now is".
  const act = async (action, { done = null, message = null } = {}) => {
    try {
      const res = await post(`${base}/${now.current.doc.id}/${action}`, {});
      if (done) { done(res); return true; }
      adopt(res);
      if (message) toast(message);
      return true;
    } catch (err) {
      failed(err);
      return false;
    }
  };
  const savedFirst = async () => !(now.current.dirty || now.current.isNew) || save({ quiet: true });
  const leaveTo = (hash, message) => { update({ dirty: false }); toast(message); go(hash); };

  const publish = async () => { if (await savedFirst()) await act('publish', { message: t('published') }); };
  const unpublish = async () => {
    if (await confirm({ title: t('unpublish'), text: t('unpublishText'), confirm: t('unpublish') })) await act('unpublish', { message: t('unpublished') });
  };
  const restore = () => act('restore', { message: t('restored') });
  const trash = async () => {
    if (await confirm({ title: t('toBin'), text: t('toBinText'), confirm: t('toBin'), danger: true })) await act('trash', { done: () => leaveTo(listHash, t('movedToBin')) });
  };
  const destroy = async () => {
    if (await confirm({ title: t('destroy'), text: t('destroyText'), confirm: t('destroy'), danger: true })) await act('destroy', { done: () => leaveTo(`${listHash}?trashed=1`, t('destroyed')) });
  };
  const duplicate = async () => {
    if (now.current.dirty && !(await save({ quiet: true }))) return;
    await act('duplicate', { done: (copy) => { toast(t('duplicated')); go(`#/c/${collection}/${copy.id}`); } });
  };

  // at: an ISO time, or null to cancel the timer.
  const setSchedule = async (at) => {
    if (at && now.current.dirty && !(await save({ quiet: true }))) return false;
    try {
      adopt(await post(`${base}/${now.current.doc.id}/schedule`, { at }));
      toast(at ? t('scheduledFor', { date: fmtDate(at, true) }) : t('scheduleCancelled'));
      return true;
    } catch (err) {
      const first = firstError(err);
      toast(first ? errorText(first) : apiErrorText(err), 'bad');
      return false;
    }
  };

  const restoreVersion = async (versionId) => {
    try {
      adopt(await post(`${base}/${now.current.doc.id}/versions/${versionId}/restore`));
      toast(t('versionRestored'));
    } catch (err) { failed(err); }
  };

  return {
    ...state, base, listHash, perms, trashed, canEdit,
    change: (data) => update({ data, dirty: true }),
    addRefs: (more) => update({ refs: { ...now.current.refs, ...more } }),
    clearProblem: () => update({ problem: null }),
    reload, save, publish, unpublish, restore, trash, destroy, duplicate, setSchedule, restoreVersion,
  };
}
