import { useEffect, useMemo } from 'react';
import { IDENTITY, PART_FINISH, partItems, type DrawGroup } from '../builder/drawList';
import { finishMaterials } from '../finishes/materials';
import { batches, batchMaterial, type Batch } from './batches';
import type { Glow } from '../finishes/glow';
import { MERGED_MESH, MERGED_PIECE, mergeable } from './furnitureBatches';
import { useFrameControl } from './frameControl';
import type { Part, PartState } from '../catalog/types';
import { drawFarWhenSmall } from '../graphics/farDetail';
import { useFrameRequest } from '../graphics/frameRequests';
import { drawByRoom } from './roomCulling';

export const COLLISION_COLOR = '#ff2d2d';
export const SELECTION_COLOR = '#3d8bff';

function glowOf(state: PartState | undefined): Glow | undefined {
  if (state?.colliding) return { color: COLLISION_COLOR, intensity: 0.55 };
  if (state?.selected) return { color: SELECTION_COLOR, intensity: 0.4 };
  return undefined;
}

const NO_GROUP: DrawGroup = { kind: 'placement', id: '' };

export const partBatches = (parts: readonly Part[]): Batch[] =>
  batches(partItems(parts, '', NO_GROUP, IDENTITY));

export function PartsMesh({ parts, state }: { parts: readonly Part[]; state?: PartState }) {
  const meshes = useMemo(() => partBatches(parts), [parts]);
  useEffect(() => () => meshes.forEach((m) => m.geometry.dispose()), [meshes]);
  return <BatchMeshes meshes={meshes} {...(state && { state })} />;
}

function useBatchMaterial() {
  const frame = useFrameControl();
  const materials = frame?.finishes ?? finishMaterials('phone');
  return (m: Batch, glow?: Glow) =>
    m.finish === PART_FINISH && !m.texture
      ? batchMaterial(m.material, glow)
      : materials.material(m.finish, m.material, glow, m.texture);
}

export function MergedMeshes({ meshes }: { meshes: readonly Batch[] }) {
  const material = useBatchMaterial();
  return (
    <>
      {meshes.map((m) => (
        <mesh
          key={m.key}
          ref={drawByRoom}
          geometry={m.geometry}
          material={material(m)}
          userData={MERGED_MESH}
          castShadow={m.castShadow}
          receiveShadow={m.receiveShadow}
          dispose={null}
        />
      ))}
    </>
  );
}

export function BatchMeshes({
  meshes,
  state,
  merged = false,
  hidden = false,
}: {
  meshes: readonly Batch[];
  state?: PartState;
  merged?: boolean;
  hidden?: boolean;
}) {
  const glow = glowOf(state);
  const frame = useFrameControl();
  const invalidate = useFrameRequest('parts-mesh');
  const materials = frame?.finishes ?? finishMaterials('phone');
  const material = useBatchMaterial();
  useEffect(() => {
    const used = meshes.filter((m) => m.finish !== PART_FINISH || m.texture);
    if (used.length === 0) return;
    if (frame) {
      for (const m of used) frame.finishShown(m.finish, m.texture);
      frame.materialsChanged();
      return;
    }
    for (const m of used) {
      materials.textures.request(m.finish);
      if (m.texture) materials.textures.requestCustom(m.texture);
    }
    return materials.textures.subscribe(() => invalidate());
  }, [meshes, frame, materials, invalidate]);
  return (
    <>
      {meshes.map((m) => (
        <mesh
          key={m.key}
          ref={drawFarWhenSmall}
          geometry={m.geometry}
          material={material(m, glow)}
          visible={!hidden && (!merged || !mergeable(m))}
          {...(merged && mergeable(m) && { userData: MERGED_PIECE })}
          castShadow={m.castShadow}
          receiveShadow={m.receiveShadow}
          dispose={null}
        />
      ))}
    </>
  );
}
