// The foot of a long list: which rows are shown, and the way to the pages before and after.

import { createElement as h } from 'react';
import { Button } from './Button.js';
import { t } from '../lib/i18n.js';

export function Pager({ page, limit, total, onPage }) {
  const from = (page - 1) * limit + 1;
  const to = Math.min(total, page * limit);
  const turn = (next) => { onPage(next); window.scrollTo(0, 0); };
  return h('div', { className: 'table-foot' },
    h('span', { className: 'grow' }, t('rangeOf', { from, to, n: total })),
    h(Button, { small: true, icon: 'chevLeft', disabled: page <= 1, onClick: () => turn(page - 1) }, t('prev')),
    h(Button, { small: true, disabled: to >= total, onClick: () => turn(page + 1) }, t('next')));
}
