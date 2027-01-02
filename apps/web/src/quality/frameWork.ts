export const FRAME_KINDS = ['moving', 'refine', 'rest', 'captures'] as const;

export type FrameKind = (typeof FRAME_KINDS)[number];

export interface GpuSpent {
  frames: number;
  ms: number;
}

export type GpuTimes = Record<FrameKind, GpuSpent>;

export const noGpuTimes = (): GpuTimes => ({
  moving: { frames: 0, ms: 0 },
  refine: { frames: 0, ms: 0 },
  rest: { frames: 0, ms: 0 },
  captures: { frames: 0, ms: 0 },
});

const tenth = (ms: number) => Math.round(ms * 10) / 10;

export function gpuTimesOf(times: GpuTimes): GpuTimes {
  const copied = noGpuTimes();
  for (const kind of FRAME_KINDS)
    copied[kind] = { frames: times[kind].frames, ms: tenth(times[kind].ms) };
  return copied;
}

export function gpuTimesAdded(a: GpuTimes, b: GpuTimes): GpuTimes {
  const added = noGpuTimes();
  for (const kind of FRAME_KINDS)
    added[kind] = { frames: a[kind].frames + b[kind].frames, ms: a[kind].ms + b[kind].ms };
  return added;
}

export function gpuTimesBetween(before: GpuTimes, after: GpuTimes): GpuTimes | null {
  const between = noGpuTimes();
  let frames = 0;
  for (const kind of FRAME_KINDS) {
    const drawn = after[kind].frames - before[kind].frames;
    between[kind] = { frames: drawn, ms: tenth(after[kind].ms - before[kind].ms) };
    frames += drawn;
  }
  return frames > 0 ? between : null;
}

export const KIND_NAMES: Record<FrameKind, string> = {
  moving: 'moving',
  refine: 'refine',
  rest: 'at rest',
  captures: 'captures',
};

export const gpuTimes = (gpu: GpuTimes): string =>
  FRAME_KINDS.flatMap((kind) => {
    const { frames, ms } = gpu[kind];
    if (!frames) return [];
    return [
      `${KIND_NAMES[kind]} ${frames.toLocaleString('en-US')} × ${(ms / frames).toFixed(1)} ms`,
    ];
  }).join(', ') || 'none measured';

export interface OnGpuFrame {
  readonly kind: FrameKind;
  readonly interactive: boolean;
  readonly ms: number | undefined;
}

export interface MoveRecord {
  n: number;
  source: string;
  at: number;
  onGpu: { kind: FrameKind; interactive: boolean; ms: number | null }[];
  turns: number;
  held: { compile: number; gpu: number };
  tier: string | null;
  firstMs: number | null;
}

export const KEPT_MOVES = 16;

export const moveOnGpu = (move: MoveRecord): boolean => move.onGpu.some((f) => f.interactive);

export const starved = (move: MoveRecord): boolean => move.held.gpu > 0 && !moveOnGpu(move);

export interface MoveTurn {
  hold(why: 'compile' | 'gpu'): void;
  admitted(tier: string): void;
}

interface Track {
  n: number;
  source: string;
  at: number;
  frames: readonly OnGpuFrame[] | undefined;
  turns: number;
  held: { compile: number; gpu: number };
  tier: string | null;
  admittedAt: number | null;
}

export class MoveTrack {
  private readonly kept: Track[] = [];
  private pending: Track | undefined;
  private count = 0;

  constructor(private readonly now: () => number) {}

  started(source: string): void {
    this.count += 1;
    const track: Track = {
      n: this.count,
      source,
      at: this.now(),
      frames: undefined,
      turns: 0,
      held: { compile: 0, gpu: 0 },
      tier: null,
      admittedAt: null,
    };
    this.pending = track;
    this.kept.push(track);
    if (this.kept.length > KEPT_MOVES) this.kept.shift();
  }

  turn(gpu: { onGpu?(): readonly OnGpuFrame[] }): MoveTurn | undefined {
    const track = this.pending;
    if (!track) return undefined;
    track.turns += 1;
    track.frames ??= gpu.onGpu?.() ?? [];
    return {
      hold: (why) => void (track.held[why] += 1),
      admitted: (tier) => {
        track.tier = tier;
        track.admittedAt = this.now();
        this.pending = undefined;
      },
    };
  }

  read(): MoveRecord[] {
    return this.kept.map((track) => ({
      n: track.n,
      source: track.source,
      at: tenth(track.at),
      onGpu: (track.frames ?? []).map(({ kind, interactive, ms }) => ({
        kind,
        interactive,
        ms: ms === undefined ? null : tenth(ms),
      })),
      turns: track.turns,
      held: { ...track.held },
      tier: track.tier,
      firstMs: track.admittedAt === null ? null : tenth(track.admittedAt - track.at),
    }));
  }
}
