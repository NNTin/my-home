import type { DoorSwing } from '@my-home/shared';
import { rosterName, type LiveEntity } from '@my-home/shared/live';
import { useMemo, type ReactNode } from 'react';
import { useLiveEntities } from '../live-feed/feed';
import { figureKind, type FigureKind } from '../live-feed/figures';
import { colourOf } from '../live-feed/glide';
import { MapDoors } from './live-doors';

const NO_SWINGS: readonly DoorSwing[] = [];
const NO_ENTITIES: readonly LiveEntity[] = [];

export function markerStyle(quality: LiveEntity['quality']) {
  return {
    tracked: quality !== undefined,
    limited: quality?.state === 'limited',
  };
}

export function useMarked(): readonly LiveEntity[] {
  const entities = useLiveEntities();
  return useMemo(() => {
    const marked = entities.filter(({ category }) => category !== 'pet');
    return marked.length ? marked : NO_ENTITIES;
  }, [entities]);
}

const ROSTER_TEXT = {
  walking: 'Someone is walking here',
  tracked: 'Someone is here',
  limited: 'Someone is here, position uncertain',
};

export const agentName = ({ agent }: Pick<LiveEntity, 'agent'>) =>
  agent ? rosterName(agent.slot) : 'An agent';

export function rosterText({
  category,
  quality,
  agent,
}: Pick<LiveEntity, 'category' | 'quality' | 'agent'>) {
  const { tracked, limited } = markerStyle(quality);
  if (category === 'agent') return `${agentName({ agent })} is working here`;
  if (category !== 'person') return 'Something is moving here';
  return ROSTER_TEXT[limited ? 'limited' : tracked ? 'tracked' : 'walking'];
}

export function spotNames(entities: readonly LiveEntity[]): Map<string, string> {
  const atSpot = new Map<string, LiveEntity[]>();
  for (const entity of entities) {
    if (!entity.agent) continue;
    const key = `${entity.pose.levelId ?? ''} ${entity.agent.spotId}`;
    atSpot.set(key, [...(atSpot.get(key) ?? []), entity]);
  }
  const names = new Map<string, string>();
  for (const sharing of atSpot.values()) {
    const queue = sharing.sort((a, b) => (a.agent?.slot ?? 0) - (b.agent?.slot ?? 0));
    const [front] = queue;
    if (front) names.set(front.entityId, queue.map(agentName).join(', '));
  }
  return names;
}

function headingCone(x: number, z: number, yaw: number, length: number): string {
  const side = (turn: number) =>
    `${(x - Math.sin(yaw + turn) * length).toFixed(2)} ${(z - Math.cos(yaw + turn) * length).toFixed(2)}`;
  return `M${x.toFixed(2)} ${z.toFixed(2)}L${side(0.5)}L${side(-0.5)}Z`;
}

const MAP_ICON: Record<FigureKind, (x: number, z: number, metre: number) => ReactNode> = {
  'phone-holder': (x, z, metre) => (
    <rect x={x - 2 * metre} y={z - 3.4 * metre} width={4 * metre} height={6.8 * metre} rx={metre} />
  ),
  walker: (x, z, metre) => (
    <>
      <ellipse cx={x - 1.7 * metre} cy={z - 0.9 * metre} rx={1.3 * metre} ry={2.6 * metre} />
      <ellipse cx={x + 1.7 * metre} cy={z + 0.9 * metre} rx={1.3 * metre} ry={2.6 * metre} />
    </>
  ),
  person: (x, z, metre) => <circle cx={x} cy={z} r={3 * metre} />,
  thing: (x, z, metre) => <circle cx={x} cy={z} r={3 * metre} />,
};

export function MapLive({
  levelId,
  groundLevelId,
  metre,
  swings = NO_SWINGS,
  turn: turnText = 0,
}: {
  levelId: string;
  groundLevelId: string | undefined;
  metre: number;
  swings?: readonly DoorSwing[];
  turn?: number | undefined;
}) {
  const entities = useMarked();
  const here = entities.filter(({ pose }) => (pose.levelId ?? groundLevelId) === levelId);
  const names = spotNames(here);
  const marks = here.map((entity) => {
    const { entityId, pose, quality } = entity;
    const { x, z } = pose.position;
    const colour = colourOf(entityId);
    const { tracked, limited } = markerStyle(quality);
    const kind = figureKind(entity);
    const turn = pose.yaw === undefined ? 0 : (-pose.yaw * 180) / Math.PI;
    return (
      <g
        key={entityId}
        className="map-live"
        data-entity={entityId}
        data-figure={kind}
        style={{ fill: colour }}
        opacity={limited ? 0.4 : 1}
      >
        {pose.yaw !== undefined && <path d={headingCone(x, z, pose.yaw, 1.2)} opacity={0.5} />}
        <g transform={`rotate(${turn.toFixed(1)} ${x.toFixed(2)} ${z.toFixed(2)})`}>
          {MAP_ICON[kind](x, z, metre)}
        </g>
        {tracked && (
          <circle cx={x} cy={z} r={5 * metre} fill="none" stroke={colour} strokeWidth={metre} />
        )}
        {entity.category === 'agent' && (
          <>
            <title>{rosterText(entity)}</title>
            {names.has(entityId) && (
              <text
                className="map-live-name"
                x={x + 4 * metre}
                y={z + 2 * metre}
                fontSize={7 * metre}
                strokeWidth={2 * metre}
                transform={`rotate(${(-turnText).toFixed(2)} ${x.toFixed(2)} ${z.toFixed(2)})`}
                data-name
              >
                {names.get(entityId)}
              </text>
            )}
          </>
        )}
      </g>
    );
  });
  return (
    <>
      <MapDoors levelId={levelId} swings={swings} metre={metre} />
      {marks}
    </>
  );
}
