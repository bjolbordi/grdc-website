// Browser entry: take over the page the server rendered.

import { createElement as h } from '../vendor/react.js?v=8152baac9846';
import { hydrateRoot } from '../vendor/react-dom-client.js?v=8152baac9846';
import { App } from './App.js?v=ad7c0f04cc0c';

const data = JSON.parse(document.getElementById('grdc-data').textContent);
hydrateRoot(document.getElementById('root'), h(App, { data, initialLang: document.documentElement.lang }), {
  onRecoverableError: (error) => { console.error('hydration', error); document.documentElement.dataset.hydration = 'recovered'; },
});
