import {
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Scene,
  WebGLRenderTarget,
  type Camera,
  type Light,
  type Material,
  type Object3D,
  type Vector2,
  type WebGLExtensions,
  type WebGLInfo,
} from 'three';
import { describe, expect, it } from 'vitest';
import { SECTION_PLANES } from '../finishes/planes';
import { createScope } from '../scope/scope';
import { FrameOutput } from './output';
import { IDLE_AFTER_FIRST_FRAME } from './shaders';
import {
  compileLater,
  flippedSection,
  type LaterRenderer,
  type LaterSources,
} from './shaderWarmUp';
import { idleSteps, LaterCompiles } from './compileAhead';

interface Compiled {
  object: Object3D;
  camera: Camera;
  cut: number;
  clipping: boolean;
  materials: Material[];
}

function laterRig() {
  const compiled: Compiled[] = [];
  const shadows: { lights: Light[]; cut: number; materials: Material[] }[] = [];
  const target = new WebGLRenderTarget(4, 4);
  const targets: (WebGLRenderTarget | null)[] = [];
  const materialsOf = (object: Object3D) => {
    const found: Material[] = [];
    object.traverse((o) => {
      const { material } = o as Mesh;
      if (material) found.push(...[material].flat());
    });
    return found;
  };
  let current: WebGLRenderTarget | null = null;
  const renderer: LaterRenderer = {
    localClippingEnabled: false,
    compile(object, camera) {
      targets.push(current);
      compiled.push({
        object,
        camera,
        cut: SECTION_PLANES.length,
        clipping: renderer.localClippingEnabled,
        materials: materialsOf(object),
      });
    },
    getRenderTarget: () => current,
    setRenderTarget: (next) => void (current = next),
    shadowMap: {
      autoUpdate: false,
      needsUpdate: false,
      render: (lights, scene) =>
        void shadows.push({ lights, cut: SECTION_PLANES.length, materials: materialsOf(scene) }),
    },
  };
  const scene = new Scene();
  const shell = new MeshStandardMaterial({ clippingPlanes: SECTION_PLANES, clipShadows: true });
  scene.add(new Mesh(new PlaneGeometry(), shell));
  const counter = new MeshBasicMaterial();
  const finish = new MeshStandardMaterial({ name: 'oak' });
  const glowing = new MeshStandardMaterial({ name: 'oak glowing' });
  const insetCamera = new OrthographicCamera();
  const inset = new Mesh(new PlaneGeometry(), new MeshBasicMaterial());
  const probeCamera = new OrthographicCamera();
  const probe = new Scene();
  const sources: LaterSources = {
    section: () => [counter],
    highlights: () => [glowing],
    finishes: () => [finish],
    inset: () => [{ object: inset, camera: insetCamera }],
    probe: () => [{ object: probe, camera: probeCamera }],
  };
  const camera = new PerspectiveCamera();
  return {
    renderer,
    later: { renderer, scene, camera, sources },
    target,
    targets,
    compiled,
    shadows,
    parts: { scene, shell, counter, finish, glowing, inset, insetCamera, probe, probeCamera },
  };
}

const steps = () => {
  const scope = createScope();
  return { ...idleSteps(scope), scope };
};

