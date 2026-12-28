import { z } from 'zod';
import { SPOT_ACTIVITIES, SPOT_POSTURES } from '../catalog/spot-kinds';
import { HomeAgent, SPOT_CAPACITY_MAX, SpotId } from './actors';
import { placementSpots, type SpotPlacement } from './agent-spots';
import { LevelId, PlacementId, RoomId } from './dimensions';
import { insideOutline, type HomeModel } from './home-model';

export const ActivitySpot = z
  .strictObject({
    id: SpotId,
    levelId: LevelId,
    roomId: RoomId.nullable(),
    at: z.strictObject({ x: z.number(), z: z.number() }),
    yaw: z.number(),
    posture: z.enum(SPOT_POSTURES),
    activity: z.enum(SPOT_ACTIVITIES),
    placementId: PlacementId.optional(),
    capacity: z.number().int().min(1).max(SPOT_CAPACITY_MAX),
  })
  .meta({
    id: 'ActivitySpot',
    description: 'Where an agent stands, sits or lies to do something.',
  });
export type ActivitySpot = z.infer<typeof ActivitySpot>;

export const AgentSpotsResponse = z
  .strictObject({
    spots: z.array(ActivitySpot),
    agents: z.array(HomeAgent),
  })
  .superRefine(({ spots }, ctx) => {
    const seen = new Set<string>();
    spots.forEach((spot, i) => {
      if (seen.has(spot.id))
        ctx.addIssue({
          code: 'custom',
          path: ['spots', i, 'id'],
          message: `Duplicate spot "${spot.id}"`,
        });
      seen.add(spot.id);
    });
  })
  .meta({ id: 'AgentSpotsResponse' });
export type AgentSpotsResponse = z.infer<typeof AgentSpotsResponse>;

export type SpotModel = Pick<HomeModel, 'apartments' | 'levels' | 'rooms' | 'spots' | 'agents'>;

export interface SpotIssue {
  spotId: string;
  message: string;
}

const roomOf = (model: SpotModel, levelId: string, x: number, z: number): RoomId | null =>
  model.rooms.find((r) => r.levelId === levelId && insideOutline(x, z, r.outline))?.id ?? null;

export function agentRooms(model: SpotModel): Set<string> {
  const digital = new Set(model.apartments.filter((a) => a.kind === 'digital').map((a) => a.id));
  return new Set(
    model.rooms.filter((r) => r.apartmentId && digital.has(r.apartmentId)).map((r) => r.id),
  );
}

export function activitySpots(
  model: SpotModel,
  placements: readonly SpotPlacement[],
): ActivitySpot[] {
  const rooms = agentRooms(model);
  const derived = placements.flatMap(placementSpots).map((spot): ActivitySpot => ({
    id: spot.id,
    levelId: LevelId.parse(spot.levelId),
    roomId: roomOf(model, spot.levelId, spot.x, spot.z),
    at: { x: spot.x, z: spot.z },
    yaw: spot.yaw,
    posture: spot.posture,
    activity: spot.activity,
    placementId: PlacementId.parse(spot.placementId),
    capacity: 1,
  }));
  const explicit = (model.spots ?? []).map((spot): ActivitySpot => ({
    id: spot.id,
    levelId: spot.levelId,
    roomId: roomOf(model, spot.levelId, spot.at.x.value, spot.at.z.value),
    at: { x: spot.at.x.value, z: spot.at.z.value },
    yaw: (spot.yaw.value * Math.PI) / 180,
    posture: spot.posture,
    activity: spot.activity,
    capacity: spot.capacity ?? 1,
  }));
  return [...derived, ...explicit].filter((spot) => spot.roomId && rooms.has(spot.roomId));
}

export function agentSpots(
  model: SpotModel,
  placements: readonly SpotPlacement[],
): AgentSpotsResponse {
  return { spots: activitySpots(model, placements), agents: model.agents ?? [] };
}

export function homeSpotIssues(model: SpotModel): SpotIssue[] {
  const explicit = new Set((model.spots ?? []).map((spot) => spot.id));
  return [
    ...(model.spots ?? []).flatMap((spot) =>
      roomOf(model, spot.levelId, spot.at.x.value, spot.at.z.value)
        ? []
        : [{ spotId: spot.id, message: 'In no room of its level' }],
    ),
    ...(model.agents ?? []).flatMap((agent) =>
      agent.spot.includes(':') || explicit.has(agent.spot)
        ? []
        : [{ spotId: agent.spot, message: `Agent "${agent.id}" stands at no spot` }],
    ),
  ];
}

export function spotIssues(
  model: SpotModel,
  placements: readonly Pick<SpotPlacement, 'id' | 'levelId'>[],
  { spots, agents }: AgentSpotsResponse,
): SpotIssue[] {
  const issues: SpotIssue[] = [];
  const levels = new Set(model.levels.map((l) => l.id));
  const pieces = new Map(placements.map((p) => [p.id, p]));
  const seen = new Set<string>();
  for (const spot of spots) {
    const issue = (message: string) => issues.push({ spotId: spot.id, message });
    if (seen.has(spot.id)) issue('Duplicate spot id');
    seen.add(spot.id);
    if (!levels.has(spot.levelId)) issue(`Unknown level "${spot.levelId}"`);
    const piece = spot.placementId === undefined ? undefined : pieces.get(spot.placementId);
    if (spot.placementId !== undefined && !piece) issue(`Unknown placement "${spot.placementId}"`);
    if (piece && piece.levelId !== spot.levelId) issue('On another level than its placement');
    const room = roomOf(model, spot.levelId, spot.at.x, spot.at.z);
    if (!room) issue('In no room of its level');
    else if (room !== spot.roomId) issue(`In room "${room}", not "${spot.roomId ?? ''}"`);
  }
  for (const agent of agents)
    if (!seen.has(agent.spot))
      issues.push({ spotId: agent.spot, message: `Agent "${agent.id}" stands at no spot` });
  return issues;
}
