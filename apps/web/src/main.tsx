import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { watchSession } from './api/session';
import { installFallback } from './hud/fallback';
import { applyEffectsSetting } from './hud/effects';
import { paceEffects } from './hud/pace';
import { provideToggleFrames } from './hud/toggle';
import { watchNative } from './native/port';
import './styles.css';

if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';

installFallback();
provideToggleFrames();
applyEffectsSetting();
paceEffects();
watchSession();
watchNative();

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
