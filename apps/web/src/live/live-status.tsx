import { placementStatus, type PlacedStatus, type SpotPlacement } from '@my-home/shared';
import {
  SERVICE_STATUS,
  type LiveStatus,
  type LiveStatusState,
  type ServiceStatus,
} from '@my-home/shared/live';
import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three';
import { actorLevel, type LevelView } from '../actors/levels';
import { chunkLoaded } from '../published/states';
import { useLiveStatus } from './status-store';

chunkLoaded('live-status');

export type StatusPlacement = SpotPlacement & { elevation?: number | undefined };

export const STATUS_COLOURS: Readonly<Record<LiveStatusState, string>> = {
  ok: '#3fb950',
  degraded: '#d29922',
  down: '#f85149',
  unknown: '#6e7681',
};

const LIGHT_M = 0.02;
const OVERLAY = { overlay: true, statusLights: true };
const WORST: readonly LiveStatusState[] = ['down', 'degraded', 'unknown', 'ok'];

export interface StatusLight extends PlacedStatus {
  state: LiveStatusState;
}

export function statusLights(
  status: readonly LiveStatus[],
  placements: readonly StatusPlacement[],
): StatusLight[] {
  if (status.length === 0) return [];
  const wanted = new Map(status.map((shown) => [shown.statusId, shown.state]));
  const placementIds = new Set(status.map(({ statusId }) => statusId.split('/')[0]));
  return placements
    .filter(({ id }) => placementIds.has(id))
    .flatMap((placement) => placementStatus(placement))
    .flatMap((placed) => {
      const state = wanted.get(placed.id);
      return state === undefined ? [] : [{ ...placed, state }];
    });
}

export function serviceState(
  { statusIds }: ServiceStatus,
  status: readonly LiveStatus[],
): LiveStatusState | undefined {
  const states = status.filter(({ statusId }) => statusIds.includes(statusId)).map((s) => s.state);
  return WORST.find((state) => states.includes(state));
}

export function LiveStatusLights({
  placements,
  levels,
  visibility,
}: {
  placements: readonly StatusPlacement[] | undefined;
  levels: readonly { id: string; index: number; elevation?: number }[];
  visibility?: Pick<LevelView, 'maxLevelIndex' | 'hiddenLevels'> | undefined;
}) {
  const status = useLiveStatus();
  const lights = useMemo(() => statusLights(status, placements ?? []), [status, placements]);
  const invalidate = useThree((s) => s.invalidate);
  const geometry = useMemo(() => new BoxGeometry(LIGHT_M, LIGHT_M, LIGHT_M), []);
  const material = useMemo(() => new MeshBasicMaterial({ toneMapped: false }), []);
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  const mesh = useRef<InstancedMesh>(null);

  useLayoutEffect(() => {
    const node = mesh.current;
    if (!node) return;
    const view: LevelView = {
      levels: levels.map((level) => ({ ...level, elevation: level.elevation ?? 0 })),
      maxLevelIndex: visibility?.maxLevelIndex ?? levels.length,
      hiddenLevels: visibility?.hiddenLevels ?? [],
    };
    const matrix = new Matrix4();
    const colour = new Color();
    lights.forEach((light, index) => {
      const { shown, elevation } = actorLevel(light.levelId, view);
      if (shown) matrix.makeTranslation(light.x, elevation + light.y, light.z);
      else matrix.makeScale(0, 0, 0);
      node.setMatrixAt(index, matrix);
      node.setColorAt(index, colour.set(STATUS_COLOURS[light.state]));
    });
    node.instanceMatrix.needsUpdate = true;
    if (node.instanceColor) node.instanceColor.needsUpdate = true;
    node.computeBoundingSphere();
    invalidate();
  }, [lights, levels, visibility, invalidate]);

  if (lights.length === 0) return null;
  return (
    <instancedMesh
      key={lights.length}
      ref={mesh}
      args={[geometry, material, lights.length]}
      userData={OVERLAY}
      frustumCulled={false}
    />
  );
}

export function LiveStatusList() {
  const status = useLiveStatus();
  const shown = SERVICE_STATUS.flatMap((service) => {
    const state = serviceState(service, status);
    return state === undefined ? [] : [{ service, state }];
  });
  if (shown.length === 0) return null;
  return (
    <ul className="live-roster" data-testid="live-status" aria-label="Services">
      {shown.map(({ service, state }) => (
        <li key={service.service} data-service={service.service} data-state={state}>
          {`${service.label}: ${state}`}
        </li>
      ))}
    </ul>
  );
}
