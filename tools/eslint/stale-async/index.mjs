import { noAbortController } from './no-abort-controller.mjs';
import { noDisable } from './no-disable.mjs';
import { noDroppedWait } from './no-dropped-wait.mjs';
import { noGlobalListeners } from './no-global-listeners.mjs';
import { noLivenessGuard } from './no-liveness-guard.mjs';
import { noPromiseChains } from './no-promise-chains.mjs';
import { noRawTimers } from './no-raw-timers.mjs';

export const staleAsync = {
  rules: {
    'no-abort-controller': noAbortController,
    'no-disable': noDisable,
    'no-dropped-wait': noDroppedWait,
    'no-global-listeners': noGlobalListeners,
    'no-liveness-guard': noLivenessGuard,
    'no-promise-chains': noPromiseChains,
    'no-raw-timers': noRawTimers,
  },
};

export const STALE_ASYNC_RULES = Object.keys(staleAsync.rules).map((rule) => `stale-async/${rule}`);
