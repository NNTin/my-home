import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';
import { resetSessionForTests } from './api/session';
import { provideCatalog } from '@my-home/shared';
import { allTypes } from '@my-home/shared/all-types';
import './catalog-pieces/builders';
import { setEditMode } from './editMode/editMode';
import { resetLoadingForTests } from './loading/loading';
import { resetGraphicsForTests } from './graphics/settings';
import { resetViewTabForTests } from './overlay/ViewPanel';
import { resetLapseForTests } from './lighting/timeLapse';

provideCatalog(allTypes);

const STATE_WAIT_MS = 4000;

configure({ asyncUtilTimeout: STATE_WAIT_MS });

if (typeof customElements !== 'undefined') (await import('./hud/fallback')).installFallback();

if (typeof HTMLDialogElement !== 'undefined' && !('showModal' in HTMLDialogElement.prototype)) {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      if (!this.open) return;
      this.open = false;
      this.dispatchEvent(new Event('close'));
    },
  });
}

afterEach(() => {
  cleanup();
  setEditMode(false);
  resetLoadingForTests();
  resetSessionForTests();
  resetGraphicsForTests();
  resetViewTabForTests();
  resetLapseForTests();
});
