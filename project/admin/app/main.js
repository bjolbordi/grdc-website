// Entry point of the admin.

import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';

createRoot(document.getElementById('app')).render(h(App));
