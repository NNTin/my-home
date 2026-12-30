import type {
  Camera,
  DirectionalLight,
  Light,
  Material,
  Object3D,
  PointLight,
  SpotLight,
  Texture,
} from 'three';
import type { Scope } from '../scope/scope';

export const PARALLEL_COMPILE = 'KHR_parallel_shader_compile';

interface Linkable {
  getUniforms(): unknown;
}

export interface WarmRenderer {
  extensions: { has(name: string): boolean };
  info: { programs: readonly Linkable[] | null };
  initTexture(texture: Texture): void;
  shadowMap: { render(lights: Light[], scene: Object3D, camera: Camera): void };
}

export interface WarmSteps {
  next(): Promise<void>;
  done(): void;
  ended(): boolean;
}

const NEXT_TASK_MS = 0;

export interface PacedSteps extends WarmSteps {
  hold(): void;
}

export function compileSteps(
  scope: Scope,
  quietMs: number,
  giveUp: () => void,
  compiling: () => boolean,
): PacedSteps & { stop(): void } {
  let cancel = scope.after(quietMs, giveUp);
  return {
    next: () => scope.sleep(NEXT_TASK_MS),
    done: () => {
      cancel();
      cancel = scope.after(quietMs, giveUp);
    },
    hold: () => {
      cancel();
      cancel = () => undefined;
    },
    ended: () => scope.ended || !compiling(),
    stop: () => cancel(),
  };
}

export function paced(steps: PacedSteps, idle: () => Promise<void>): WarmSteps {
  return {
    ...steps,
    next: async () => {
      if (!steps.ended()) {
        steps.hold();
        await idle();
        steps.done();
      }
      await steps.next();
    },
  };
}

const isTexture = (value: unknown): value is Texture =>
  typeof value === 'object' && value !== null && (value as Texture).isTexture === true;

type Caster = DirectionalLight | PointLight | SpotLight;

const casts = (object: Object3D): object is Caster =>
  (object as Light).isLight === true && 'shadow' in object && object.castShadow;

export function shadowLights(scene: Object3D): Caster[] {
  const found: Caster[] = [];
  scene.traverseVisible((object) => {
    if (casts(object)) found.push(object);
  });
  return found;
}

export const drawnByWarmUp = (light: Caster): light is PointLight =>
  (light as PointLight).isPointLight === true && light.shadow.map === null;

export function sceneTextures(scene: Object3D): Texture[] {
  const found = new Set<Texture>();
  scene.traverseVisible((object) => {
    const { material } = object as Object3D & { material?: Material | Material[] };
    for (const m of material === undefined ? [] : [material].flat()) {
      for (const value of Object.values(m)) if (isTexture(value)) found.add(value);
    }
  });
  return [...found];
}

export interface Warmed {
  programs: WeakSet<Linkable>;
  textures: WeakMap<Texture, number>;
}

export const warmedState = (): Warmed => ({ programs: new WeakSet(), textures: new WeakMap() });

export async function warmUp(
  renderer: WarmRenderer,
  scene: Object3D,
  camera: Camera,
  steps: WarmSteps,
  warmed: Warmed,
): Promise<void> {
  const linked = renderer.extensions.has(PARALLEL_COMPILE) ? [] : (renderer.info.programs ?? []);
  for (const program of linked.filter((p) => !warmed.programs.has(p))) {
    await steps.next();
    if (steps.ended()) return;
    program.getUniforms();
    warmed.programs.add(program);
    steps.done();
  }
  scene.updateMatrixWorld();
  for (const light of shadowLights(scene).filter(drawnByWarmUp)) {
    await steps.next();
    if (steps.ended()) return;
    light.shadow.needsUpdate = true;
    renderer.shadowMap.render([light], scene, camera);
    light.shadow.needsUpdate = true;
    steps.done();
  }
  const fresh = (t: Texture) => t.version > 0 && warmed.textures.get(t) !== t.version;
  for (const texture of sceneTextures(scene).filter(fresh)) {
    await steps.next();
    if (steps.ended()) return;
    renderer.initTexture(texture);
    warmed.textures.set(texture, texture.version);
    steps.done();
  }
  await steps.next();
}
