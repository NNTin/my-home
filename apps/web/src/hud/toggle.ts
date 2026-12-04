import { all, rest } from 'virtual:sakuga-toggle-frames';
import { createScope } from '../scope/scope';
import { sakuga } from './sakuga';

interface ToggleClass {
  frames: { rest: string; all: string } | null;
  warm(): void;
}

const isToggleClass = (
  element: CustomElementConstructor | undefined,
): element is CustomElementConstructor & ToggleClass =>
  element !== undefined &&
  'warm' in element &&
  typeof element.warm === 'function' &&
  'frames' in element;

const warmUps = createScope();

export function provideToggleFrames(): void {
  const give = () => {
    const toggle = customElements.get('sakuga-toggle');
    if (!isToggleClass(toggle) || toggle.frames) return;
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
