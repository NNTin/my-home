import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { linksTold, noLinks } from './drag-profile.mjs';
import { dragRun } from './perf-drag.mjs';

function page({ onMove = () => {}, tallied = true, drawEvery = 1 } = {}) {
  const state = { frames: 0, programs: 40, late: [], at: [1, 2] };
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
    }),
    __myHomeDrag: {
      begin: () => 'item-1',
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
