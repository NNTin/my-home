import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import type { HomeScene } from '../builder/buildHome';
import { visibleScene, type Visibility } from '../builder/visibility';
import { LANDSCAPE_QUERY, MOBILE_QUERY, type LayoutMode } from '../hud/useLayoutMode';

export function stubScreen(initial: LayoutMode) {
  let mode = initial;
  const listeners = new Set<() => void>();
  const matches = (query: string) =>
    query === MOBILE_QUERY
      ? mode !== 'desktop'
      : query === LANDSCAPE_QUERY
        ? mode === 'landscape'
        : false;
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    get matches() {
      return matches(query);
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
  const turn = (next: LayoutMode) => {
    if (listeners.size === 0)
      throw new Error('Nothing listens to the screen yet: await turn.listening()');
    act(() => {
      mode = next;
      for (const listener of listeners) listener();
    });
  };
  const listening = () =>
    waitFor(() => {
      if (listeners.size === 0) throw new Error('Nothing listens to the screen yet');
    });
  return Object.assign(turn, { listening });
}

export function pointerEvent(
  type: string,
  x: number,
  y: number,
  pointerId = 1,
  extra: { pointerType?: string; buttons?: number } = {},
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    buttons: extra.buttons ?? 0,
  });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  if (extra.pointerType) Object.defineProperty(event, 'pointerType', { value: extra.pointerType });
  return event;
}

export const shownScene = (props: { scene: HomeScene; visibility?: Visibility | undefined }) =>
  props.visibility ? visibleScene(props.scene, props.visibility) : props.scene;

export function openLevelPicker() {
  const trigger = screen.getByRole('button', { name: /^Level: / });
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
  return within(screen.getByRole('radiogroup', { name: 'Show up to level' }));
}
