import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';
import { resetSessionForTests } from './api/session';
import { setEditMode } from './editMode/editMode';
import { resetLoadingForTests } from './loading/loading';

const STATE_WAIT_MS = 4000;

configure({ asyncUtilTimeout: STATE_WAIT_MS });

if (typeof customElements !== 'undefined') (await import('./hud/fallback')).installFallback();

afterEach(() => {
  cleanup();
  setEditMode(false);
  resetLoadingForTests();
  resetSessionForTests();
});
