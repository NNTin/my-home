import { useEffect, useMemo } from 'react';
import { MeshStandardMaterial } from 'three';
import type { LevelView } from '../actors/levels';
import { agentPose, FIGURE, type AgentPose, type PlacedAgent } from './figure';

const BODY_COLOUR = '#5b7fa6';
const HEAD_COLOUR = '#d9dde3';
const VISOR_COLOUR = '#24303d';

export type Materials = Record<'body' | 'head' | 'visor', MeshStandardMaterial>;

export function FigureBody({
  posture,
  materials,
}: {
  posture: AgentPose['posture'];
  materials: Materials;
}) {
  const { lift, tilt } = FIGURE[posture];
  const bodyY = FIGURE.radius + FIGURE.body / 2;
  const headY = FIGURE.radius * 2 + FIGURE.body + FIGURE.head;
  return (
    <group position={[0, lift, 0]} rotation={[tilt, 0, 0]}>
      <mesh position={[0, bodyY, 0]} material={materials.body}>
        <capsuleGeometry args={[FIGURE.radius, FIGURE.body, 4, 12]} />
      </mesh>
      <mesh position={[0, headY, 0]} material={materials.head}>
        <sphereGeometry args={[FIGURE.head, 16, 12]} />
      </mesh>
      <mesh position={[0, headY, -FIGURE.head]} material={materials.visor}>
        <boxGeometry args={[0.16, 0.05, 0.05]} />
      </mesh>
    </group>
  );
}

function AgentFigure({ pose, materials }: { pose: AgentPose; materials: Materials }) {
  return (
    <group
      position={pose.position}
      rotation={[0, pose.yaw, 0]}
      userData={{ agent: pose.id, overlay: true }}
      name={pose.name}
    >
      <FigureBody posture={pose.posture} materials={materials} />
    </group>
  );
}

export function useFigureMaterials(): Materials {
  const materials = useMemo<Materials>(
    () => ({
      body: new MeshStandardMaterial({ color: BODY_COLOUR, roughness: 0.7 }),
      head: new MeshStandardMaterial({ color: HEAD_COLOUR, roughness: 0.5 }),
      visor: new MeshStandardMaterial({ color: VISOR_COLOUR, roughness: 0.3 }),
    }),
    [],
  );
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);
  return materials;
}

export function AgentFigures({
  agents,
  levels,
  visibility,
}: {
  agents: readonly PlacedAgent[] | undefined;
  levels: LevelView['levels'];
  visibility?: Pick<LevelView, 'maxLevelIndex' | 'hiddenLevels'> | undefined;
}) {
  const materials = useFigureMaterials();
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
        <AgentFigure key={pose.id} pose={pose} materials={materials} />
      ))}
    </group>
  );
}
