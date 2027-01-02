import { describe, expect, it } from 'vitest';
import { report, setup } from '../test/governorRig';
import { KEPT_MOVES, type FrameKind } from './frameWork';
import { SETTLE_MS } from './governor';

const onGpu = (kind: FrameKind, interactive = false) => ({
  kind,
  interactive,
  ms: undefined as number | undefined,
});

describe('the kind of each frame', () => {
  it('is moving while a source moves the view, refine for the refined frame, and at rest otherwise', () => {
    const { governor, advance, frame } = setup({ setting: 'auto', ready: true });
    expect(governor.frameKind).toBe('rest');
    governor.setMoving('live', true);
    expect(governor.frameKind).toBe('moving');
    governor.setMoving('live', false);
    governor.setMoving('orbit', true);
    frame(16);
    governor.setMoving('orbit', false);
    advance(SETTLE_MS);
    expect(governor.frameStarted()).toBe('beautiful');
    expect(governor.frameKind).toBe('refine');
    governor.frameDrawn(report());
    expect(governor.frameKind).toBe('rest');
  });
});

describe('the moves a person makes', () => {
  it('counts the turns to the first frame of each, what held them, its tier, and the frames on the GPU at its start', () => {
    const { governor, advance } = setup();
    governor.setMoving('live', true);
    expect(governor.moves.turn({})).toBeUndefined();
    governor.setMoving('walk', true);
    governor.setMoving('orbit', true);
    const capture = onGpu('captures');
    let looked = 0;
    const gpu = {
      onGpu: () => {
        looked += 1;
        return [capture, onGpu('moving')];
      },
    };
    governor.moves.turn(gpu)?.hold('compile');
    advance(16);
    governor.moves.turn(gpu)?.hold('gpu');
    advance(16);
    governor.moves.turn(gpu)?.admitted('fast');
    expect(governor.moves.turn(gpu)).toBeUndefined();
    expect(looked).toBe(1);
    capture.ms = 61.25;
    expect(governor.perf().moves).toEqual([
      {
        n: 1,
        source: 'walk',
        at: 0,
        onGpu: [
          { kind: 'captures', interactive: false, ms: 61.3 },
          { kind: 'moving', interactive: false, ms: null },
        ],
        turns: 3,
        held: { compile: 1, gpu: 1 },
        tier: 'fast',
        firstMs: 32,
      },
    ]);
    governor.setMoving('walk', false);
    governor.setMoving('orbit', false);
    governor.setMoving('drag', true);
    expect(governor.perf().moves.at(-1)).toMatchObject({
      n: 2,
      source: 'drag',
      at: 32,
      turns: 0,
      tier: null,
      firstMs: null,
    });
  });

  it('keeps the last moves only', () => {
    const { governor } = setup();
    for (let move = 0; move < KEPT_MOVES + 3; move += 1) {
      governor.setMoving('orbit', true);
      governor.setMoving('orbit', false);
    }
    const moves = governor.perf().moves;
    expect(moves).toHaveLength(KEPT_MOVES);
    expect(moves[0]?.n).toBe(4);
  });
});
