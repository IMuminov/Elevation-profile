import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import { createStore, defaultState, loadSettings } from './state/store';
import { h, qs } from './ui/dom';

export const store = createStore({ ...defaultState(), ...loadSettings() });

qs('#ui-root').append(h('div', { class: 'app-badge' }, 'US Elevation Profile'));
