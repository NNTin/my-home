import { useFrame, useThree } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { createScope, latestWins, type Runs, type Scope } from '../scope/scope';
import type { Light, Vector3, WebGLRenderer } from 'three';
import type { Vec3 } from '../geom/types';
import { finishMaterials, releaseOtherDevices } from '../finishes/materials';
import type { Emitter } from '../lighting/lamps';
import { rigBackdrop, type LightRig } from '../lighting/rig';
import { graphicsDefaults, type Graphics } from '../graphics/defaults';
import {
  useBeautifulExtras,
  useFrameLights,
  useGraphicsCompiles,
  useEnvironments,
} from './frameGraphics';
import type { FrameGovernor, Tier } from '../quality/governor';
import { DRAWN_WAIT_MS, FrameOutput, gpuIdle } from './output';
import { adaptationAsked } from './adaptation';
import { FrameContext as Context, type FrameControl } from './frameControl';
import { shadowDrawn } from '../lighting/sceneLights';
import type { SunInterior } from '../lighting/sunShadow';
import { loadingProgress } from '../loading/loading';
import { frameMarks } from './frameMarks';
import { compileSteps } from './warm-up';
import { useTextureUploads } from './textureUploads';
import { countViewerFrame } from '../quality/renderCount';
import { screenOf, useFrameSampler } from './frameSampler';
import { useFrameAsks } from './frameReadout';
import { probeProgram } from './perfGroups';

export { useFrameControl, type FrameControl } from './frameControl';

export const DPR: [number, number] = [1, 2];
export const PHONE_DPR: [number, number] = [1, 1.5];
export const NEAR = 0.1;
export const COMPILE_MEASURE = 'frame:compile';
export const FIRST_FRAME_MARK = 'frame:first';
const AT_EYE = 0.05;
const COMPILE_TIMEOUT_MS = 5000;

const BEAUTIFUL_TIMEOUT_MS = 60_000;

const linked = (gl: WebGLRenderer) => (gl.info.programs ?? []).filter((p) => !probeProgram(p));
const programIds = (gl: WebGLRenderer) => linked(gl).map((p) => p.id);

function newPrograms(gl: WebGLRenderer, seen: Set<number>): string[] {
  const added = linked(gl).filter(({ id }) => !seen.has(id));
  for (const { id } of added) seen.add(id);
  return added.map((program) => program.name || program.cacheKey.split(',')[0] || 'unnamed');
}

const vec3 = (v: Vector3): Vec3 => [v.x, v.y, v.z];

function useFrameOutput(gl: WebGLRenderer, governor: FrameGovernor) {
  const output = useMemo(
    () =>
      new FrameOutput(gl, {
        adapts: adaptationAsked(window.location.search),
        now: () => governor.clock.now(),
      }),
    [gl, governor.clock],
  );
  const sampler = useFrameSampler();
  useEffect(() => () => output.dispose(), [output]);
  useEffect(() => {
    const screen = screenOf(gl);
    output.onDrawn(({ position }, tier) => {
      const eye = sampler.on ? output.adaptationReadout() : undefined;
      sampler.record(screen, { moving: governor.moving, tier, x: position.x, z: position.z, eye });
    });
    return () => output.onDrawn(undefined);
  }, [gl, output, sampler, governor]);
  return output;
}

interface Damped {
  enableDamping?: boolean;
  update?(): unknown;
}

export function endDamping(controls: Damped | null) {
  if (!controls?.enableDamping || !controls.update) return;
  controls.enableDamping = false;
  for (let i = 0; i < 3 && controls.update(); i++);
  controls.enableDamping = true;
}

const STEPPED_DOWN = 'Showing a faster view on this device';
const CHUNK_FAILED = 'The beautiful view could not be loaded';

interface Pending {
  lampShadows: boolean;
  compile: boolean;
  compiling: boolean;
  programs: Set<number>;
  lateLinks: string[];
  began?: number;
}

export type BeautifulChunk = () => Promise<
  Pick<typeof import('../beautiful/render-beautiful'), 'createAmbientOcclusion'>
>;

const LIGHTS_GREW: Partial<Pending> = { compile: true, lampShadows: true };

function holdForCompile(p: Pending, governor: FrameGovernor) {
  p.compile = false;
  p.compiling = true;
  p.began = performance.now();
  governor.compileStarted();
}

function compileEnded(p: Pending, gl: WebGLRenderer) {
  if (p.began !== undefined)
    performance.measure(COMPILE_MEASURE, { start: p.began, end: performance.now() });
  for (const id of programIds(gl)) p.programs.add(id);
}

function firstFrameDrawn() {
  performance.mark(FIRST_FRAME_MARK);
  loadingProgress('scene');
}

