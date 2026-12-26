import type { PerfBoot, PerfKept, PerfLongFrame } from '@my-home/shared/perf-measure';

const LONGEST = 5;
const SLOWEST = 3;

export interface FrameScript {
  duration?: number;
  sourceFunctionName?: string;
  sourceURL?: string;
  invoker?: string;
}

export interface LongEntry {
  duration: number;
  blockingDuration?: number;
  scripts?: readonly FrameScript[];
}

const fileOf = (url: string) => url.split(/[?#]/)[0]?.split('/').pop() ?? '';

export function scriptOf(scripts: readonly FrameScript[] = []): string {
  const longest = [...scripts].sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0))[0];
  if (!longest) return '';
  const name = longest.sourceFunctionName || longest.invoker || '';
  const file = longest.sourceURL ? fileOf(longest.sourceURL) : '';
  return [name, file && `(${file})`].filter(Boolean).join(' ');
}

export const longFrame = (entry: LongEntry): PerfLongFrame => ({
  ms: entry.duration,
  blockingMs: entry.blockingDuration ?? 0,
  script: scriptOf(entry.scripts),
});

type Long = PerfKept['longFrames'];

export function mergedLong(a: Long, b: Long): Long {
  return {
    supported: a.supported || b.supported,
    count: a.count + b.count,
    ms: a.ms + b.ms,
    longest: [...a.longest, ...b.longest].sort((x, y) => y.ms - x.ms).slice(0, LONGEST),
  };
}

export const noLongFrames = (supported: boolean): Long => ({
  supported,
  count: 0,
  ms: 0,
  longest: [],
});

const LONG_FRAME = 'long-animation-frame';

export function watchLongFrames(): { take(): Long; stop(): void } {
  const supported =
    typeof PerformanceObserver !== 'undefined' &&
    (PerformanceObserver.supportedEntryTypes ?? []).includes(LONG_FRAME);
  let seen = noLongFrames(supported);
  if (!supported) return { take: () => seen, stop() {} };
  const add = (entries: readonly LongEntry[]) => {
    for (const entry of entries)
      seen = mergedLong(seen, {
        supported: true,
        count: 1,
        ms: entry.duration,
        longest: [longFrame(entry)],
      });
  };
  const observer = new PerformanceObserver((list) => add(list.getEntries()));
  observer.observe({ type: LONG_FRAME, buffered: true });
  return {
    take() {
      add(observer.takeRecords());
      return seen;
    },
    stop: () => observer.disconnect(),
  };
}

const UPLOADS = ['texImage2D', 'texSubImage2D', 'texStorage2D', 'compressedTexImage2D'] as const;

type Uploads = PerfBoot['uploads'];

export function sizeOf(name: string, args: readonly unknown[]): string {
  const numbers = (from: number) => {
    const [width, height] = [args[from], args[from + 1]];
    return typeof width === 'number' && typeof height === 'number' && args.length > from + 2
      ? `${width}×${height}`
      : undefined;
  };
  const source = args.at(-1);
  const sized =
    typeof source === 'object' && source !== null && 'width' in source && 'height' in source
      ? `${String(source.width)}×${String(source.height)}`
      : undefined;
  if (name === 'texStorage2D') return numbers(3) ?? 'unknown size';
  if (name === 'texSubImage2D') return (args.length >= 9 ? numbers(4) : sized) ?? 'unknown size';
  return (
    (args.length >= 9 || name === 'compressedTexImage2D' ? numbers(3) : sized) ?? 'unknown size'
  );
}

export function timeUploads(
  gl: object,
  now: () => number = () => performance.now(),
): { take(): Uploads; stop(): void } {
  const seen: Uploads = { count: 0, ms: 0, slowest: [] };
  const originals = new Map<string, unknown>();
  for (const name of UPLOADS) {
    const original: unknown = Reflect.get(gl, name);
    if (typeof original !== 'function') continue;
    originals.set(name, original);
    const timed = function (this: unknown, ...args: unknown[]): unknown {
      const started = now();
      try {
        return Reflect.apply(original, this, args);
      } finally {
        const took = now() - started;
        seen.count += 1;
        seen.ms += took;
        seen.slowest = [...seen.slowest, { size: sizeOf(name, args), ms: took }]
          .sort((a, b) => b.ms - a.ms)
          .slice(0, SLOWEST);
      }
    };
    Reflect.set(gl, name, timed);
  }
  return {
    take: () => ({ ...seen, slowest: [...seen.slowest] }),
    stop() {
      for (const [name, original] of originals) Reflect.set(gl, name, original);
    },
  };
}
