import type { Scope } from '../scope/scope';

export interface ArPhoto {
  image: ImageData;
  fovH: number;
}

export interface PhotoTap {
  take(): Promise<ArPhoto>;
  frame(read: () => ArPhoto | null): void;
}

export const NO_PICTURE = 'the AR session gives no camera picture';
export const ENDED = 'the AR session ended';
const LONGEST_EDGE = 2560;

export function photoTap(scope: Pick<Scope, 'ended' | 'onEnd'>): PhotoTap {
  type Waiting = { resolve(photo: ArPhoto): void; reject(error: Error): void };
  let waiting: Waiting[] = [];
  const settle = (run: (each: Waiting) => void) => {
    const all = waiting;
    waiting = [];
    all.forEach(run);
  };
  scope.onEnd(() => settle(({ reject }) => reject(new Error(ENDED))));
  return {
    take: () =>
      new Promise<ArPhoto>((resolve, reject) => {
        if (scope.ended) reject(new Error(ENDED));
        else waiting.push({ resolve, reject });
      }),
    frame(read) {
      if (waiting.length === 0) return;
      let photo: ArPhoto | null = null;
      let failure = NO_PICTURE;
      try {
        photo = read();
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
      }
      settle(({ resolve, reject }) => (photo ? resolve(photo) : reject(new Error(failure))));
    },
  };
}

export const fovOf = (projection: ArrayLike<number>) => 2 * Math.atan(1 / (projection[0] ?? 1));

export function photoSize(width: number, height: number, longest = LONGEST_EDGE) {
  const scale = Math.min(1, longest / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
