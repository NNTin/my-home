import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { linksTold, noLinks } from './drag-profile.mjs';
import { DRAG_BEHIND_DRAG, DRAG_BEHIND_REST, WALK_AT_ONCE } from './move-records.mjs';
import { dragMoves, dragRun } from './perf-drag.mjs';

const spent = (frames) => ({
  moving: { frames, ms: frames * 1100 },
  refine: { frames: 0, ms: 0 },
  rest: { frames: 1, ms: 900 },
  captures: { frames: 0, ms: 0 },
});

function page({ onMove = () => {}, tallied = true, drawEvery = 1, counted = false } = {}) {
  const state = { frames: 0, programs: 40, late: [], at: [1, 2], moves: [{ ...WALK_AT_ONCE }] };
  const tally = { links: 7, linked: ['MeshStandardMaterial [USE_MAP]'] };
  globalThis.requestAnimationFrame = (run) => {
    state.frames++;
    queueMicrotask(() => run(state.frames * 16));
  };
  globalThis.window = {
    __myHomePerf: () => ({
      frames: Math.floor(state.frames / drawEvery),
      programs: state.programs,
      compileRuns: 0,
      heldFrames: 0,
      lateLinks: state.late,
      ...(counted ? { moves: state.moves, gpu: spent(state.frames) } : {}),
    }),
    __myHomeDrag: {
      begin: () => {
        state.moves = [...state.moves, { ...DRAG_BEHIND_DRAG, n: state.moves.length + 1 }];
        return 'item-1';
      },
      where: () => [...state.at],
      move: ([dx, dz]) => {
        state.at = [1 + dx, 2 + dz];
        onMove(state, tally);
      },
      report: () => ({ drags: 2, commits: 2, rebuilds: 2, static: [], dynamic: [], collision: [] }),
      cancel: () => {
        state.at = [1, 2];
      },
    },
    ...(tallied ? { __glTally: tally } : {}),
  };
  return { state, tally };
}

const PATH = [
  [0.1, 0.1],
  [0.2, 0.2],
];

describe('one drag of the drag profile, in the page', () => {
  afterEach(() => {
    delete globalThis.window;
    delete globalThis.requestAnimationFrame;
  });

  it('counts no link when the drag links nothing', async () => {
    page();
    const run = await dragRun([PATH, 1000]);
    assert.equal(run.linked, 0);
    assert.equal(run.programsNet, 0);
    assert.deepEqual(run.linkedNames, []);
    assert.deepEqual(run.back, run.start);
    assert.ok(noLinks([run]));
    assert.equal(linksTold([run]), '0');
  });

  it('counts a link though a program was released in the same drag, which the programs alive hide', async () => {
    let moves = 0;
    page({
      onMove: (state, tally) => {
        if (moves++ > 0) return;
        state.programs -= 1;
        state.programs += 1;
        tally.links += 1;
        tally.linked.push('MeshBasicMaterial []');
      },
    });
    const run = await dragRun([PATH, 1000]);
    assert.equal(run.programsNet, 0);
    assert.equal(run.linked, 1);
    assert.deepEqual(run.linkedNames, ['MeshBasicMaterial []']);
    assert.equal(noLinks([run]), false);
    assert.equal(linksTold([run]), '1 (programs alive 0; linked: MeshBasicMaterial [])');
  });

  it('counts only the links of the drag, not the ones before it or after its last frame', async () => {
    const { tally } = page({
      onMove: (_, counted) => {
        counted.links += 2;
      },
    });
    tally.links = 100;
    const run = await dragRun([PATH, 1000]);
    assert.equal(run.linked, 4);
    assert.equal(linksTold([run]), '4 (programs alive 0)');
  });

  it('fails the check rather than pass when the page has no tally of its links', async () => {
    page({ tallied: false });
    const run = await dragRun([PATH, 1000]);
    assert.equal(run.linked, null);
    assert.equal(noLinks([run]), false);
    assert.equal(linksTold([run]), 'not counted: the page has no tally of linkProgram');
  });

  it('names a late link the app reported beside the count', () => {
    const run = { linked: 2, programsNet: 2, linkedNames: [], late: ['MeshLambertMaterial'] };
    assert.equal(
      linksTold([{ ...run, linked: 0, programsNet: 0, late: [] }, run]),
      '0, 2 (late: MeshLambertMaterial)',
    );
  });

  it('waits for the frame that shows the last step when the GPU draws one frame in a hundred', async () => {
    page({ drawEvery: 100 });
    const run = await dragRun([PATH, 1000]);
    assert.equal(run.frames, 0);
    assert.notEqual(run.shown, undefined);
  });

  it('tells a drag whose last step is never drawn', async () => {
    page({ drawEvery: Infinity });
    const run = await dragRun([PATH, 20]);
    assert.equal(run.frames, 0);
    assert.equal(run.shown, undefined);
  });
});

describe('the first frame of each drag, on the move counters', () => {
  afterEach(() => {
    delete globalThis.window;
    delete globalThis.requestAnimationFrame;
  });

  it('takes the moves the drag started and the GPU time of its frames from the page', async () => {
    page({ counted: true });
    const run = await dragRun([PATH, 1000]);
    assert.deepEqual(run.moves, [{ ...DRAG_BEHIND_DRAG, n: 2 }]);
    assert.ok(run.gpu.after.moving.frames > run.gpu.before.moving.frames);
  });

  it('has no moves to tell from a build before the counters', async () => {
    page();
    const run = await dragRun([PATH, 1000]);
    assert.equal(run.moves, null);
    assert.deepEqual(run.gpu, { before: null, after: null });
  });

  const profiled = (runs) => {
    const checks = [];
    const log = mock.method(console, 'log', () => undefined);
    try {
      dragMoves('desktop', runs, (name, ok, detail) => checks.push({ name, ok, detail }));
      return { checks, logged: log.mock.calls.map((call) => call.arguments[0]) };
    } finally {
      log.mock.restore();
    }
  };
  const run = (moves) => ({
    moves,
    gpu: { before: spent(2), after: spent(5) },
  });

  it('passes drags whose first frame came at once or behind the frames of a drag, and tells their GPU time', () => {
    const { checks, logged } = profiled([
      run([{ ...WALK_AT_ONCE, source: 'drag', tier: 'beautiful' }]),
      run([DRAG_BEHIND_DRAG]),
    ]);
    assert.deepEqual(
      checks.map(({ name, ok }) => ({ name, ok })),
      [{ name: 'on a desktop: no drag waited for the GPU behind frames at rest', ok: true }],
    );
    assert.deepEqual(logged, [
      'drag   on a desktop: GPU time of a frame while dragging moving 6 × 1100.0 ms',
    ]);
  });

  it('fails a drag held for the GPU behind a frame at rest, and a drag that started no move', () => {
    const held = profiled([run([DRAG_BEHIND_DRAG]), run([DRAG_BEHIND_REST])]).checks[0];
    assert.equal(held.ok, false);
    assert.match(held.detail, /; drag: first frame in 114 turns.*no frame of a move on it$/);
    assert.equal(profiled([run([])]).checks[0].ok, false);
    assert.equal(profiled([run([DRAG_BEHIND_DRAG]), run(null)]).checks[0].ok, false);
  });

  it('skips the check for a build before the move counters', () => {
    const { checks, logged } = profiled([{ moves: null, gpu: { before: null, after: null } }]);
    assert.deepEqual(checks, []);
    assert.deepEqual(logged, [
      'drag   on a desktop: GPU time of a frame while dragging not measured',
      "skip  on a desktop: the drags' move counters: a build before them",
    ]);
  });
});
