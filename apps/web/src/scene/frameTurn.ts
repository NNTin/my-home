import type { FrameGovernor, FrameReport, Tier } from '../quality/governor';

export type FrameTurnResult = 'held' | 'behind' | 'drawn';

export interface FrameTurn {
  compiling(): boolean;
  gpuBehind(background: boolean): boolean;
  again(): void;
  draw(tier: Tier): FrameReport;
}

type Governed = Pick<FrameGovernor, 'interactive' | 'frameHeld' | 'frameStarted' | 'frameDrawn'>;

export function frameTurn(governor: Governed, turn: FrameTurn): FrameTurnResult {
  if (turn.compiling()) {
    governor.frameHeld();
    return 'held';
  }
  if (turn.gpuBehind(!governor.interactive)) {
    turn.again();
    return 'behind';
  }
  governor.frameDrawn(turn.draw(governor.frameStarted()));
  return 'drawn';
}