export function FrameLoop({
  governor,
  phone,
  rig,
  emitters,
  eye,
  interior,
  beautiful,
  beautifulChunk,
  onNotice,
  graphics,
  pacedByXr = false,
  children,
}: {
  governor: FrameGovernor;
  phone: boolean;
  rig: LightRig;
  emitters: readonly Emitter[];
  eye: boolean;
  interior?: SunInterior | undefined;
  beautiful: boolean;
  beautifulChunk?: BeautifulChunk | undefined;
  onNotice?: ((message: string) => void) | undefined;
  graphics?: Graphics | undefined;
  pacedByXr?: boolean;
  children: ReactNode;
}) {
  const settings = graphics ?? graphicsDefaults(phone);
  const gl = useThree((s) => s.gl);
  const ask = useFrameAsks(governor);
  const get = useThree((s) => s.get);
  const output = useFrameOutput(gl, governor);
  const finishSet = useMemo(() => finishMaterials(phone ? 'phone' : 'desktop'), [phone]);
  useEffect(() => releaseOtherDevices(finishSet.device), [finishSet]);
  const lit = useFrameLights(settings, ask('lights'), { eye, interior, finishes: finishSet });
  const { lights, askLights, sunShadow, baking } = lit;
  const environments = useEnvironments(gl, get, rig, finishSet, sunShadow);
  const notice = useRef(onNotice);
  useEffect(() => void (notice.current = onNotice), [onNotice]);
  const drawn = useRef(false);
  const life = useRef<Scope | undefined>(undefined);
  const compiles = useRef<Runs | undefined>(undefined);
  const remark = useRef<(() => void) | undefined>(undefined);
  const pending = useRef<Pending>({
    lampShadows: false,
    compile: true,
    compiling: false,
    programs: new Set(),
    lateLinks: [],
  });

  const still = useRef({ ready: () => Promise.resolve(false), draw: (_tier: Tier) => {} });
  const control = useMemo(
    (): FrameControl => ({
      governor,
      castersChanged() {
        environments.castersChanged();
        pending.current.lampShadows = true;
        ask('casters')();
      },
      materialsChanged() {
        pending.current.compile = true;
        ask('materials')();
      },
      finishes: finishSet,
      finishShown(finish, texture) {
        finishSet.textures.request(finish);
        if (texture) finishSet.textures.requestCustom(texture);
        governor.setMoving('textures', finishSet.textures.pending > 0);
      },
      cameraJumped() {
        lights.regather();
        sunShadow.owe();
        ask('camera-jump')();
      },
      useStencil() {
        output.useStencil();
        ask('stencil')();
      },
      beautifulReady: () => still.current.ready(),
      drawNow: (tier) => still.current.draw(tier),
      askLights,
    }),
    [governor, ask, finishSet, output, lights, askLights, sunShadow, environments],
  );
  useGraphicsCompiles(lit, output, settings, control);
  const extras = useBeautifulExtras(settings, { output, governor, phone, get, changes: control });

  useTextureUploads(finishSet.textures, { governor, invalidate: ask('textures'), gl, notice });

  useLayoutEffect(() => {
    const canvas = gl.domElement;
    const marks = frameMarks(canvas, governor);
    const mark = () => {
      const p = pending.current;
      marks.mark(governor.state, governor.shownTier, {
        held: p.compile || p.compiling,
        ahead: get().internal.frames > 0 || baking(),
      });
    };
    remark.current = mark;
    mark();
    const detach = governor.attach({
      onChange: mark,
      framePending: () => get().internal.frames > 0 || baking(),
      requestFrame: ask('governor'),
      beforeRefine: () => endDamping(get().controls as Damped | null),
      beforeSettle: () => sunShadow.owesSettle(get().camera) || output.owesSettle(),
      onStill: () => pending.current.lampShadows && ask('lamp-shadows')(),
      onStepDown: () => notice.current?.(STEPPED_DOWN),
      whenDrawn: (done) => {
        const idle = async () => {
          await gpuIdle(gl.getContext(), DRAWN_WAIT_MS);
          done();
        };
        void idle();
      },
    });
    return () => {
      detach();
      remark.current = undefined;
      marks.clear();
    };
  }, [gl, governor, get, ask, sunShadow, output, baking]);

  const chunk = useRef<'idle' | 'loading' | 'here' | 'failed'>('idle');
  const wanted = useRef(beautiful);
  const loadBeautiful = useCallback(() => {
    if (chunk.current !== 'idle' || !wanted.current || !drawn.current) return;
    if (!beautifulChunk) {
      chunk.current = 'failed';
      return;
    }
    chunk.current = 'loading';
    const load = async () => {
      let createAmbientOcclusion;
      try {
        ({ createAmbientOcclusion } = await beautifulChunk());
      } catch {
        if (life.current?.ended) return;
        chunk.current = 'failed';
        notice.current?.(CHUNK_FAILED);
        return;
      }
      if (life.current?.ended) return;
      chunk.current = 'here';
      const { scene, camera } = get();
      output.setAmbientOcclusion(
        createAmbientOcclusion(scene, camera, phone, extras.made(createAmbientOcclusion)),
      );
      pending.current.compile = true;
      ask('beautiful-chunk')();
    };
    void load();
  }, [get, output, phone, ask, beautifulChunk, extras]);
  useEffect(() => {
    const scope = createScope();
    life.current = scope;
    chunk.current = 'idle';
    return () => {
      scope.end();
      governor.setBeautifulReady(false);
    };
  }, [output, governor]);
  useEffect(() => {
    wanted.current = beautiful;
    loadBeautiful();
  }, [beautiful, loadBeautiful]);

  useLayoutEffect(() => {
    lights.setRig(rig);
    output.setExposure(rig.exposure);
    const { top, bottom } = rigBackdrop(rig, eye);
    output.setBackdrop(top, bottom);
    sunShadow.castersChanged();
    ask('rig')();
  }, [lights, sunShadow, output, rig, eye, ask]);
  useEffect(() => ask('emitters')(), [emitters, ask]);

  const lampChanges = useRef(0);
  const drawFrame = (tier: Tier, still = false) => {
    const { scene, camera, controls } = get();
    const p = pending.current;
    const invalidate = ask('output');
    const target = (controls as { target?: Vector3 } | null)?.target;
    const lamps = lights.update({
      emitters,
      focus: vec3(eye || !target ? camera.position : target),
    });
    sunShadow.draw(scene, camera, governor.moving);
    if (p.lampShadows && !governor.moving) {
      p.lampShadows = false;
      lights.redrawLampShadows();
    }
    lit.environment({ scene, camera, rig, emitters, moving: governor.moving }, environments);
    lights.setShadowFilter(tier === 'beautiful');
    gl.info.reset();
    output.render(scene, camera, tier, { sun: lights.sun, moving: governor, still, invalidate });
    return lamps;
  };
  useEffect(() => {
    still.current = {
      async ready() {
        wanted.current = true;
        loadBeautiful();
        const until = performance.now() + BEAUTIFUL_TIMEOUT_MS;
        const waits = createScope();
        while (!output.beautiful || pending.current.compiling) {
          if (chunk.current === 'failed' || performance.now() > until) return false;
          ask('beautiful-wait')();
          await waits.sleep(100);
        }
        return true;
      },
      draw(tier) {
        endDamping(get().controls as Damped | null);
        sunShadow.owe();
        drawFrame(tier, true);
      },
    };
  });
  useFrame(({ scene, camera }) => {
    const p = pending.current;
    if (lit.showSettings(gl.shadowMap.type)) Object.assign(p, LIGHTS_GREW);
    if (p.compile) {
      holdForCompile(p, governor);
      remark.current?.();
      const compile = (compiles.current ??= latestWins()).start();
      const done = () => {
        if (compile.ended || !p.compiling) return;
        p.compiling = false;
        compileEnded(p, gl);
        if (output.beautiful) governor.setBeautifulReady(true);
        ask('compiled')();
        remark.current?.();
      };
      const steps = compileSteps(compile, COMPILE_TIMEOUT_MS, done, () => p.compiling);
      const compiled = async () => {
        try {
          await output.compile(scene, camera, steps);
        } catch {
          return;
        } finally {
          steps.stop();
          done();
        }
      };
      void compiled();
    }
    if (p.compiling) return void governor.frameHeld();
    if (output.gpuBehind(!governor.moving) && !pacedByXr) return void ask('gpu-behind')();

    const lamps = countViewerFrame(gl, governor.frameStarted(), drawFrame, output.fence);
    lampChanges.current += lamps.reassigned;

    const late = newPrograms(gl, p.programs);
    p.lateLinks.push(...late);
    let shadowLights = 0;
    let lightsAtEye = 0;
    scene.traverseVisible((o) => {
      const light = o as Light;
      if (!light.isLight) return;
      if (shadowDrawn(light)) shadowLights += 1;
      if (light.intensity > 0 && light.position.distanceTo(camera.position) < AT_EYE)
        lightsAtEye += 1;
    });
    governor.frameDrawn({
      drawCalls: gl.info.render.calls,
      triangles: gl.info.render.triangles,
      programs: linked(gl).length,
      compiles: p.programs.size,
      compiled: late.length > 0,
      lateLinks: p.lateLinks,
      textures: gl.info.memory.textures,
      textureFiles: finishSet.textures.counts().loaded,
      textureFailures: finishSet.textures.counts().failed,
      shadowLights,
      litLamps: lamps.lit,
      lampChanges: lampChanges.current,
      lampOutput: lamps.output,
      lightsAtEye,
      sunLight: lights.sun.intensity,
      environmentLight: scene.environmentIntensity,
      exposure: rig.exposure,
    });
    if (!drawn.current) {
      drawn.current = true;
      firstFrameDrawn();
      loadBeautiful();
    }
  }, 1);

  return (
    <Context.Provider value={control}>
      <primitive object={lights.group} />
      {children}
    </Context.Provider>
  );
}
