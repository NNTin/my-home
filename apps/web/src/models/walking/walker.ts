import type { ActorState } from '@my-home/shared';
import type { Actor } from '../../actors/actor';
import type { ActorCommand } from '../../actors/store';
import type { Nav } from './nav';
import type { Behaviour, RestClip, Touch } from './posture';

export const WALK_SPEED = 0.7;
export const RUN_SPEED = 2;
export const RUN_AFTER_SECONDS = 3;
const FULL_TURN = Math.PI * 2;

export interface Spot {
  x: number;
  y: number;
  z: number;
  levelId: string | undefined;
}

export interface Posed extends Spot {
  id: string;
  yaw: number;
  state: ActorState;
  speed: number;
  distance: number;
  progress: number;
  moving: boolean;
  clip?: RestClip;
  reaction: Pick<Touch, 'ear' | 'lean' | 'side'>;
}

export type Command = ActorCommand;

export interface Leg {
  from: Spot;
  to: Spot;
  node: number | undefined;
  jump: boolean;
}

export type Pace = 'walk' | 'run';

export interface Walker {
  actor: Actor;
  at: Spot;
  node: number | undefined;
  yaw: number;
  behaviour: Behaviour;
  legs: Leg[];
  done: number;
  goal: Spot | undefined;
  pending: Spot | undefined;
  waited: number;
  replans: number;
  state: ActorState;
  speed: number;
  distance: number;
  live: boolean;
  pace: Pace;
}

export const yawTowards = (dx: number, dz: number) => Math.atan2(-dx, -dz);

export function turnBetween(from: number, to: number): number {
  const turn = (((to - from) % FULL_TURN) + FULL_TURN) % FULL_TURN;
  return turn > Math.PI ? turn - FULL_TURN : turn;
}

export const spotOf = (nav: Nav, index: number): Spot | undefined => {
  const node = nav.nodes[index];
  return node && { x: node.x, y: node.y, z: node.z, levelId: node.levelId };
};

export const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z, a.y - b.y);

export const legLength = ({ from, to }: Leg) => Math.hypot(to.x - from.x, to.z - from.z);

export const paceFor = (metres: number): Pace =>
  metres / WALK_SPEED < RUN_AFTER_SECONDS ? 'walk' : 'run';
