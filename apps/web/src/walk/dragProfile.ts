export type DragPart = 'static' | 'dynamic' | 'collision';
export type DragCount = 'drags' | 'commits' | 'rebuilds';

export interface DragReport {
  drags: number;
  commits: number;
  rebuilds: number;
  static: number[];
  dynamic: number[];
  collision: number[];
}

export interface DragProfile {
  readonly on: boolean;
  time<T>(part: DragPart, run: () => T): T;
  count(what: DragCount): void;
  report(): DragReport;
  reset(): void;
}

const empty = (): DragReport => ({
  drags: 0,
  commits: 0,
  rebuilds: 0,
  static: [],
  dynamic: [],
  collision: [],
});

export const noDragProfile: DragProfile = {
  on: false,
  time: (_, run) => run(),
  count: () => undefined,
  report: empty,
  reset: () => undefined,
};

export function createDragProfile(now: () => number = () => performance.now()): DragProfile {
  let data = empty();
  return {
    on: true,
    time(part, run) {
      const from = now();
      try {
        return run();
      } finally {
        data[part].push(now() - from);
      }
    },
    count(what) {
      data[what] += 1;
    },
    report: () => ({
      ...data,
      static: [...data.static],
      dynamic: [...data.dynamic],
      collision: [...data.collision],
    }),
    reset() {
      data = empty();
    },
  };
}
