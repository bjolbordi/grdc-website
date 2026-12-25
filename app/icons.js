// The page's line drawings, as components. The shapes are the ones of the hand-built page.

import { createElement as h } from '../vendor/react.js?v=8152baac9846';

// Shared symbols: the logo mark and the arrow used by every button.
export function Symbols() {
  return h('svg', { width: '0', height: '0', style: { position: 'absolute' }, 'aria-hidden': 'true' },
    h('defs', null,
      h('symbol', { id: 'mark', viewBox: '0 0 44 42' }, h('path', { fill: 'currentColor', d: 'M1 40V13L19 2v38h-5V11l-8 5v24zm22 0V2l5 3v35zm9 0V8l5 3v29zm9 0V14l3 2v24z' })),
      h('symbol', { id: 'arrow', viewBox: '0 0 24 24' }, h('path', { d: 'M2 12h19m-8-8 8 8-8 8', fill: 'none', stroke: 'currentColor', strokeWidth: '1.55' }))));
}

export const Use = ({ id }) => h('svg', { 'aria-hidden': 'true' }, h('use', { href: `#${id}` }));

const NAV = {
  company: ['M2 20.5h20M4 18h16M5.5 16V9m4.3 7V9m4.4 7V9m4.3 7V9', 'M2 7l10-5 10 5H2Z'],
  projects: ['M2 12l10 5 10-5M2 16.5l10 5 10-5', 'M2 7.5l10-5 10 5-10 5Z'],
  team: ['M6 21v-2a6 6 0 0 1 12 0v2M5 14a4 4 0 0 0-3 4v1m17-5a4 4 0 0 1 3 4v1M5 6a3 3 0 0 0 0 6m14-6a3 3 0 0 1 0 6', 'M15.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z'],
  contact: ['M2 5h20v14H2ZM2 19l7-7m13 7-7-7', 'M2 5l10 9L22 5'],
};

export function NavIcon({ name }) {
  const [line, accent] = NAV[name];
  return h('svg', { 'aria-hidden': 'true', viewBox: '0 0 24 24' }, h('path', { d: line }), h('path', { className: 'accent', d: accent }));
}

export function Globe() {
  return h('svg', { 'aria-hidden': 'true', viewBox: '0 0 24 24' },
    h('circle', { cx: '12', cy: '12', r: '9.5' }), h('ellipse', { cx: '12', cy: '12', rx: '4.5', ry: '9.5' }),
    h('path', { d: 'M2.5 12h19M4.2 6.5Q12 10 19.8 6.5M4.2 17.5Q12 14 19.8 17.5' }));
}

export function Cross() {
  return h('svg', { 'aria-hidden': 'true', viewBox: '0 0 24 24' }, h('path', { d: 'M5 5l14 14M19 5 5 19', fill: 'none', stroke: 'currentColor', strokeWidth: '1.5' }));
}

const PROJECT = {
  mountain: 'M1 32 16 6l8 13 5-9 12 22H1Zm9-15 6 2 4-5m4 5-7 13m12-8 5-4',
  building: 'M3 34V12L20 4v30M20 4l18 8v22M0 34h41M9 34V15l5-2v21m12 0V13l6 2v19',
  lake: 'M1 22 13 10l9 8 6-5 13 9H1Zm3 5h33M10 32h19M21 9a4 4 0 1 1 8 0',
  land: 'M1 21 21 10l19 11-19 11Zm7-4 20 11M14 14l20 11M12 27l19-12',
  industrial: 'M1 33h40M4 33V16l11-6 11 6v17M15 10l11-5 12 7v21M10 33V22h10v11m6-17 12-4',
};

export function ProjectIcon({ name }) {
  return h('svg', { 'aria-hidden': 'true', viewBox: '0 0 42 42' }, h('path', { stroke: 'currentColor', fill: 'none', strokeWidth: '1.4', d: PROJECT[name] || PROJECT.building }));
}
