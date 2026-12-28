import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import type { Camera, Scene, WebGLRenderer } from 'three';
import type { AmbientOcclusion, BeautifulExtras } from '../beautiful/render-beautiful';
import type { Graphics } from '../graphics/settings';
import { studioEnvironment } from '../lighting/environment';
import { lightOptions, SceneLights } from '../lighting/sceneLights';
import type { FrameGovernor } from '../quality/governor';
import type { FrameControl } from './frameControl';
import type { FrameOutput } from './output';

type CreateOcclusion = (
  scene: Scene,
  camera: Camera,
  phone: boolean,
  extras?: BeautifulExtras,
) => AmbientOcclusion;

type Changes = Pick<FrameControl, 'materialsChanged' | 'castersChanged'>;

export function useStudioEnvironment(gl: WebGLRenderer, get: () => { scene: Scene }): void {
  useLayoutEffect(() => {
    const { scene } = get();
    const environment = studioEnvironment(gl);
    scene.environment = environment.texture;
    return () => {
      scene.environment = null;
      environment.dispose();
    };
  }, [gl, get]);
}

export function useFrameLights(settings: Graphics, invalidate: () => void): SceneLights {
  const { lamps, shadowLamps, shadows, sunShadowMap } = lightOptions(settings);
  const lights = useMemo(
    () =>
      new SceneLights({
        lamps,
        shadowLamps,
        shadows,
        sunShadowMap,
        softShadows: true,
        dynamic: true,
      }),
    [lamps, shadowLamps, shadows, sunShadowMap],
  );
  useEffect(() => () => lights.dispose(), [lights]);
  useLayoutEffect(() => {
    lights.setSoftShadows(settings.softShadows);
    lights.setDynamic(settings.dynamicLighting);
    invalidate();
  }, [lights, settings.softShadows, settings.dynamicLighting, invalidate]);
  return lights;
}

export function useGraphicsCompiles(
  lights: SceneLights,
  output: FrameOutput,
  settings: Graphics,
  changes: Changes,
): void {
  const invalidate = useThree((s) => s.invalidate);
  const { antialiasing, toneMapping, exposure, whiteBalance, contrast, dither } = settings;
  useLayoutEffect(() => {
    changes.materialsChanged();
    changes.castersChanged();
  }, [lights, changes]);
  useLayoutEffect(() => {
    if (output.setAntialiasing(antialiasing)) changes.materialsChanged();
  }, [output, antialiasing, changes]);
  useLayoutEffect(() => {
    const grading = { toneMapping, exposure, whiteBalance, contrast, dither };
    if (output.setGrading(grading)) changes.materialsChanged();
    else invalidate();
  }, [output, toneMapping, exposure, whiteBalance, contrast, dither, changes, invalidate]);
}

export interface BeautifulExtrasControl {
  made(create: CreateOcclusion): BeautifulExtras;
}

export function useBeautifulExtras(
  settings: Graphics,
  frame: {
    output: FrameOutput;
    governor: FrameGovernor;
    phone: boolean;
    get: () => { scene: Scene; camera: Camera };
    changes: Changes;
  },
): BeautifulExtrasControl {
  const { ambientOcclusion: occlusion, tufts } = settings;
  const state = useRef<{ create?: CreateOcclusion; shown: BeautifulExtras }>({
    shown: { occlusion, tufts },
  });
  const control = useMemo(
    (): BeautifulExtrasControl => ({
      made(create) {
        state.current.create = create;
        return state.current.shown;
      },
    }),
    [],
  );
  const { output, governor, phone, get, changes } = frame;
  useEffect(() => {
    const now = state.current;
    const before = now.shown;
    now.shown = { occlusion, tufts };
    if (!now.create || (before.occlusion === occlusion && before.tufts === tufts)) return;
    const { scene, camera } = get();
    output.setAmbientOcclusion(now.create(scene, camera, phone, now.shown));
    governor.setBeautifulReady(false);
    changes.materialsChanged();
  }, [occlusion, tufts, get, output, phone, governor, changes]);
  return control;
}
