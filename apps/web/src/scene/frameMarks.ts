import { publisher } from '../published/states';
import type { FrameState, Tier } from '../quality/governor';

export function frameMarks(canvas: HTMLCanvasElement) {
  const view = publisher('view');
  const tier = publisher('tier');
  return {
    mark(state: FrameState, shown: Tier, frameAhead = false) {
      canvas.setAttribute('data-frame', state);
      canvas.setAttribute('data-tier', shown);
      view.set(frameAhead ? 'moving' : state);
      tier.set(shown);
    },
    clear() {
      view.clear();
      tier.clear();
    },
  };
}
