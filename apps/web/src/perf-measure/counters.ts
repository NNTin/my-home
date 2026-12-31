import {
  PERF_GROUPS,
  type PerfDrawn,
  type PerfGroup,
  type PerfShadows,
} from '@my-home/shared/perf-measure';
import {
  BackSide,
  Color,
  CustomBlending,
  DoubleSide,
  FrontSide,
  LinearSRGBColorSpace,
  MeshBasicMaterial,
  OneFactor,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type Material,
  type Object3D,
  type Scene,
  type Side,
  type WebGLRenderer,
} from 'three';
import { DepthPrepass } from '../scene/depthPrepass';
import { perfGroupOf, PROBE_PROGRAM } from '../scene/perfGroups';

interface Drawing {
  calls: number;
  triangles: number;
}

interface Shadowed {
  shadow?: { autoUpdate: boolean; needsUpdate: boolean } | undefined;
}

interface ShadowMapLike<L> {
  enabled: boolean;
  autoUpdate: boolean;
  needsUpdate: boolean;
  render: (lights: L[], ...rest: never[]) => void;
}

export interface CountedRenderer<L = Shadowed> {
  info: { render: Drawing; reset(): void };
  shadowMap: ShadowMapLike<L>;
}

export interface ShadowCounter {
  start(): void;
  stop(): PerfShadows;
  frame(): Readonly<Drawing>;
  view(total: PerfDrawn): PerfDrawn;
  detach(): void;
}

const maps = (map: ShadowMapLike<never>, lights: readonly unknown[]) =>
  map.enabled && (map.autoUpdate || map.needsUpdate)
    ? lights.filter((light) => {
        const { shadow } = light as Shadowed;
        return shadow && (shadow.autoUpdate || shadow.needsUpdate);
      }).length
    : 0;

export function countShadows<L>(gl: CountedRenderer<L>): ShadowCounter {
  const { info, shadowMap } = gl;
  const frame: Drawing = { calls: 0, triangles: 0 };
  const run = {
    on: false,
    drawCalls: 0,
    triangles: 0,
    maps: 0,
    mostDrawCalls: 0,
    mostTriangles: 0,
  };
  let frameInRun = false;
  const fold = () => {
    if (!frameInRun) return;
    run.mostDrawCalls = Math.max(run.mostDrawCalls, frame.calls);
    run.mostTriangles = Math.max(run.mostTriangles, frame.triangles);
  };
  const render = shadowMap.render;
  const counted: ShadowMapLike<L>['render'] = function (this: unknown, lights, ...rest) {
    const drawn = maps(shadowMap, lights);
    const calls = info.render.calls;
    const triangles = info.render.triangles;
    render.call(this, lights, ...rest);
    const addedCalls = info.render.calls - calls;
    const addedTriangles = info.render.triangles - triangles;
    frame.calls += addedCalls;
    frame.triangles += addedTriangles;
    if (!run.on) return;
    run.drawCalls += addedCalls;
    run.triangles += addedTriangles;
    run.maps += drawn;
  };
  const reset = info.reset;
  const resetCounted = function (this: unknown) {
    fold();
    frame.calls = 0;
    frame.triangles = 0;
    frameInRun = run.on;
    reset.call(this);
  };
  shadowMap.render = counted;
  info.reset = resetCounted;
  return {
    start() {
      Object.assign(run, {
        on: true,
        drawCalls: 0,
        triangles: 0,
        maps: 0,
        mostDrawCalls: 0,
        mostTriangles: 0,
      });
    },
    stop() {
      fold();
      run.on = false;
      frameInRun = false;
      const { drawCalls, triangles, maps: drawnMaps, mostDrawCalls, mostTriangles } = run;
      return { drawCalls, triangles, maps: drawnMaps, mostDrawCalls, mostTriangles };
    },
    frame: () => ({ ...frame }),
    view: (total) => ({
      drawCalls: Math.max(0, total.drawCalls - frame.calls),
      triangles: Math.max(0, total.triangles - frame.triangles),
    }),
    detach() {
      if (shadowMap.render === counted) shadowMap.render = render;
      if (info.reset === resetCounted) info.reset = reset;
    },
  };
}

export interface Probed {
  groups: Record<PerfGroup, number>;
  overdraw: number;
}

const SIDES: readonly Side[] = [FrontSide, BackSide, DoubleSide];
const ONE = new Color().setRGB(1 / 255, 0, 0, LinearSRGBColorSpace);

const emptyGroups = () =>
  Object.fromEntries(PERF_GROUPS.map((group) => [group, 0])) as Record<PerfGroup, number>;

interface Kit {
  count: Map<Side, MeshBasicMaterial>;
  quiet: Map<Side, MeshBasicMaterial>;
  hidden: MeshBasicMaterial;
  target: WebGLRenderTarget;
}

