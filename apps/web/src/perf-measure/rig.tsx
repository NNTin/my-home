import type { PerfWhatIf } from '@my-home/shared/perf-measure';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Vector3, type Light, type PointLight, type Scene, type Texture } from 'three';
import type { FrameGovernor } from '../quality/governor';
import { gpuName, gpuTimer, type GpuTimer } from './gpu';
import { timeUploads } from './observers';
import { shown, type LightState } from './what-if';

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
  pixelRatio: () => 1,
  programs: () => 0,
};

const ORBIT_SPEED = 1;
const up = new Vector3(0, 1, 0);

interface Held {
  lights: Light[];
  before: LightState[];
  environment: Texture | null;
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

const stateOf = (light: Light): LightState => ({
  point: (light as PointLight).isPointLight === true,
  visible: light.visible,
  castShadow: light.castShadow,
  intensity: light.intensity,
});

function hook(scene: Scene, held: Held) {
  const { onBeforeRender, onAfterRender } = scene;
  scene.onBeforeRender = () => {
    if (bridge.relist) {
      bridge.relist = false;
      held.lights = lightsOf(scene);
    }
    held.before = held.lights.map(stateOf);
    held.environment = scene.environment;
    const after = shown(held.before, bridge.whatIf);
    held.lights.forEach((light, i) => {
      const state = after[i];
      if (!state) return;
      light.visible = state.visible;
      light.castShadow = state.castShadow;
    });
    if (bridge.whatIf === 'environment-off') scene.environment = null;
    bridge.pointLights = after.filter((light) => light.point && light.visible).length;
    bridge.shadowLights = after.filter((light) => light.visible && light.castShadow).length;
  };
  scene.onAfterRender = () => {
    held.lights.forEach((light, i) => {
      const state = held.before[i];
      if (!state) return;
      light.visible = state.visible;
      light.castShadow = state.castShadow;
    });
    scene.environment = held.environment;
    held.rendered = true;
  };
  return () => {
    scene.onBeforeRender = onBeforeRender;
    scene.onAfterRender = onAfterRender;
  };
}

export interface MeasureRigProps {
  governor: FrameGovernor;
  setWhole(whole: boolean): void;
}

export function MeasureRig({ governor, setWhole }: MeasureRigProps) {
  const invalidate = useThree((state) => state.invalidate);
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const setDpr = useThree((state) => state.setDpr);
  const held = useRef<Held>({ lights: [], before: [], environment: null, rendered: false });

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
      if (gl.getPixelRatio() !== (to ?? ratio)) setDpr(to ?? ratio);
    };
    bridge.pixelRatio = () => gl.getPixelRatio();
    bridge.programs = () => gl.info.programs?.length ?? 0;
    bridge.ready = true;
    return () => {
      bridge.ready = false;
      unhook();
      uploads.stop();
      timer.dispose();
    };
  }, [invalidate, gl, scene, setDpr, governor, setWhole]);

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
