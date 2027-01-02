import type { DeviceClass } from '@my-home/shared';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BoxGeometry,
  CapsuleGeometry,
  MeshStandardMaterial,
  SphereGeometry,
  type BufferGeometry,
  type InstancedMesh,
  type Mesh,
} from 'three';
import type { LevelView } from '../actors/levels';
import type { LoadedModel } from '../models/instance';
import { RestingPerson, usePersonModel } from './person-figure';
import {
  agentPose,
  FIGURE,
  FIGURE_PARTS,
  figureParts,
  PART_MATERIAL,
  type AgentPose,
  type FigurePart,
  type PlacedAgent,
} from './figure';

const BODY_COLOUR = '#5b7fa6';
const HEAD_COLOUR = '#d9dde3';
const VISOR_COLOUR = '#24303d';

export type Materials = Record<'body' | 'head' | 'visor', MeshStandardMaterial>;
export type Geometries = Record<FigurePart, BufferGeometry>;
export type PartMeshes = Partial<Record<FigurePart, Mesh>>;

export function figureGeometries(): Geometries {
  const arm = new CapsuleGeometry(FIGURE.arm.radius, FIGURE.arm.length, 3, 8);
  return {
    body: new CapsuleGeometry(FIGURE.radius, FIGURE.body, 4, 12),
    head: new SphereGeometry(FIGURE.head, 16, 12),
    visor: new BoxGeometry(...FIGURE.visor),
    'left-arm': arm,
    'right-arm': arm,
  };
}

export function useFigureGeometries(): Geometries {
  const geometries = useMemo(() => figureGeometries(), []);
  useEffect(
    () => () => new Set(Object.values(geometries)).forEach((g) => g.dispose()),
    [geometries],
  );
  return geometries;
}

export function figureMaterials(): Materials {
  return {
    body: new MeshStandardMaterial({ color: BODY_COLOUR, roughness: 0.7 }),
    head: new MeshStandardMaterial({ color: HEAD_COLOUR, roughness: 0.5 }),
    visor: new MeshStandardMaterial({ color: VISOR_COLOUR, roughness: 0.3 }),
  };
}

export function useFigureMaterials(): Materials {
  const materials = useMemo(() => figureMaterials(), []);
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);
  return materials;
}

export function FigureMeshes({
  materials,
  geometries,
  meshes,
}: {
  materials: Materials;
  geometries: Geometries;
  meshes: PartMeshes;
}) {
  return (
    <>
      {FIGURE_PARTS.map((part) => (
        <mesh
          key={part}
          name={part}
          geometry={geometries[part]}
          material={materials[PART_MATERIAL[part]]}
          matrixAutoUpdate={false}
          ref={(node: Mesh | null) => {
            if (node) meshes[part] = node;
            else delete meshes[part];
          }}
        />
      ))}
    </>
  );
}

export type Instances = Partial<Record<FigurePart, InstancedMesh>>;

export function FadingFigure({
  materials,
  geometries,
  meshes,
  faded,
}: {
  materials: Materials;
  geometries: Geometries;
  meshes: PartMeshes;
  faded(materials: Materials | null): void;
}) {
  const own = useMemo(() => {
    const copy = figureMaterials();
    for (const key of ['body', 'head', 'visor'] as const) {
      copy[key].copy(materials[key]);
      copy[key].transparent = true;
      copy[key].depthWrite = false;
    }
    return copy;
  }, [materials]);
  const tell = useRef(faded);
  useEffect(() => {
    tell.current = faded;
  });
  useEffect(() => {
    tell.current(own);
    return () => {
      tell.current(null);
      Object.values(own).forEach((m) => m.dispose());
    };
  }, [own]);
  return <FigureMeshes materials={own} geometries={geometries} meshes={meshes} />;
}

export function InstancedFigures({
  capacity,
  materials,
  geometries,
  instances,
}: {
  capacity: number;
  materials: Materials;
  geometries: Geometries;
  instances: Instances;
}) {
  return (
    <group name="instanced-agents">
      {FIGURE_PARTS.map((part) => (
        <instancedMesh
          key={part}
          name={part}
          args={[geometries[part], materials[PART_MATERIAL[part]], capacity]}
          frustumCulled={false}
          ref={(node: InstancedMesh | null) => {
            if (node) {
              node.count = 0;
              instances[part] = node;
            } else delete instances[part];
          }}
        />
      ))}
    </group>
  );
}

function AgentFigure({
  pose,
  materials,
  geometries,
  person,
}: {
  pose: AgentPose;
  materials: Materials;
  geometries: Geometries;
  person: LoadedModel | undefined;
}) {
  const [meshes] = useState<PartMeshes>(() => ({}));
  useLayoutEffect(() => {
    const parts = figureParts(pose.posture);
    for (const part of FIGURE_PARTS) meshes[part]?.matrix.copy(parts[part]);
  }, [pose.posture, meshes]);
  return (
    <group
      position={pose.position}
      rotation={[0, pose.yaw, 0]}
      userData={{ agent: pose.id, overlay: true }}
      name={pose.name}
    >
      {person ? (
        <RestingPerson loaded={person} posture={pose.posture} />
      ) : (
        <FigureMeshes materials={materials} geometries={geometries} meshes={meshes} />
      )}
    </group>
  );
}

export function AgentFigures({
  agents,
  levels,
  visibility,
  device,
}: {
  agents: readonly PlacedAgent[] | undefined;
  levels: LevelView['levels'];
  visibility?: Pick<LevelView, 'maxLevelIndex' | 'hiddenLevels'> | undefined;
  device?: DeviceClass | undefined;
}) {
  const materials = useFigureMaterials();
  const geometries = useFigureGeometries();
  const person = usePersonModel(device);
  const view: LevelView = {
    levels,
    maxLevelIndex: visibility?.maxLevelIndex ?? levels.length,
    hiddenLevels: visibility?.hiddenLevels ?? [],
  };
  const poses = (agents ?? []).map((agent) => agentPose(agent, view)).filter((p) => p.shown);
  if (poses.length === 0) return null;
  return (
    <group name="agents">
      {poses.map((pose) => (
        <AgentFigure
          key={pose.id}
          pose={pose}
          materials={materials}
          geometries={geometries}
          person={person}
        />
      ))}
    </group>
  );
}
