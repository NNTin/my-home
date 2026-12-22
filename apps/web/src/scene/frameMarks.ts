import { publisher } from '../published/states';
import type { FrameState, Tier } from '../quality/governor';

export function frameMarks(canvas: HTMLCanvasElement) {
  const view = publisher('view');
  const tier = publisher('tier');
  return {
    mark(state: FrameState, shown: Tier, { ahead = false, held = false } = {}) {
      canvas.setAttribute('data-frame', held ? 'moving' : state);
      canvas.setAttribute('data-tier', shown);
      view.set(ahead || held ? 'moving' : state);
      tier.set(shown);
    },
    clear() {
      view.clear();
      tier.clear();
    },
  };
}
