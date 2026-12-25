// The row of filter chips above a list. Each chip opens a menu of that filter's values.

import { createElement as h, useEffect, useState } from 'react';
import { Button } from '../../ui/Button.js';
import { FilterChip } from '../../ui/FilterChip.js';
import { useSession } from '../../session.js';
import { get, qs } from '../../lib/api.js';
import { t, L, lang } from '../../lib/i18n.js';
import { fieldByPath } from '../../content/model.js';

// Filters that are not a field of the record.
const BUILT_IN = ['status', 'translation', 'noAlt'];
const relationOptions = new Map();

// The values each filter of a collection can take, as [{ value, label }] by filter key.
function useFilterOptions(def) {
  const { config } = useSession();
  const [options, setOptions] = useState({});
  useEffect(() => {
    let current = true;
    const forKey = async (key) => {
      if (key === 'status') return ['draft', 'published', 'changed'].map((v) => ({ value: v, label: t(`status.${v === 'changed' ? 'changedShort' : v}`) }));
      if (key === 'translation') {
        return config.locales.filter((l) => l !== config.defaultLocale)
          .flatMap((l) => ['missing', 'outdated', 'ok'].map((s) => ({ value: `${l}:${s}`, label: t(`tr.${s}`, { lang: t(l) }) })));
      }
      if (key === 'noAlt') return [{ value: '1', label: t('f.noAlt.1') }];
      const f = fieldByPath(def, key);
      if (!f) return [];
      if (f.type === 'boolean') return [{ value: '1', label: t('yes') }, { value: '0', label: t('no') }];
      if (f.options) return f.options.map((o) => ({ value: o.value, label: L(o.label) }));
      if (f.type === 'relation') {
        if (!relationOptions.has(f.relationTo)) {
          const res = await get(`/c/${f.relationTo}${qs({ limit: 200, sort: 'title', locale: lang() })}`);
          relationOptions.set(f.relationTo, res.items.map((i) => ({ value: i.id, label: i.title })));
        }
        return relationOptions.get(f.relationTo);
      }
      return [];
    };
    Promise.all((def.filters || []).map(async (key) => [key, await forKey(key).catch(() => [])])).then((pairs) => { if (current) setOptions(Object.fromEntries(pairs)); });
    return () => { current = false; };
  }, [def]);
  return options;
}

export function Filters({ def, value, onChange }) {
  const options = useFilterOptions(def);
  const label = (key) => (BUILT_IN.includes(key) ? t(`f.${key}`) : L(fieldByPath(def, key)?.label) || key);
  const set = (key, v) => { const next = { ...value }; if (v == null) delete next[key]; else next[key] = v; onChange(next); };

  return h('div', { className: 'filters' },
    (def.filters || []).filter((key) => options[key]?.length).map((key) => h(FilterChip, { key, label: label(key), value: value[key] ?? null, options: options[key], onPick: (v) => set(key, v) })),
    Object.keys(value).length ? h(Button, { kind: 'ghost', small: true, onClick: () => onChange({}) }, t('clearFilters')) : null);
}