function kit(): Kit {
  const made = (side: Side, counting: boolean) => {
    const material = new MeshBasicMaterial({
      name: PROBE_PROGRAM,
      color: counting ? ONE : 0x000000,
      side,
      fog: false,
      toneMapped: false,
      depthTest: true,
      depthWrite: counting,
      colorWrite: counting,
      transparent: !counting,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
    });
    material.customProgramCacheKey = () => PROBE_PROGRAM;
    return material;
  };
  return {
    count: new Map(SIDES.map((side) => [side, made(side, true)])),
    quiet: new Map(SIDES.map((side) => [side, made(side, false)])),
    hidden: new MeshBasicMaterial({ name: PROBE_PROGRAM, visible: false }),
    target: new WebGLRenderTarget(1, 1, { depthBuffer: true }),
  };
}

interface Drawable extends Object3D {
  isMesh?: boolean;
  material?: Material | Material[];
}

function swapped(scene: Scene, kit: Kit) {
  const swaps: [Drawable, Material | Material[]][] = [];
  scene.traverse((object: Drawable) => {
    const { material } = object;
    if (!material) return;
    const swap = (m: Material) =>
      !object.isMesh || !m.visible
        ? kit.hidden
        : ((m.transparent ? kit.quiet : kit.count).get(m.side) ?? kit.hidden);
    swaps.push([object, material]);
    object.material = Array.isArray(material) ? material.map(swap) : swap(material);
  });
  return () => {
    for (const [mesh, material] of swaps) mesh.material = material;
  };
}

function attributing(gl: WebGLRenderer, kit: Kit, groups: Record<PerfGroup, number>) {
  let drawing: Object3D | undefined;
  let from = 0;
  const flush = () => {
    if (drawing) groups[perfGroupOf(drawing)] += gl.info.render.triangles - from;
    drawing = undefined;
  };
  const before: Material['onBeforeRender'] = (_renderer, _scene, _camera, _geometry, object) => {
    flush();
    drawing = object;
    from = gl.info.render.triangles;
  };
  for (const material of [...kit.count.values(), ...kit.quiet.values()])
    material.onBeforeRender = before;
  return flush;
}

const noop = () => {};

export function viewProber(gl: WebGLRenderer) {
  let made: Kit | undefined;
  const size = new Vector2();
  let pixels = new Uint8Array(0);
  let prepass: DepthPrepass | undefined;
  return {
    probe(scene: Scene, camera: Camera, depthFirst = false): Probed {
      const k = (made ??= kit());
      gl.getDrawingBufferSize(size);
      const width = Math.max(1, Math.floor(size.x));
      const height = Math.max(1, Math.floor(size.y));
      if (k.target.width !== width || k.target.height !== height) k.target.setSize(width, height);
      if (pixels.length !== width * height * 4) pixels = new Uint8Array(width * height * 4);
      const groups = emptyGroups();
      const kept = {
        target: gl.getRenderTarget(),
        autoClear: gl.autoClear,
        clearColor: gl.getClearColor(new Color()),
        clearAlpha: gl.getClearAlpha(),
        shadowAuto: gl.shadowMap.autoUpdate,
        shadowNeeds: gl.shadowMap.needsUpdate,
        background: scene.background,
        before: scene.onBeforeRender,
        after: scene.onAfterRender,
        info: { ...gl.info.render },
      };
      let restore = noop;
      const flush = attributing(gl, k, groups);
      try {
        scene.background = null;
        scene.onBeforeRender = noop;
        scene.onAfterRender = noop;
        gl.shadowMap.autoUpdate = false;
        gl.shadowMap.needsUpdate = false;
        gl.autoClear = false;
        gl.setRenderTarget(k.target);
        gl.setClearColor(0x000000, 0);
        gl.clear(true, true, true);
        if (depthFirst) (prepass ??= new DepthPrepass()).depthOnly(gl, scene, camera);
        restore = swapped(scene, k);
        gl.render(scene, camera);
        flush();
        gl.readRenderTargetPixels(k.target, 0, 0, width, height, pixels);
      } finally {
        restore();
        scene.background = kept.background;
        scene.onBeforeRender = kept.before;
        scene.onAfterRender = kept.after;
        gl.shadowMap.autoUpdate = kept.shadowAuto;
        gl.shadowMap.needsUpdate = kept.shadowNeeds;
        gl.setRenderTarget(kept.target);
        gl.setClearColor(kept.clearColor, kept.clearAlpha);
        gl.autoClear = kept.autoClear;
        Object.assign(gl.info.render, kept.info);
      }
      let fragments = 0;
      for (let i = 0; i < pixels.length; i += 4) fragments += pixels[i] ?? 0;
      return { groups, overdraw: fragments / (width * height) };
    },
    dispose() {
      prepass?.dispose();
      prepass = undefined;
      if (!made) return;
      for (const material of [...made.count.values(), ...made.quiet.values(), made.hidden])
        material.dispose();
      made.target.dispose();
      made = undefined;
    },
  };
}
