import type { Figure } from './figure';

export const PUBLISH_INTERVAL_MS = 100;

export interface FigureFeed {
  published(): Figure;
  subscribe(listener: () => void): () => void;
  announce(figure: Figure): void;
  track(figure: Figure, now: number): void;
}

export function figureFeed(start: Figure): FigureFeed {
  let announced = start;
  let trackedAt = -Infinity;
  const listeners = new Set<() => void>();
  const announce = (figure: Figure) => {
    announced = figure;
    for (const listener of listeners) listener();
  };
  return {
    published: () => announced,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    announce,
    track(figure, now) {
      if (now - trackedAt < PUBLISH_INTERVAL_MS) return;
      trackedAt = now;
      announce(figure);
    },
  };
}
