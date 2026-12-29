import type { Material, Object3D, Texture } from 'three';

interface Disposable {
  dispose(): void;
}

export interface LeavingRenderer extends Disposable {
  forceContextLoss(): void;
}

const owners = new Set<Disposable>();

export function releasedOnLeave(owner: Disposable): () => void {
  owners.add(owner);
  return () => {
    owners.delete(owner);
    owner.dispose();
  };
}

const isTexture = (value: unknown): value is Texture =>
  typeof value === 'object' && value !== null && (value as Texture).isTexture === true;

function texturesOf(material: Material, into: Set<Texture>) {
  const uniforms = (material as { uniforms?: Record<string, { value?: unknown }> }).uniforms ?? {};
  const own: unknown[] = Object.values(material);
  const values = [...own, ...Object.values(uniforms).map((u) => u?.value)];
  for (const value of values) if (isTexture(value)) into.add(value);
}

interface Held {
  geometry?: Disposable;
  material?: Material | Material[];
  shadow?: Disposable;
  background?: unknown;
  environment?: unknown;
}

export function releaseScene(scene: Object3D): void {
  const geometries = new Set<Disposable>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  const shadows = new Set<Disposable>();
  scene.traverse((object) => {
    const held = object as Held;
    if (held.geometry) geometries.add(held.geometry);
    for (const material of [held.material ?? []].flat()) materials.add(material);
    if (held.shadow) shadows.add(held.shadow);
    for (const value of [held.background, held.environment])
      if (isTexture(value)) textures.add(value);
  });
  for (const material of materials) texturesOf(material, textures);
  for (const each of [...geometries, ...materials, ...textures, ...shadows]) each.dispose();
}

export function leave(scene: Object3D, renderer: LeavingRenderer): void {
  for (const owner of [...owners]) owner.dispose();
  releaseScene(scene);
  renderer.dispose();
  renderer.forceContextLoss();
}

export function onLeave(target: EventTarget, release: () => void): () => void {
  const heard = (event: Event) => {
    if (!(event as PageTransitionEvent).persisted) release();
  };
  target.addEventListener('pagehide', heard);
  return () => target.removeEventListener('pagehide', heard);
}
