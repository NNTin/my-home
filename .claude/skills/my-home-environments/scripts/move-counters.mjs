export const FRAME_KINDS = ['moving', 'refine', 'rest', 'captures'];

const KIND_NAMES = { moving: 'moving', refine: 'refine', rest: 'at rest', captures: 'captures' };

const tenth = (value) => Math.round(value * 10) / 10;

export function movesSince(before, after) {
  if (!Array.isArray(after?.moves)) return undefined;
  const last = before?.moves?.at(-1)?.n ?? 0;
  return after.moves.filter((move) => move.n > last);
}

export const moveOnGpu = (move) => move.onGpu.some((frame) => frame.interactive);

export const starved = (move) => move.held.gpu > 0 && !moveOnGpu(move);

export const admittedAt = (move) => (move.firstMs === null ? undefined : move.at + move.firstMs);

export function gpuBetween(before, after) {
  if (!after) return undefined;
  return Object.fromEntries(
    FRAME_KINDS.map((kind) => {
      const was = before?.[kind] ?? { frames: 0, ms: 0 };
      const now = after[kind] ?? was;
      return [kind, { frames: now.frames - was.frames, ms: tenth(now.ms - was.ms) }];
    }),
  );
}

export function gpuAdded(times) {
  const measured = times.filter(Boolean);
  if (!measured.length) return undefined;
  return Object.fromEntries(
    FRAME_KINDS.map((kind) => [
      kind,
      measured.reduce(
        (sum, t) => ({ frames: sum.frames + t[kind].frames, ms: tenth(sum.ms + t[kind].ms) }),
        { frames: 0, ms: 0 },
      ),
    ]),
  );
}

export function gpuTold(times) {
  if (!times) return 'not measured';
  const told = FRAME_KINDS.flatMap((kind) => {
    const { frames, ms } = times[kind];
    return frames > 0 ? [`${KIND_NAMES[kind]} ${frames} × ${(ms / frames).toFixed(1)} ms`] : [];
  });
  return told.join(', ') || 'none measured';
}

const frameTold = ({ kind, interactive, ms }) =>
  `${KIND_NAMES[kind]}${interactive ? ', interactive' : ''}, ${ms === null ? 'drawing' : `${ms} ms`}`;

export function moveTold(move) {
  const turns = `${move.turns} turn${move.turns === 1 ? '' : 's'}`;
  const first =
    move.tier === null ? `no frame after ${turns}` : `first frame in ${turns}, ${move.tier}`;
  const held = `held ${move.held.gpu} for the GPU, ${move.held.compile} for a compile`;
  const busy = move.onGpu.length
    ? `${move.onGpu.length} on the GPU at its start (${move.onGpu.map(frameTold).join('; ')})`
    : 'none on the GPU at its start';
  const verdict = starved(move) ? ', held for the GPU with no frame of a move on it' : '';
  return `${move.source}: ${first}, ${held}; ${busy}${verdict}`;
}

export function firstFrames(moves, tier) {
  const [first] = moves;
  const drawn = first !== undefined && first.tier !== null;
  const ok = drawn && (tier === undefined || first.tier === tier) && !moves.some(starved);
  return { ok, detail: moves.length ? moves.map(moveTold).join(' | ') : 'no move started' };
}
