import { all, rest } from 'virtual:sakuga-toggle-frames';
import { createScope } from '../scope/scope';
import { sakuga } from './sakuga';

interface ToggleClass {
  frames: { rest: string; all: string } | null;
  warm(): void;
}

const warmUps = createScope();

export function provideToggleFrames(): void {
  const give = () => {
    const toggle = customElements.get('sakuga-toggle') as unknown as ToggleClass | undefined;
    if (!toggle || !('warm' in toggle) || toggle.frames) return;
    toggle.frames = { rest, all };
    warmUps.idle(() => {
      if (!sakuga()?.calm) toggle.warm();
    }, 2000);
  };
  if (!document.getElementById('boot')) return give();
  const watch = new MutationObserver(() => {
    if (document.getElementById('boot')) return;
    watch.disconnect();
    give();
  });
  watch.observe(document.body, { childList: true, subtree: true });
}
