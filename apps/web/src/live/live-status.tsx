import { placementStatus, type PlacedStatus, type SpotPlacement } from '@my-home/shared';
import {
  SERVICE_STATUS,
  worstState,
  type LiveStatus,
  type LiveStatusState,
  type ServiceStatus,
} from '@my-home/shared/live';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  InstancedMesh,
  type Material,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three';
import { actorLevel, type LevelView } from '../actors/levels';
import { chunkLoaded } from '../published/states';
import { useLiveStatus } from './status-store';
import { useFrameRequest } from '../graphics/frameRequests';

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
  return worstState(
    status.filter(({ statusId }) => statusIds.includes(statusId)).map((s) => s.state),
  );
}

const TINT_OPACITY = 0.6;
const TINT_LIFT_M = 0.003;
const UP = new Vector3(0, 1, 0);

type Place = (light: StatusLight, elevation: number, matrix: Matrix4) => void;

const atLight: Place = (light, elevation, matrix) => {
  matrix.makeTranslation(light.x, elevation + light.y, light.z);
};

const overScreen: Place = (light, elevation, matrix) => {
  const [width, height] = light.size ?? [0, 0];
  const r = light.rotationY;
  matrix.compose(
    new Vector3(
      light.x + Math.sin(r) * TINT_LIFT_M,
      elevation + light.y,
      light.z + Math.cos(r) * TINT_LIFT_M,
    ),
    new Quaternion().setFromAxisAngle(UP, r),
    new Vector3(width, height, 1),
  );
};

export const isTint = (light: StatusLight) => light.kind === 'screen' && light.size !== undefined;

function StatusInstances({
  lights,
  levels,
  visibility,
  geometry,
  material,
  place,
}: {
  lights: readonly StatusLight[];
  levels: readonly { id: string; index: number; elevation?: number }[];
  visibility: Pick<LevelView, 'maxLevelIndex' | 'hiddenLevels'> | undefined;
  geometry: BufferGeometry;
  material: Material;
  place: Place;
}) {
  const invalidate = useFrameRequest('live-status');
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
      if (shown) place(light, elevation, matrix);
      else matrix.makeScale(0, 0, 0);
      node.setMatrixAt(index, matrix);
      node.setColorAt(index, colour.set(STATUS_COLOURS[light.state]));
    });
    node.instanceMatrix.needsUpdate = true;
    if (node.instanceColor) node.instanceColor.needsUpdate = true;
    node.computeBoundingSphere();
    invalidate();
  }, [lights, levels, visibility, invalidate, place]);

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
  const dots = useMemo(() => lights.filter((light) => !isTint(light)), [lights]);
  const tints = useMemo(() => lights.filter(isTint), [lights]);
  const parts = useMemo(
    () => ({
      dot: new BoxGeometry(LIGHT_M, LIGHT_M, LIGHT_M),
      lit: new MeshBasicMaterial({ toneMapped: false }),
      face: new PlaneGeometry(1, 1),
      tint: new MeshBasicMaterial({
        toneMapped: false,
        transparent: true,
        opacity: TINT_OPACITY,
        depthWrite: false,
      }),
    }),
    [],
  );
  useEffect(
    () => () => {
      for (const part of Object.values(parts)) part.dispose();
    },
    [parts],
  );
  const shared = { levels, visibility };
  return (
    <>
      <StatusInstances
        {...shared}
        lights={dots}
        geometry={parts.dot}
        material={parts.lit}
        place={atLight}
      />
      <StatusInstances
        {...shared}
        lights={tints}
        geometry={parts.face}
        material={parts.tint}
        place={overScreen}
      />
    </>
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
