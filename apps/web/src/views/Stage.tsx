import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { BufferAttribute, BufferGeometry, type PerspectiveCamera } from 'three';
import type { HomeScene } from '../builder/buildHome';
import { linearRgb, type PlacementDraw } from '../builder/drawList';
import type { Visibility } from '../builder/visibility';
import type { Backdrop } from '../lighting/rig';
import { batchMaterial } from '../scene/batches';
import { NEAR, useFrameControl } from '../scene/Frame';
import type { NamedView } from './named';
import { SectionCut } from './SectionCut';

const GROUND: Record<Backdrop, string> = {
  sky: '#d9dcd8',
  'studio-light': '#e9e9e6',
  'studio-dark': '#3c3e42',
};
const SEGMENTS = 64;
const FADE_START = 1.05;
const FADE_END = 2.4;

export function groundGeometry(inner: number, outer: number, color: string): BufferGeometry {
  const [r, g, b] = linearRgb(color);
  const count = 1 + SEGMENTS * 2;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const colors = new Float32Array(count * 4);
  const index: number[] = [];
  const put = (i: number, x: number, z: number, alpha: number) => {
    position.set([x, 0, z], i * 3);
    normal.set([0, 1, 0], i * 3);
    colors.set([r, g, b, alpha], i * 4);
  };
  put(0, 0, 0, 1);
  for (let s = 0; s < SEGMENTS; s++) {
    const a = (s / SEGMENTS) * Math.PI * 2;
    const [x, z] = [Math.sin(a), Math.cos(a)];
    put(1 + s, x * inner, z * inner, 1);
    put(1 + SEGMENTS + s, x * outer, z * outer, 0);
    const next = (s + 1) % SEGMENTS;
    index.push(0, 1 + s, 1 + next);
    index.push(1 + s, 1 + SEGMENTS + s, 1 + SEGMENTS + next);
    index.push(1 + s, 1 + SEGMENTS + next, 1 + next);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('color', new BufferAttribute(colors, 4));
  geometry.setIndex(index);
  return geometry;
}

export function groundPlace(scene: Pick<HomeScene, 'bounds' | 'terrain' | 'slabs'>) {
  const { min, max } = scene.bounds;
  const bottoms = [...scene.terrain, ...scene.slabs].map((p) => p.bottom);
  return {
    center: [(min[0] + max[0]) / 2, Math.min(min[1], ...bottoms) - 0.01, (min[2] + max[2]) / 2],
    radius: Math.hypot(max[0] - min[0], max[2] - min[2]) / 2,
  } as const;
}

export const nearFor = (distance: number, radius: number): number =>
  Math.max(NEAR, (distance - radius) * 0.9);

export function stageGround(
  scene: Pick<HomeScene, 'bounds' | 'terrain' | 'slabs'>,
  backdrop: Backdrop,
) {
  const place = groundPlace(scene);
  return {
    place,
    geometry: groundGeometry(place.radius * FADE_START, place.radius * FADE_END, GROUND[backdrop]),
  };
}

export function Stage({
  scene,
  view,
  backdrop,
  visibility,
  furniture,
}: {
  scene: HomeScene;
  view: NamedView;
  backdrop: Backdrop;
  visibility: Visibility;
  furniture: readonly PlacementDraw[];
}) {
  const { place, geometry: ground } = useMemo(
    () => stageGround(scene, backdrop),
    [scene, backdrop],
  );
  useEffect(() => () => ground.dispose(), [ground]);
  const frame = useFrameControl();
  useEffect(() => frame?.materialsChanged(), [frame]);

  const radius = Math.hypot(place.radius, scene.bounds.max[1] - place.center[1]);
  const inside = view.kind === 'eye';
  const get = useThree((s) => s.get);
  useFrame(({ camera }) => {
    const c = camera as PerspectiveCamera;
    const [x, y, z] = place.center;
    const { position } = c;
    const distance = Math.hypot(position.x - x, position.y - y, position.z - z);
    const near = inside ? NEAR : nearFor(distance, radius);
    if (near === c.near || (near !== NEAR && Math.abs(near - c.near) < c.near * 0.1)) return;
    c.near = near;
    c.updateProjectionMatrix();
  });
  useEffect(
    () => () => {
      const c = get().camera as PerspectiveCamera;
      c.near = NEAR;
      c.updateProjectionMatrix();
    },
    [get],
  );

  return (
    <>
      {view.kind === 'section' && (
        <SectionCut scene={scene} view={view} visibility={visibility} furniture={furniture} />
      )}
      <mesh
        geometry={ground}
        material={batchMaterial({ transparent: true, depthWrite: false })}
        position={place.center}
        renderOrder={-1}
        dispose={null}
      />
    </>
  );
}
