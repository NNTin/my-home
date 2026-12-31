import { OrbitControls } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Canvas } from '../controls/Canvas';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { Vector3, Mesh } from 'three';
import { createInstance, type LoadedModel } from '../models/instance';
import { Framer, PublishRest, type Bounds } from './Inspector';
import { nextPhase, previewFrame, type AnimationChoice } from './petAnimations';
import { useFrameRequest } from '../graphics/frameRequests';

const view = new Vector3(-1, 0.38, -1.15).normalize();
const bounds: Bounds = { min: [-0.09, 0, -0.26], max: [0.09, 0.36, 0.24] };

interface Player {
  model: LoadedModel;
  choice: AnimationChoice;
  playing: boolean;
  speed: number;
  progressRef: RefObject<number>;
  onProgress(value: number): void;
}

function AnimatedPet({ model, choice, playing, speed, progressRef, onProgress }: Player) {
  const actor = useMemo(() => {
    const copy = createInstance(model);
    copy.root.traverse((node) => {
      if (node instanceof Mesh) node.castShadow = true;
    });
    return copy;
  }, [model]);
  const invalidate = useFrameRequest('pet-preview');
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

export function PetPreview({
  resetRef,
  ...player
}: Player & { resetRef: RefObject<(() => void) | undefined> }) {
  return (
    <Canvas
      className="inspector-canvas"
      camera={{ position: [-0.7, 0.42, -0.85], fov: 35 }}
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
        shadow-camera-left={-0.48}
        shadow-camera-right={0.48}
        shadow-camera-top={0.48}
        shadow-camera-bottom={-0.48}
        shadow-camera-near={0.1}
        shadow-camera-far={4}
        shadow-normalBias={0.001}
      />
      <directionalLight position={[0.5, 0.8, 0.9]} intensity={0.9} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.001, 0]} receiveShadow>
        <planeGeometry args={[8, 8]} />
        <shadowMaterial opacity={0.18} />
      </mesh>
      <AnimatedPet {...player} />
      <OrbitControls
        makeDefault
        enableDamping
        minDistance={0.18}
        maxDistance={3}
        maxPolarAngle={Math.PI / 2}
      />
      <Framer bounds={bounds} view={view} resetRef={resetRef} />
      <PublishRest />
    </Canvas>
  );
}
