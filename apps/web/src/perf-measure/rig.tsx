import type { PerfWhatIf } from '@my-home/shared/perf-measure';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Vector3, type Light, type PointLight, type Scene } from 'three';
import { shadowDrawn } from '../lighting/sceneLights';
import type { FrameGovernor } from '../quality/governor';
import { useFrameControl, type LightsAsked } from '../scene/frameControl';
import { gpuName, gpuTimer, type GpuTimer } from './gpu';
import { timeUploads } from './observers';
import { useFrameRequest } from '../graphics/frameRequests';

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
  const frame = useFrameControl();
  const held = useRef<Held>({ lights: [], rendered: false });

  useEffect(() => {
    const context = gl.getContext();
    const timer = gpuTimer('createQuery' in context ? context : undefined);
    const uploads = timeUploads(context);
    const unhook = hook(scene, held.current);
    const ratio = gl.getPixelRatio();
    bridge.relist = true;
    bridge.invalidate = () => invalidate();
    bridge.governor = governor;
    bridge.timer = timer;
    bridge.gpu = gpuName(context);
    bridge.uploads = uploads;
    bridge.setWhole = setWhole;
    bridge.setRatio = (to) => {
      if (gl.getPixelRatio() !== (to ?? ratio)) gl.setPixelRatio(to ?? ratio);
    };
    bridge.setLights = (asked) => frame?.askLights(asked);
    bridge.pixelRatio = () => gl.getPixelRatio();
    bridge.programs = () => gl.info.programs?.length ?? 0;
    bridge.ready = true;
    return () => {
      bridge.ready = false;
      bridge.setLights = () => {};
      frame?.askLights(undefined);
      unhook();
      uploads.stop();
      timer.dispose();
    };
  }, [invalidate, gl, scene, governor, setWhole, frame]);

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
