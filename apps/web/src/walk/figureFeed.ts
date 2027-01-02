import type { Figure } from './figure';

export const PUBLISH_INTERVAL_MS = 100;
export const TRACK_INTERVAL_MS = 250;

export interface FigureFeed {
  published(): Figure;
  subscribe(listener: () => void): () => void;
  announce(figure: Figure): void;
  track(figure: Figure, now: number): void;
  tracking(now: number): boolean;
}

export function figureFeed(start: Figure): FigureFeed {
  let announced = start;
  let trackedAt = -Infinity;
  let lastTrack = -Infinity;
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
      lastTrack = now;
      if (now - trackedAt < TRACK_INTERVAL_MS) return;
      trackedAt = now;
      announce(figure);
    },
    tracking: (now) => now - lastTrack < TRACK_INTERVAL_MS,
  };
}
