import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { setEditMode } from './editMode/editMode';
import { resetLoadingForTests } from './loading/loading';

if (typeof customElements !== 'undefined') (await import('./hud/fallback')).installFallback();

afterEach(() => {
  cleanup();
  setEditMode(false);
  resetLoadingForTests();
});
