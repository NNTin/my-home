import { all, rest } from 'virtual:sakuga-toggle-frames';
import { sakuga } from './sakuga';

interface ToggleClass {
  frames: { rest: string; all: string } | null;
  warm(): void;
}

export function provideToggleFrames(): void {
  const give = () => {
    const toggle = customElements.get('sakuga-toggle') as unknown as ToggleClass | undefined;
    if (!toggle || !('warm' in toggle) || toggle.frames) return;
    toggle.frames = { rest, all };
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 2000));
    idle(() => {
      if (!sakuga()?.calm) toggle.warm();
    });
  };
  if (!document.getElementById('boot')) return give();
  const watch = new MutationObserver(() => {
    if (document.getElementById('boot')) return;
    watch.disconnect();
    give();
  });
  watch.observe(document.body, { childList: true, subtree: true });
}
