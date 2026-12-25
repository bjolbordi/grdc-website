// Browser entry: take over the page the server rendered.

import { createElement as h } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { App } from './App.js';

const data = JSON.parse(document.getElementById('grdc-data').textContent);
hydrateRoot(document.getElementById('root'), h(App, { data, initialLang: document.documentElement.lang }), {
  onRecoverableError: (error) => { console.error('hydration', error); document.documentElement.dataset.hydration = 'recovered'; },
});
