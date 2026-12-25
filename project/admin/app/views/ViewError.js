// What a page shows when it could not be loaded, and the catch for a page that breaks while drawing.

import { Component, createElement as h } from 'react';
import { Icon } from '../ui/Icon.js';
import { ApiError } from '../lib/api.js';
import { t, apiErrorText } from '../lib/i18n.js';

export function ViewError({ error }) {
  // "Not signed in" is answered by the session (it shows the sign-in screen), not by the page.
  if (error instanceof ApiError && error.status === 401) return null;
  return h('div', { className: 'card' }, h('div', { className: 'empty' }, h('div', { className: 'empty-icon' }, h(Icon, { name: 'alert', size: 24 })),
    h('h4', null, error instanceof ApiError ? apiErrorText(error) : t('err.internal')), h('a', { className: 'btn', href: '#/' }, t('dashboard'))));
}

// Catches a part of the page that breaks while drawing and shows `fallback(error)` in its place.
export class Boundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.error(error); }
  render() { return this.state.error ? this.props.fallback(this.state.error) : this.props.children; }
}

// Around one page: the frame stays, the page says what went wrong.
export function ViewBoundary({ children }) {
  return h(Boundary, { fallback: (error) => h(ViewError, { error }) }, children);
}

export const notFound = () => new ApiError(404, { error: 'notFound' });
export const forbidden = () => new ApiError(403, { error: 'forbidden' });
