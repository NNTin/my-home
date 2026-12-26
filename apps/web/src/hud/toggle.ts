import { all, rest } from 'virtual:sakuga-toggle-frames';
import { afterLoading } from '../loading/loading';
import { createScope } from '../scope/scope';
import { sakuga } from './sakuga';

interface ToggleClass {
  frames: { rest: string; all: string } | null;
  decode: ((url: string) => Promise<ImageBitmap>) | null;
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

export async function decodedFrames(url: string): Promise<ImageBitmap> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return createImageBitmap(await response.blob());
}

export function provideToggleFrames(): void {
  const give = () => {
    const toggle = customElements.get('sakuga-toggle');
    if (!isToggleClass(toggle) || toggle.frames) return;
    if (typeof createImageBitmap === 'function') toggle.decode = decodedFrames;
    toggle.frames = { rest, all };
    warmUps.idle(() => {
      if (!sakuga()?.calm) toggle.warm();
    }, 2000);
  };
  afterLoading(give);
}
