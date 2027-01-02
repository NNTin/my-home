import { OrbitControls } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Canvas } from '../controls/Canvas';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { Vector3, Mesh } from 'three';
import { createInstance, type LoadedModel } from '../models/instance';
import { Framer, PublishRest, type Bounds } from './Inspector';
import { nextPhase, previewFrame, type AnimationChoice } from './petAnimations';
import { useFrameRequest } from '../graphics/frameRequests';
import type { PreviewProps } from './ClipPlayground';

export interface PreviewStage {
  name: string;
  view: Vector3;
  bounds: Bounds;
  camera: [number, number, number];
  shadow: number;
  minDistance: number;
}

interface Player {
  model: LoadedModel;
  choice: AnimationChoice;
  playing: boolean;
  speed: number;
  progressRef: RefObject<number>;
  onProgress(value: number): void;
  frames: string;
}

function AnimatedActor({ model, choice, playing, speed, progressRef, onProgress, frames }: Player) {
  const actor = useMemo(() => {
    const copy = createInstance(model);
    copy.root.traverse((node) => {
      if (node instanceof Mesh) node.castShadow = true;
    });
    return copy;
  }, [model]);
  const invalidate = useFrameRequest(frames);
  const lastReport = useRef(0);
  useEffect(() => () => actor.dispose(), [actor]);
  useEffect(() => invalidate());
  useFrame(({ clock, invalidate }, delta) => {
    if (playing) {
      if (document.hidden) {
        invalidate();
        return;
      }
      progressRef.current = nextPhase(choice, progressRef.current, Math.min(delta, 0.08) * speed);
      if (progressRef.current === 1 || clock.elapsedTime - lastReport.current >= 1 / 24) {
        lastReport.current = clock.elapsedTime;
        onProgress(progressRef.current);
      }
      if (progressRef.current !== 1) invalidate();
    }
    previewFrame(actor, choice.id, progressRef.current);
  });
  return <primitive object={actor.root} dispose={null} />;
}

export function ActorPreview({
  stage,
  resetRef,
  ...player
}: PreviewProps & { stage: PreviewStage }) {
  const { shadow } = stage;
  return (
    <Canvas
      className="inspector-canvas"
      camera={{ position: stage.camera, fov: 35 }}
      dpr={[1, 2]}
      frameloop="demand"
      shadows
      style={{ touchAction: 'none' }}
    >
      <color attach="background" args={['#f5f1eb']} />
      <hemisphereLight args={['#fffdf9', '#eadcc9', 1.8]} />
      <directionalLight
        position={[-0.7, 1.35, -1]}
        intensity={1.8}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-shadow}
        shadow-camera-right={shadow}
        shadow-camera-top={shadow}
        shadow-camera-bottom={-shadow}
        shadow-camera-near={0.1}
        shadow-camera-far={4}
        shadow-normalBias={0.001}
      />
      <directionalLight position={[0.5, 0.8, 0.9]} intensity={0.9} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.001, 0]} receiveShadow>
        <planeGeometry args={[8, 8]} />
        <shadowMaterial opacity={0.18} />
      </mesh>
      <AnimatedActor {...player} frames={stage.name} />
      <OrbitControls
        makeDefault
        enableDamping
        minDistance={stage.minDistance}
        maxDistance={3}
        maxPolarAngle={Math.PI / 2}
      />
      <Framer bounds={stage.bounds} view={stage.view} resetRef={resetRef} />
      <PublishRest />
    </Canvas>
  );
}
