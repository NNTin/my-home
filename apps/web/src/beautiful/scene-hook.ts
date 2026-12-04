import { RenderTarget, type Camera, type Scene } from 'three';

export type BeforeSceneRender = (scene: Scene, camera: Camera, target: RenderTarget | null) => void;

export function beforeSceneRender(scene: Scene, hook: BeforeSceneRender): () => void {
  const before = scene.onBeforeRender;
  const wrapped: Scene['onBeforeRender'] = (renderer, frameScene, camera, target, ...rest) => {
    before.call(scene, renderer, frameScene, camera, target, ...rest);
    hook(frameScene, camera, target instanceof RenderTarget ? target : null);
  };
  scene.onBeforeRender = wrapped;
  return () => {
    if (scene.onBeforeRender === wrapped) scene.onBeforeRender = before;
  };
}
