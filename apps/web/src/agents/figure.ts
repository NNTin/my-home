import type { HomeModel, SpotActivity, SpotPlacement, SpotPosture } from '@my-home/shared';
import { activitySpots } from '@my-home/shared/activity-spots';
import { Matrix4 } from 'three';
import { actorLevel, type LevelView } from '../actors/levels';

export interface PlacedAgent {
  id: string;
  name: string;
  spotId: string;
  levelId: string;
  x: number;
  z: number;
  yaw: number;
  posture: SpotPosture;
}

export interface AgentPose {
  id: string;
  name: string;
  shown: boolean;
  position: [number, number, number];
  yaw: number;
  posture: SpotPosture;
}

const NONE: readonly PlacedAgent[] = [];

export function placedAgents(
  model: Pick<HomeModel, 'apartments' | 'levels' | 'rooms' | 'spots' | 'agents'>,
  placements: readonly SpotPlacement[],
): readonly PlacedAgent[] {
  const agents = model.agents ?? [];
  if (agents.length === 0) return NONE;
  const spots = new Map(activitySpots(model, placements).map((spot) => [spot.id, spot]));
  return agents.flatMap((agent): PlacedAgent[] => {
    const spot = spots.get(agent.spot);
    if (!spot) return [];
    return [
      {
        id: agent.id,
        name: agent.name,
        spotId: spot.id,
        levelId: spot.levelId,
        x: spot.at.x,
        z: spot.at.z,
        yaw: spot.yaw,
        posture: spot.posture,
      },
    ];
  });
}

export function agentPose(agent: PlacedAgent, view: LevelView): AgentPose {
  const { shown, elevation } = actorLevel(agent.levelId, view);
  return {
    id: agent.id,
    name: agent.name,
    shown,
    position: [agent.x, elevation, agent.z],
    yaw: agent.yaw,
    posture: agent.posture,
  };
}

export const FIGURE = {
  radius: 0.17,
  body: 0.8,
  head: 0.12,
  visor: [0.16, 0.05, 0.05],
  arm: { radius: 0.045, length: 0.42, shoulderX: 0.215, shoulderY: 1.04 },
  stand: { lift: 0, tilt: 0 },
  sit: { lift: -0.35, tilt: 0 },
  lie: { lift: 0.62, tilt: -Math.PI / 2 },
} as const;

export const FIGURE_STATES = ['walk', 'stand', 'sit', 'type', 'lie', 'leave'] as const;
export type FigureState = (typeof FIGURE_STATES)[number];

export const FIGURE_PARTS = ['body', 'head', 'visor', 'left-arm', 'right-arm'] as const;
export type FigurePart = (typeof FIGURE_PARTS)[number];
export const PART_MATERIAL: Record<FigurePart, 'body' | 'head' | 'visor'> = {
  body: 'body',
  head: 'head',
  visor: 'visor',
  'left-arm': 'body',
  'right-arm': 'body',
};

export type IdleLoop = 'type' | 'read' | 'nod';

export const STRIDE = 0.7;
export const BOB = 0.04;
export const LOOP_FPS = 10;
export const WALK_FPS = 30;

export function figureState({
  posture,
  activity,
  walking,
  leaving,
}: {
  posture: SpotPosture;
  activity?: SpotActivity | undefined;
  walking: boolean;
  leaving: boolean;
}): FigureState {
  if (leaving) return 'leave';
  if (walking) return 'walk';
  if (posture === 'sit' && activity === 'code') return 'type';
  return posture;
}

export function idleLoop(state: FigureState, activity?: SpotActivity): IdleLoop | undefined {
  if (state === 'type') return 'type';
  if (state !== 'sit' && state !== 'stand') return undefined;
  if (activity === 'read') return 'read';
  return activity === 'meet' ? 'nod' : undefined;
}

export interface FigureMotion {
  walked?: number | undefined;
  now?: number | undefined;
  loop?: IdleLoop | undefined;
}

const POSTURE_OF: Record<FigureState, SpotPosture> = {
  walk: 'stand',
  leave: 'stand',
  stand: 'stand',
  sit: 'sit',
  type: 'sit',
  lie: 'lie',
};

const ARMS: Record<FigureState, number> = {
  walk: 0,
  leave: 0,
  stand: 0,
  sit: 0.35,
  type: Math.PI / 2 + 0.1,
  lie: 0,
};

const BODY_Y = FIGURE.radius + FIGURE.body / 2;
const HEAD_Y = FIGURE.radius * 2 + FIGURE.body + FIGURE.head;
const ARM_DROP = FIGURE.arm.length / 2 + FIGURE.arm.radius;
const wave = (now: number, hertz: number, shift = 0) =>
  Math.sin((now / 1000) * hertz * Math.PI * 2 + shift);

const at = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z);
const turn = (angle: number) => new Matrix4().makeRotationX(angle);

export function figureParts(
  state: FigureState,
  { walked = 0, now = 0, loop }: FigureMotion = {},
): Record<FigurePart, Matrix4> {
  const { lift, tilt } = FIGURE[POSTURE_OF[state]];
  const stepping = state === 'walk' || (state === 'leave' && walked > 0);
  const phase = (walked / STRIDE) * Math.PI;
  const bob = stepping ? BOB * Math.abs(Math.sin(phase)) : 0;
  const posture = at(0, lift + bob, 0).multiply(turn(tilt));
  let nod = 0;
  if (loop === 'read') nod = -0.3 + 0.05 * wave(now, 0.4);
  else if (loop === 'nod') nod = -0.15 * Math.max(0, wave(now, 0.6));
  else if (loop === 'type') nod = -0.2;
  const head = posture
    .clone()
    .multiply(at(0, HEAD_Y, 0))
    .multiply(turn(nod));
  const arm = (side: 1 | -1) => {
    let swing = ARMS[state];
    if (stepping) swing = 0.5 * side * Math.sin(phase);
    else if (loop === 'type') swing += 0.06 * wave(now, 3, side > 0 ? 0 : Math.PI);
    else if (loop === 'read') swing = 1.0;
    return posture
      .clone()
      .multiply(at(side * FIGURE.arm.shoulderX, FIGURE.arm.shoulderY, 0))
      .multiply(turn(swing))
      .multiply(at(0, -ARM_DROP, 0));
  };
  return {
    body: posture.clone().multiply(at(0, BODY_Y, 0)),
    head,
    visor: head.clone().multiply(at(0, 0, -FIGURE.head)),
    'left-arm': arm(-1),
    'right-arm': arm(1),
  };
}

export const handOf = (arm: Matrix4) =>
  at(0, -ARM_DROP, 0).premultiply(arm).elements.slice(12, 15) as [number, number, number];
