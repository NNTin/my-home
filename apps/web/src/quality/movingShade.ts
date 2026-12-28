export const MOVING_SHADE_MS = 17;

export interface MovingShadeGate {
  reset(): void;
  slow(time: number): boolean;
}

export function movingShadeGate(frames: number): MovingShadeGate {
  let run: number[] = [];
  return {
    reset() {
      run = [];
    },
    slow(time) {
      run.push(time);
      if (run.length < frames) return false;
      const sorted = run.sort((a, b) => a - b);
      run = [];
      return (sorted[Math.floor(sorted.length / 2)] ?? 0) > MOVING_SHADE_MS;
    },
  };
}
