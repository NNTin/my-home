import {
  type HomeActor,
  type HomeModel,
  type SpotPlacement,
  type SpotPosture,
} from '@my-home/shared';
import { activitySpots } from '@my-home/shared/activity-spots';
import { actorLevel, type LevelView } from '../actors/levels';
import type { WalkWorld } from '../walk/world';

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
  stand: { lift: 0, tilt: 0 },
  sit: { lift: -0.35, tilt: 0 },
  lie: { lift: 0.62, tilt: -Math.PI / 2 },
} as const;

export function movingOf(
  model: Pick<HomeModel, 'id' | 'apartments' | 'levels' | 'rooms' | 'spots' | 'agents'> & {
    actors?: readonly HomeActor[] | undefined;
  },
  placements: readonly SpotPlacement[],
  world: WalkWorld | undefined,
) {
  return {
    id: model.id,
    actors: model.actors,
    agents: placedAgents(model, placements),
    ...(world && { world }),
  };
}