describe('the warm-up after the first frame', () => {
  it('runs every step of the registry that waits for the first frame, one step per task', async () => {
    const { later, target } = laterRig();
    const ran: string[] = [];
    let tasks = 0;
    const counted = {
      next: async () => void (tasks += 1),
      done: () => undefined,
      ended: () => false,
    };
    const done = await compileLater(
      later,
      () => target,
      counted,
      (step) => void ran.push(step),
    );
    expect(done).toEqual([...IDLE_AFTER_FIRST_FRAME]);
    expect(ran).toEqual([...IDLE_AFTER_FIRST_FRAME]);
    expect(tasks).toBe(IDLE_AFTER_FIRST_FRAME.length);
  });

  it('compiles into the frame’s render target and gives the last one back', async () => {
    const { later, target, targets, renderer } = laterRig();
    const shown = new WebGLRenderTarget(2, 2);
    renderer.setRenderTarget(shown);
    await compileLater(later, () => target, steps());
    expect(new Set(targets)).toEqual(new Set([target]));
    expect(renderer.getRenderTarget()).toBe(shown);
  });

  it('compiles the scene, the counters, the caps, the finishes and their shadows with a cut, and takes the cut away', async () => {
    const { later, target, compiled, shadows, parts, renderer } = laterRig();
    await compileLater(later, () => target, steps());
    const cut = compiled.filter((c) => c.cut === 1);
    expect(cut.every((c) => c.clipping)).toBe(true);
    expect(cut.some((c) => c.object === parts.scene)).toBe(true);
    const materials = cut.flatMap((c) => c.materials);
    for (const m of [parts.shell, parts.counter, parts.finish, parts.glowing])
      expect(materials).toContain(m);
    expect(shadows).toHaveLength(1);
    const [shadow] = shadows;
    expect(shadow?.cut).toBe(1);
    expect(shadow?.lights.map((l) => l.type).sort()).toEqual(['DirectionalLight', 'PointLight']);
    expect(shadow?.materials).toContain(parts.shell);
    expect(shadow?.materials).not.toContain(parts.finish);
    expect(SECTION_PLANES).toEqual([]);
    expect(renderer.localClippingEnabled).toBe(false);
    expect(renderer.shadowMap.autoUpdate).toBe(false);
  });

  it('compiles the highlights, the finishes, the inset and the probe as they are drawn, without a cut', async () => {
    const { later, target, compiled, parts } = laterRig();
    await compileLater(later, () => target, steps());
    const uncut = compiled.filter((c) => c.cut === 0);
    const materials = uncut.flatMap((c) => c.materials);
    expect(materials).toContain(parts.finish);
    expect(materials).toContain(parts.glowing);
    expect(uncut.find((c) => c.object === parts.inset)?.camera).toBe(parts.insetCamera);
    expect(uncut.find((c) => c.object === parts.probe)?.camera).toBe(parts.probeCamera);
  });

  it('compiles each finish as a surface that takes a shadow and as one that does not', async () => {
    const { later, target, compiled, parts } = laterRig();
    await compileLater(later, () => target, steps());
    const finishes = compiled.find((c) => c.cut === 0 && c.materials.includes(parts.finish));
    const meshes: Mesh[] = [];
    finishes?.object.traverse((o) => {
      if ((o as Mesh).isMesh && (o as Mesh).material === parts.finish) meshes.push(o as Mesh);
    });
    expect(meshes.map((m) => m.receiveShadow).sort()).toEqual([false, true]);
  });

  it('flips a section that is on off for its compile, and puts its plane back', () => {
    const { renderer } = laterRig();
    const plane = new Plane();
    SECTION_PLANES.push(plane);
    renderer.localClippingEnabled = true;
    const seen: number[] = [];
    flippedSection(renderer, () => void seen.push(SECTION_PLANES.length));
    expect(seen).toEqual([0]);
    expect(SECTION_PLANES).toEqual([plane]);
    expect(renderer.localClippingEnabled).toBe(true);
    SECTION_PLANES.splice(0);
  });

  it('compiles nothing once its run has ended, and its wait for a task ends with the run', async () => {
    const { later, target, compiled } = laterRig();
    const { scope, ...idle } = steps();
    const run = compileLater(later, () => target, idle);
    scope.end();
    expect(await run).toEqual([]);
    expect(compiled).toEqual([]);
  });

  it('lets a settle wait for the latest run, also one started while it waited', async () => {
    const compiles = new LaterCompiles();
    const order: string[] = [];
    let release: () => void = () => undefined;
    compiles.start(
      () =>
        new Promise<void>((resolve) => {
          release = () => {
            order.push('first');
            resolve();
          };
        }),
    );
    const settled = (async () => {
      await compiles.settled();
      order.push('settled');
    })();
    compiles.start(async () => void order.push('second'));
    release();
    await settled;
    expect(order).toEqual(['second', 'first', 'settled']);
    compiles.end();
  });
});

type Renderer = ConstructorParameters<typeof FrameOutput>[0];

describe('the compile the first frame waits for', () => {
  it('compiles no program of the steps after the first frame: no cut, no inset, no probe', async () => {
    const compiled: { object: Object3D; cut: number }[] = [];
    const context: Partial<WebGL2RenderingContext> = {
      fenceSync: () => ({}),
      flush: () => undefined,
      clientWaitSync: () => 0x911c,
      deleteSync: () => undefined,
    };
    const extensions: Partial<WebGLExtensions> = { has: () => true };
    const info: Partial<WebGLInfo> = { programs: [] };
    const fake: Partial<Renderer> = {
      extensions: extensions as WebGLExtensions,
      info: info as WebGLInfo,
      getContext: () => context as WebGL2RenderingContext,
      getDrawingBufferSize: (size: Vector2) => size.set(64, 32),
      setRenderTarget: () => undefined,
      compileAsync: async (object: Object3D) => {
        compiled.push({ object, cut: SECTION_PLANES.length });
        return object;
      },
    };
    const { later } = laterRig();
    const output = new FrameOutput(fake as Renderer);
    await output.compile(later.scene, later.camera);
    const insets = later.sources.inset().map((c) => c.object);
    const probes = later.sources.probe().map((c) => c.object);
    expect(compiled.some((c) => c.object === later.scene)).toBe(true);
    expect(compiled.every((c) => c.cut === 0)).toBe(true);
    expect(compiled.filter((c) => insets.includes(c.object) || probes.includes(c.object))).toEqual(
      [],
    );
  });
});
