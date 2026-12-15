import type { PlanPoint } from './match';
import type { TrajectoryFit, TrajectoryInput } from './trajectory-fit';
import type { WalkingPose, WalkingView } from './trajectory-views';
import type { AlignmentAdjustment } from './walk-alignment';
import type { RoomReason } from './walk-rooms';

export type TrackingStatus = 'pending' | 'start' | 'position' | 'tracking' | 'lost';

export interface TrackedPose extends PlanPoint {
  yaw: number | null;
  room: string | null;
  lastRoom?: string;
  roomReason?: RoomReason;
  status: 'start' | 'position' | 'tracking';
}

export interface Work {
  input: TrajectoryInput;
  hinted: boolean;
  capture: WalkingPose;
  withheld: WalkingView[];
  tail: WalkingPose[];
  generation: number;
}

export interface TrackingDecision {
  t: number;
  status: TrackingStatus;
  best: TrajectoryFit | undefined;
  margin: number | undefined;
  position: TrackedPose | null;
  adjustment?: AlignmentAdjustment;
  verification?:
    | 'later views'
    | 'the start refined'
    | 'independent views'
    | 'needs later views'
    | 'retained on later views'
    | 'retained on the walk'
    | 'held while standing still';
}
