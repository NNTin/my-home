import type { PerfWhatIf } from '@my-home/shared/perf-measure';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Vector3, type Light, type PointLight, type Scene } from 'three';
import { shadowDrawn } from '../lighting/sceneLights';
import type { FrameGovernor } from '../quality/governor';
import { useFrameControl, type LightsAsked } from '../scene/frameControl';
import { countShadows, viewProber, type Probed, type ShadowCounter } from './counters';
import { gpuName, gpuTimer, type GpuTimer } from './gpu';
import { timeUploads } from './observers';
import { useFrameRequest } from '../graphics/frameRequests';
import { inScope } from '../scope/scope';
import type { DepthPrepass } from '../scene/depthPrepass';
import { probeProgram } from '../scene/perfGroups';
import { outputSwitches } from '../scene/output';

export const bridge = {
  ready: false,
  orbiting: false,
  recording: false,
  relist: true,
  frames: [] as number[],
  drawn: 0,
  drawnAt: 0,
  whatIf: undefined as PerfWhatIf | undefined,
  pointLights: 0,
  shadowLights: 0,
  invalidate: () => {},
  governor: undefined as FrameGovernor | undefined,
  timer: undefined as GpuTimer | undefined,
  gpu: undefined as string | undefined,
  uploads: undefined as ReturnType<typeof timeUploads> | undefined,
  shadows: undefined as ShadowCounter | undefined,
  prepass: undefined as DepthPrepass | undefined,
  probe: (): Probed | undefined => undefined,
  setWhole: (_whole: boolean) => {},
  setRatio: (_ratio: number | undefined) => {},
  setLights: (_asked: LightsAsked | undefined) => {},
  pixelRatio: () => 1,
  programs: () => 0,
};

const ORBIT_SPEED = 1;
const up = new Vector3(0, 1, 0);

interface Held {
  lights: Light[];
  rendered: boolean;
}

function lightsOf(scene: Scene): Light[] {
  const lights: Light[] = [];
  scene.traverse((object) => {
    const light = object as Light;
    if (light.isLight) lights.push(light);
  });
  return lights;
}

function hook(scene: Scene, held: Held) {
  const { onAfterRender } = scene;
  scene.onAfterRender = () => {
    if (bridge.relist) {
      bridge.relist = false;
      held.lights = lightsOf(scene);
    }
    const drawn = held.lights.filter((light) => light.visible);
    bridge.pointLights = drawn.filter((light) => (light as PointLight).isPointLight).length;
    bridge.shadowLights = drawn.filter(shadowDrawn).length;
    held.rendered = true;
  };
  return () => {
    scene.onAfterRender = onAfterRender;
  };
}

export interface MeasureRigProps {
  governor: FrameGovernor;
  setWhole(whole: boolean): void;
}

export function MeasureRig({ governor, setWhole }: MeasureRigProps) {
  const invalidate = useFrameRequest('perf-measure');
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const get = useThree((state) => state.get);
  const frame = useFrameControl();
  const held = useRef<Held>({ lights: [], rendered: false });

  useEffect(() => {
    const context = gl.getContext();
    const timer = gpuTimer('createQuery' in context ? context : undefined);
    const uploads = timeUploads(context);
    const unhook = hook(scene, held.current);
    const shadows = countShadows<Light>(gl);
    const prober = viewProber(gl);
    const ratio = gl.getPixelRatio();
    bridge.relist = true;
    bridge.invalidate = () => invalidate();
    bridge.governor = governor;
    bridge.timer = timer;
    bridge.gpu = gpuName(context);
    bridge.uploads = uploads;
    bridge.shadows = shadows;
    bridge.probe = () =>
      prober.probe(scene, get().camera, outputSwitches.depthPrepass ? bridge.prepass : undefined);
    bridge.setWhole = setWhole;
    bridge.setRatio = (to) => {
      if (gl.getPixelRatio() !== (to ?? ratio)) gl.setPixelRatio(to ?? ratio);
    };
    bridge.setLights = (asked) => frame?.askLights(asked);
    bridge.pixelRatio = () => gl.getPixelRatio();
    bridge.programs = () => (gl.info.programs ?? []).filter((p) => !probeProgram(p)).length;
    bridge.ready = true;
    return () => {
      bridge.ready = false;
      bridge.setLights = () => {};
      frame?.askLights(undefined);
      bridge.shadows = undefined;
      bridge.probe = () => undefined;
      unhook();
      shadows.detach();
      prober.dispose();
      uploads.stop();
      timer.dispose();
    };
  }, [invalidate, gl, scene, get, governor, setWhole, frame]);

  useEffect(
    () =>
      inScope(async (scope) => {
        const { DepthPrepass } = await import('../scene/depthPrepass');
        if (scope.ended) return;
        const prepass = new DepthPrepass();
        bridge.prepass = prepass;
        scope.onEnd(() => {
          if (bridge.prepass === prepass) bridge.prepass = undefined;
          prepass.dispose();
        });
      }),
    [],
  );

  useFrame(({ camera, controls }, delta) => {
    if (bridge.recording) bridge.timer?.begin();
    if (!bridge.orbiting) return;
    const target = (controls as { target?: Vector3; update?(): void } | null)?.target;
    if (target) {
      const offset = camera.position
        .clone()
        .sub(target)
        .applyAxisAngle(up, ORBIT_SPEED * delta);
      camera.position.copy(target).add(offset);
      camera.lookAt(target);
      (controls as { update?(): void }).update?.();
    }
    invalidate();
  }, 0);

  useFrame(() => {
    bridge.timer?.end();
    if (!held.current.rendered) return;
    held.current.rendered = false;
    bridge.drawn += 1;
    bridge.drawnAt = performance.now();
    if (bridge.recording) bridge.frames.push(bridge.drawnAt);
  }, 2);

  return null;
}
