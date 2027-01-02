import type { OnGpuFrame } from '../quality/frameWork';
import type { FrameGovernor, FrameReport, Tier } from '../quality/governor';

export type FrameTurnResult = 'held' | 'behind' | 'drawn';

export interface FrameTurn {
  compiling(): boolean;
  gpuBehind(background: boolean): boolean;
  again(): void;
  draw(tier: Tier): FrameReport;
  onGpu?(): readonly OnGpuFrame[];
}

type Governed = Pick<
  FrameGovernor,
  'interactive' | 'frameHeld' | 'frameStarted' | 'frameDrawn' | 'moves'
>;

export function frameTurn(governor: Governed, turn: FrameTurn): FrameTurnResult {
  const move = governor.moves.turn(turn);
  if (turn.compiling()) {
    governor.frameHeld();
    move?.hold('compile');
    return 'held';
  }
  if (turn.gpuBehind(!governor.interactive)) {
    turn.again();
    move?.hold('gpu');
    return 'behind';
  }
  const tier = governor.frameStarted();
  move?.admitted(tier);
  governor.frameDrawn(turn.draw(tier));
  return 'drawn';
}
