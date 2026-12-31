import { OrbitControls } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { Canvas } from '../controls/Canvas';
import type { HomeModel } from '@my-home/shared';
import { useEffect, useMemo } from 'react';
import { buildHome } from '../builder/buildHome';
import { wholeVisibility } from '../builder/visibility';
import { furniture } from '../catalog/furniture';
import { useOrbitControls } from '../controls/orbit';
import type { EditorItem } from '../editor/item';
import { createContext } from '../editor/operations';
import type { OverrideMap } from '../placements/useOpeningOverrides';
import { FurnitureLayer } from '../scene/FurnitureLayer';
import { ShellMeshes } from '../scene/ShellMeshes';
import { furnitureViews } from '../scene/furnitureViews';
import type { LayoutCameraLink } from './layoutCamera';
import { useFrameRequest } from '../graphics/frameRequests';

const ignore = () => {};
const handlers = {
  onSelect: ignore,
  onMoveStart: ignore,
  onMove: ignore,
  onRotateStart: ignore,
  onRotate: ignore,
  onDragEnd: ignore,
};

function CameraPeer({ link }: { link: LayoutCameraLink }) {
  const controls = useOrbitControls();
  const camera = useThree((s) => s.camera);
  const invalidate = useFrameRequest('layout-review');
  useEffect(() => {
    if (!controls) return;
    let receiving = false;
    const publish = () => {
      if (receiving) return;
      receiving = true;
      link.move({
        position: camera.position.toArray(),
        target: controls.target.toArray(),
        zoom: camera.zoom,
      });
      receiving = false;
    };
    const stop = link.subscribe((pose) => {
      if (receiving) return;
      receiving = true;
      camera.position.fromArray(pose.position);
      camera.zoom = pose.zoom;
      camera.updateProjectionMatrix();
      controls.target.fromArray(pose.target);
      controls.update();
      invalidate();
      receiving = false;
    });
    controls.addEventListener('change', publish);
    return () => {
      controls.removeEventListener('change', publish);
      stop();
    };
  }, [camera, controls, invalidate, link]);
  return null;
}

export function LayoutScene({
  label,
  model,
  floor,
  items,
  overrides,
  link,
}: {
  label: string;
  model: HomeModel;
  floor: string;
  items: readonly EditorItem[];
  overrides: OverrideMap;
  link: LayoutCameraLink;
}) {
  const scene = useMemo(() => buildHome(model, overrides), [model, overrides]);
  const context = useMemo(() => createContext(model, furniture), [model]);
  const visibility = useMemo(
    () => ({
      ...wholeVisibility(scene),
      maxLevelIndex: scene.levels.find(({ id }) => id === floor)?.index ?? 0,
      hiddenLevels: scene.levels.filter(({ id }) => id !== floor).map(({ id }) => id),
      showTerrain: false,
    }),
    [floor, scene],
  );
  const objects = useMemo(
    () => furnitureViews(context, items, scene, visibility),
    [context, items, scene, visibility],
  );
  return (
    <section className="layout-scene" aria-label={label}>
      <h3>{label}</h3>
      <Canvas
        camera={{ fov: 45, near: 0.05, far: 500 }}
        dpr={1}
        frameloop="demand"
        style={{ touchAction: 'none' }}
      >
        <color attach="background" args={['#e9edf0']} />
        <ambientLight intensity={1.4} />
        <directionalLight position={[5, 10, 4]} intensity={1.8} />
        <ShellMeshes scene={scene} visibility={visibility} />
        <FurnitureLayer items={objects} handlers={handlers} editable={false} />
        <OrbitControls makeDefault enableDamping={false} maxPolarAngle={Math.PI * 0.95} />
        <CameraPeer link={link} />
      </Canvas>
    </section>
  );
}
