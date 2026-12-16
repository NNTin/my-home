import { startSharing, type ShareState } from '../../live-feed/publish';
import type { LocateResult } from '../locate-report';
import { LivePoseSource, type Floor, type Tracked } from './live-pose';
import { shareSession } from './sharing';
import { button } from './xr-overlay';

type Shared = NonNullable<NonNullable<LocateResult['walking']>['shared']>;

const NOTE: Record<ShareState, string> = {
  starting: ' · starting to share',
  sharing: ' · sharing your position',
  unavailable: ' · sharing is not available right now',
};

export function shareTracking(
  row: HTMLElement,
  homeId: string,
  floor: Floor,
  tracked: () => Tracked,
  shared: Shared,
  always = false,
) {
  let stop: (() => void) | null = null;
  let state: ShareState | null = null;
  const end = () => {
    stop?.();
    stop = null;
    state = null;
    shareSession(null);
  };
  const share = () => {
    const source = new LivePoseSource(floor);
    shareSession({ homeId, floor });
    stop = startSharing({
      homeId,
      source: 'android-tracking',
      read: () => source.read(Date.now(), tracked()),
      onState: (next) => (state = next),
      onWrite: (kind) => shared[kind]++,
    });
  };
  if (always) share();
  else {
    const toggle = button(row, 'Share position', () => {
      const starting = stop === null;
      if (starting) share();
      else end();
      toggle.textContent = starting ? 'Stop sharing' : 'Share position';
    });
  }
  return {
    end,
    get text(): string {
      return state ? NOTE[state] : '';
    },
  };
}
