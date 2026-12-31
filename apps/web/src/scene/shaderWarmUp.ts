import {
  BufferAttribute,
  BufferGeometry,
  DirectionalLight,
  Group,
  Mesh,
  Plane,
  PointLight,
  Vector3,
  type Camera,
  type Light,
  type Material,
  type Object3D,
  type Scene,
  type WebGLRenderTarget,
} from 'three';
import { SECTION_PLANES } from '../finishes/planes';
import { latestWins, type Scope } from '../scope/scope';
import { IDLE_AFTER_FIRST_FRAME, type LaterStep } from './shaders';
import { PARALLEL_COMPILE, type WarmSteps } from './warm-up';

export interface LaterRenderer {
  localClippingEnabled: boolean;
  compile(scene: Object3D, camera: Camera, targetScene?: Scene | null): unknown;
  getRenderTarget(): WebGLRenderTarget | null;
  setRenderTarget(target: WebGLRenderTarget | null): void;
  shadowMap: {
    autoUpdate: boolean;
    needsUpdate: boolean;
    render(lights: Light[], scene: Object3D, camera: Camera): void;
  };
}

export interface Compilable {
  object: Object3D;
  camera?: Camera;
}

export interface LaterSources {
  section(): readonly Material[];
  highlights(): readonly Material[];
  finishes(): readonly Material[];
  inset(): readonly Compilable[];
  probe(): readonly Compilable[];
}

export const NO_LATER_SOURCES: LaterSources = {
  section: () => [],
  highlights: () => [],
  finishes: () => [],
  inset: () => [],
  probe: () => [],
};

interface Later {
  renderer: LaterRenderer;
  scene: Scene;
  camera: Camera;
  sources: LaterSources;
}

const PLACEHOLDER_CUT = new Plane(new Vector3(1, 0, 0), 0);

export function flippedSection(renderer: LaterRenderer, run: () => void): void {
  const kept = SECTION_PLANES.splice(0);
  const clipping = renderer.localClippingEnabled;
  if (kept.length === 0) SECTION_PLANES.push(PLACEHOLDER_CUT);
  renderer.localClippingEnabled = kept.length === 0;
  try {
    run();
  } finally {
    SECTION_PLANES.splice(0, SECTION_PLANES.length, ...kept);
    renderer.localClippingEnabled = clipping;
  }
}

let surface: BufferGeometry | undefined;

function surfaceGeometry(): BufferGeometry {
  if (surface) return surface;
  surface = new BufferGeometry();
  surface.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
  surface.setAttribute(
    'normal',
    new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3),
  );
  surface.setAttribute('color', new BufferAttribute(new Float32Array(9).fill(1), 3));
  surface.setAttribute('uv', new BufferAttribute(new Float32Array(6), 2));
  return surface;
}

export function surfaces(materials: readonly Material[]): Group {
  const group = new Group();
  for (const material of materials) {
    for (const receiveShadow of [true, false]) {
      const mesh = new Mesh(surfaceGeometry(), material);
      mesh.receiveShadow = receiveShadow;
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      group.add(mesh);
    }
  }
  return group;
}

function sceneMaterials(scene: Object3D): Material[] {
  const found = new Set<Material>();
  scene.traverse((object) => {
    const { material } = object as Object3D & { material?: Material | Material[] };
    for (const m of material === undefined ? [] : [material].flat()) found.add(m);
  });
  return [...found];
}

const scratchLights = (): Light[] => {
  const sun = new DirectionalLight();
  sun.position.set(0, 1, 0);
  const lamp = new PointLight();
  const lights = [sun, lamp];
  for (const light of lights) {
    light.castShadow = true;
    light.shadow.mapSize.set(1, 1);
    light.updateMatrixWorld();
  }
  sun.target.updateMatrixWorld();
  return lights;
};

let scratch: Light[] | undefined;

function castShadows({ renderer, scene, camera }: Later) {
  const casters = surfaces(
    sceneMaterials(scene).filter((m) => (m as Material & { clipShadows?: boolean }).clipShadows),
  );
  casters.updateMatrixWorld(true);
  const { shadowMap } = renderer;
  const { autoUpdate, needsUpdate } = shadowMap;
  shadowMap.autoUpdate = true;
  try {
    renderer.shadowMap.render((scratch ??= scratchLights()), casters, camera);
  } finally {
    shadowMap.autoUpdate = autoUpdate;
    shadowMap.needsUpdate = needsUpdate;
  }
}

function compileAll({ renderer, scene, camera }: Later, objects: readonly Compilable[]) {
  for (const { object, camera: own } of objects) renderer.compile(object, own ?? camera, scene);
}

export const LATER_COMPILES: Record<LaterStep, (later: Later) => void> = {
  section: (later) =>
    flippedSection(later.renderer, () => {
      const { renderer, scene, camera, sources } = later;
      renderer.compile(scene, camera);
      const materials = [...sources.section(), ...sources.finishes(), ...sources.highlights()];
      compileAll(later, [{ object: surfaces(materials) }]);
      castShadows(later);
    }),
  highlight: (later) => compileAll(later, [{ object: surfaces(later.sources.highlights()) }]),
  finishes: (later) => compileAll(later, [{ object: surfaces(later.sources.finishes()) }]),
  inset: (later) => compileAll(later, later.sources.inset()),
  probe: (later) => compileAll(later, later.sources.probe()),
};

interface Linkable {
  getUniforms(): unknown;
}

export interface LinkRenderer {
  extensions: { has(name: string): boolean };
  info: { programs: readonly Linkable[] | null };
}

export async function linkEach(
  renderer: LinkRenderer,
  steps: WarmSteps,
  linked: WeakSet<Linkable>,
): Promise<void> {
  if (renderer.extensions.has(PARALLEL_COMPILE)) return;
  for (const program of (renderer.info.programs ?? []).filter((p) => !linked.has(p))) {
    await steps.next();
    if (steps.ended()) return;
    program.getUniforms();
    linked.add(program);
    steps.done();
  }
}

export async function compileLater(
  later: Later,
  target: () => WebGLRenderTarget,
  steps: WarmSteps,
  each: (step: LaterStep) => void = () => undefined,
): Promise<LaterStep[]> {
  const ran: LaterStep[] = [];
  for (const step of IDLE_AFTER_FIRST_FRAME) {
    await steps.next();
    if (steps.ended()) return ran;
    const { renderer } = later;
    const last = renderer.getRenderTarget();
    renderer.setRenderTarget(target());
    try {
      LATER_COMPILES[step](later);
    } finally {
      renderer.setRenderTarget(last);
    }
    ran.push(step);
    each(step);
    steps.done();
  }
  return ran;
}

const IDLE_FALLBACK_MS = 200;

export function idleSteps(scope: Scope): WarmSteps {
  return {
    next: () =>
      new Promise<void>((resolve) => {
        if (scope.ended) return resolve();
        const forget = scope.onEnd(resolve);
        scope.idle(() => {
          forget();
          resolve();
        }, IDLE_FALLBACK_MS);
      }),
    done: () => undefined,
    ended: () => scope.ended,
  };
}

export class LaterCompiles {
  private readonly runs = latestWins();
  private running: Promise<void> = Promise.resolve();

  start(run: (scope: Scope) => Promise<void>): void {
    this.running = run(this.runs.start());
  }

  async settled(): Promise<void> {
    let awaited: Promise<void>;
    do {
      awaited = this.running;
      await awaited;
    } while (awaited !== this.running);
  }

  end(): void {
    this.runs.end();
  }
}
