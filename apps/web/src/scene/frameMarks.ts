import { publisher } from '../published/states';
import type { FrameGovernor, FrameState, Tier } from '../quality/governor';

export function frameMarks(canvas: HTMLCanvasElement, governor?: Pick<FrameGovernor, 'watchHeld'>) {
  const view = publisher('view');
  const tier = publisher('tier');
  const holding = publisher('held');
  const why = { governor: '', marks: '' };
  const tell = () => {
    const held = [why.governor, why.marks].filter(Boolean).join(' ');
    if (held) holding.set(held);
    else holding.clear();
  };
  governor?.watchHeld((held) => {
    why.governor = held;
    tell();
  });
  return {
    mark(state: FrameState, shown: Tier, { ahead = false, held = false } = {}) {
      canvas.setAttribute('data-frame', held ? 'moving' : state);
      canvas.setAttribute('data-tier', shown);
      view.set(ahead || held ? 'moving' : state);
      tier.set(shown);
      why.marks = held ? 'compile' : ahead ? 'ahead' : '';
      tell();
    },
    clear() {
      governor?.watchHeld(undefined);
      view.clear();
      tier.clear();
      holding.clear();
    },
  };
}
