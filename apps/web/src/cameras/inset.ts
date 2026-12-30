import { useSyncExternalStore } from 'react';

export type InsetLayout = 'desktop' | 'landscape';

export interface StageSize {
  width: number;
  height: number;
}

export interface InsetRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const PLACES = {
  desktop: { right: 16, bottom: 72, most: 320, share: 0.3 },
  landscape: { right: 12, bottom: 64, most: 224, share: 0.35 },
} as const satisfies Record<InsetLayout, object>;

const LANDSCAPE_HEIGHT = 520;
const MOST_OF_HEIGHT = 0.4;
const LEAST_WIDTH = 120;

export function insetLayout(stage: StageSize): InsetLayout | undefined {
  if (stage.width < stage.height) return undefined;
  return stage.height < LANDSCAPE_HEIGHT ? 'landscape' : 'desktop';
}

export function insetRect(
  stage: StageSize,
  layout: InsetLayout,
  aspect: number,
): InsetRect | undefined {
  const place = PLACES[layout];
  const width = Math.floor(
    Math.min(place.most, stage.width * place.share, stage.height * MOST_OF_HEIGHT * aspect),
  );
  if (width < LEAST_WIDTH) return undefined;
  const height = Math.round(width / aspect);
  return {
    left: stage.width - place.right - width,
    top: stage.height - place.bottom - height,
    width,
    height,
  };
}

type Listener = () => void;

function createStore<T>(first: () => T) {
  let box: { value: T } | undefined;
  const listeners = new Set<Listener>();
  return {
    now(): T {
      box ??= { value: first() };
      return box.value;
    },
    set(next: T) {
      if (box && Object.is(box.value, next)) return;
      box = { value: next };
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: Listener): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const insetShown = createStore(() => true);

export const useInsetShown = () => useSyncExternalStore(insetShown.subscribe, insetShown.now);

export interface DrawnInset {
  id: string;
  rect: InsetRect;
}

export const drawnInset = createStore<DrawnInset | undefined>(() => undefined);

export const useDrawnInset = () => useSyncExternalStore(drawnInset.subscribe, drawnInset.now);
