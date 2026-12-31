import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { useFrame } from '@react-three/fiber';
import type { Camera, Scene, ShadowMapType, WebGLRenderer } from 'three';
import type { AmbientOcclusion, BeautifulExtras } from '../beautiful/render-beautiful';
import type { FinishMaterials } from '../finishes/materials';
import { showDaylight } from '../finishes/backlightSurface';
import { roomCubeUniforms } from '../finishes/bakedSurface';
import { interiorUniforms, probeUniforms, reflectionUniforms } from '../finishes/surface';
import type { Vec3 } from '../geom/types';
import type { Graphics } from '../graphics/settings';
import { sceneEnvironment, skyEnvironment, type SceneEnvironment } from '../lighting/environment';
import type { Compilable } from './shaderWarmUp';
import { interiorBoxes, interiorScales, type InteriorBox } from '../lighting/interiorAmbient';
import { daylightOnWindow } from '../lighting/backlight';
import { withBlockers } from '../lighting/bakeBlockers';
import { withApertures } from '../lighting/bakeOpenings';
import type { Emitter } from '../lighting/lamps';
import { probeRooms, RoomProbe } from '../lighting/probe';
import { RoomReflections } from '../lighting/reflections';
import { environmentIntensity, rigBackdrop, type LightRig } from '../lighting/rig';
import { skyKey, skyOf, type Sky } from '../lighting/sky';
import { lightOptions, SceneLights } from '../lighting/sceneLights';
import type { FrameGovernor } from '../quality/governor';
import type { FrameControl, LightsAsked } from './frameControl';
import { showBakedEye } from './bakedEye';
import type { FrameOutput } from './output';
import { SunShadowFrames, type SunViewer } from './sunShadowFrames';
import {
  bakedLampScale,
  bakedSky,
  layerGain,
  showBake,
  useBakedLamps,
  useBakedPrograms,
  useLightLayers,
} from './bakedFrame';
import { useFrameRequest } from '../graphics/frameRequests';

type CreateOcclusion = (
  scene: Scene,
  camera: Camera,
  phone: boolean,
  extras?: BeautifulExtras,
) => AmbientOcclusion;

type Changes = Pick<FrameControl, 'materialsChanged' | 'castersChanged' | 'finishes'>;

function showInterior(boxes: readonly InteriorBox[], scales: readonly number[]): void {
  const u = interiorUniforms;
  boxes.forEach(({ min, max }, slot) => {
    u.interiorMin.value[slot]?.set(...min);
    u.interiorMax.value[slot]?.set(...max);
    u.interiorScale.value[Math.floor(slot / 4)]?.setComponent(slot % 4, scales[slot] ?? 1);
  });
  u.interiorRooms.value = scales.length ? boxes.length : 0;
}

function useHeldSky(rig: LightRig): Sky {
  const [held, setHeld] = useState(() => skyOf(rig));
  const next = useMemo(() => skyOf(rig), [rig]);
  if (skyKey(next) !== skyKey(held)) setHeld(next);
  return held;
}

export function useEnvironments(
  gl: WebGLRenderer,
  get: () => { scene: Scene },
  rig: LightRig,
  finishes: FinishMaterials,
  sunShadow: SunShadowFrames,
): Environments {
  const reflections = useRef<RoomReflections | undefined>(undefined);
  const probe = useRef<RoomProbe | undefined>(undefined);
  const captures = useRef<SceneEnvironment | undefined>(undefined);
  useLayoutEffect(() => {
    const { scene } = get();
    const environment = sceneEnvironment(gl);
    captures.current = environment;
    const made = new RoomReflections(environment, reflectionUniforms, roomCubeUniforms);
    const probed = new RoomProbe(environment, probeUniforms);
    scene.environment = environment.studio;
    reflections.current = made;
    probe.current = probed;
    return () => {
      reflections.current = undefined;
      probe.current = undefined;
      captures.current = undefined;
      scene.environment = null;
      probed.dispose();
      made.dispose();
    };
  }, [gl, get]);
  const sky = useHeldSky(rig);
  useLayoutEffect(() => {
    const environment = skyEnvironment(gl, sky);
    finishes.setOutdoorMap(environment.texture);
    return () => {
      finishes.setOutdoorMap(null);
      environment.dispose();
    };
  }, [gl, sky, finishes]);
  return useMemo(
    () => ({
      reflections,
      probe,
      compilables: () => captures.current?.compilables() ?? [],
      castersChanged() {
        sunShadow.castersChanged();
        reflections.current?.changed();
        probe.current?.changed();
      },
    }),
    [sunShadow],
  );
}

export interface Environments {
  reflections: RefObject<RoomReflections | undefined>;
  probe: RefObject<RoomProbe | undefined>;
  compilables(): Compilable[];
  castersChanged(): void;
}

export interface FrameEnvironment {
  scene: Scene;
  camera: Camera;
  rig: LightRig;
  emitters: readonly Emitter[];
  moving: boolean;
}

export interface FrameLights {
  lights: SceneLights;
  sunShadow: SunShadowFrames;
  askLights(asked: LightsAsked | undefined): void;
  showSettings(shadowType: ShadowMapType): boolean;
  environment(frame: FrameEnvironment, environments: Environments): void;
  baking(): boolean;
  lampLight: Graphics['lampLight'];
}

const LIGHT_SETTINGS = [
  'lamps',
  'shadowLamps',
  'shadows',
  'sunShadowMap',
  'softShadows',
  'contactHardening',
  'dynamicLighting',
  'environmentLight',
  'reflections',
  'indirectLight',
  'lampLight',
  'nightAmbient',
] as const;

export function useFrameLights(
  settings: Graphics,
  invalidate: () => void,
  { eye, interior, finishes }: Omit<SunViewer, 'lights'> & { finishes: FinishMaterials },
): FrameLights {
  const [lights] = useState(() => new SceneLights(lightOptions(settings)));
  const asked = useRef<LightsAsked | undefined>(undefined);
  const [askedLamp, setAskedLamp] = useState<Graphics['lampLight'] | undefined>(undefined);
  useEffect(() => () => lights.dispose(), [lights]);
  const [sunShadow] = useState(() => new SunShadowFrames());
  const shadowsDrawn = useRef(0);
  const boxes = useMemo(() => interiorBoxes(interior?.rooms ?? []), [interior]);
  const bakeBoxes = useMemo(
    () => withBlockers(withApertures(boxes, interior?.apertures), interior?.blockers),
    [boxes, interior],
  );
  const bakedLamps = useBakedLamps(invalidate);
  const baking = useCallback(() => bakedLamps.current?.baking ?? false, [bakedLamps]);
  const layers = useLightLayers(invalidate, window.location.search);
  useLayoutEffect(
    () => sunShadow.follow({ lights, eye, interior }),
    [sunShadow, lights, eye, interior],
  );
  const shownKey = LIGHT_SETTINGS.map((name) => settings[name]).join();
  useLayoutEffect(() => invalidate(), [invalidate, shownKey]);
  useLayoutEffect(() => {
    lights.regather();
    invalidate();
  }, [lights, eye, invalidate]);
  const askLights = useCallback(
    (next: LightsAsked | undefined) => {
      asked.current = next;
      setAskedLamp(next?.lampLight);
      invalidate();
    },
    [invalidate],
  );
  const shown = (): Graphics => (asked.current ? { ...settings, ...asked.current } : settings);
  return {
    lights,
    sunShadow,
    askLights,
    baking,
    lampLight: askedLamp ?? settings.lampLight,
    showSettings(shadowType) {
      lights.matchShadowType(shadowType);
      return lights.setOptions(lightOptions(shown()));
    },
    environment({ scene, camera, rig, emitters, moving }, { reflections, probe }) {
      const pending = lights.shadowsPending();
      if (pending) shadowsDrawn.current += 1;
      const { loaded, failed } = finishes.textures.counts();
      const inputs = { pending, key: `${shadowsDrawn.current}:${loaded + failed}` };
      const { environmentLight: on, reflections: mode, indirectLight, ...chosen } = shown();
      const fill = on ? environmentIntensity(rig, eye) : 0;
      scene.environmentIntensity = fill;
      const baked = chosen.lampLight === 'baked';
      const lit = new Set(emitters.flatMap(({ roomId }) => (roomId ? [roomId] : [])));
      const ambient = chosen.nightAmbient;
      const scales = baked ? interiorScales(boxes, { rig, ambient, lit, fill }) : [];
      const gained = scales.map((scale) => scale * layerGain(layers, 'ambient'));
      showInterior(boxes, gained);
      const sky = layerGain(layers, 'sky');
      const [r, g, b] = bakedSky(rig);
      const bake = baked ? bakedLamps.current?.update(bakeBoxes, emitters) : undefined;
      showBake(bake, bakedLampScale(rig) * layerGain(layers, 'lamps'), [r * sky, g * sky, b * sky]);
      finishes.setOutdoorIntensity(on ? environmentIntensity(rig, false) : 0);
      showDaylight(on ? daylightOnWindow(rig) * sky : 0);
      const { x, y, z } = camera.position;
      const at: Vec3 = [x, y, z];
      const background = rigBackdrop(rig, eye).top;
      const view = { mode, lit: on, eye, interior, at, moving, background, rig, emitters };
      const near = bake && on && eye && interior ? probeRooms(interior.rooms, at) : [];
      showBakedEye(
        near,
        boxes,
        gained.map((scale) => scale * fill),
        at,
      );
      reflections.current?.hide();
      const probed = { ...view, mode: baked ? ('studio' as const) : indirectLight, inputs };
      const owed = probe.current?.update(scene, probed) ?? false;
      const cubesOwed = reflections.current?.update(scene, { ...view, baked }) ?? false;
      if (owed || cubesOwed) invalidate();
    },
  };
}

export function useGraphicsCompiles(
  { lights, lampLight }: Pick<FrameLights, 'lights' | 'lampLight'>,
  output: FrameOutput,
  settings: Graphics,
  changes: Changes,
): void {
  const invalidate = useFrameRequest('graphics');
  const { antialiasing, renderScale, toneMapping, exposure, whiteBalance, contrast } = settings;
  const { dither, surfaceNoise } = settings;
  useBakedPrograms(lampLight === 'baked', changes);
  useLayoutEffect(() => {
    changes.materialsChanged();
    changes.castersChanged();
  }, [lights, changes]);
  useLayoutEffect(() => {
    if (output.setAntialiasing(antialiasing)) changes.materialsChanged();
  }, [output, antialiasing, changes]);
  useLayoutEffect(() => {
    if (output.setRenderScale(renderScale)) invalidate();
  }, [output, renderScale, invalidate]);
  useLayoutEffect(() => {
    const grading = { toneMapping, exposure, whiteBalance, contrast, dither };
    if (output.setGrading(grading)) changes.materialsChanged();
    else invalidate();
  }, [output, toneMapping, exposure, whiteBalance, contrast, dither, changes, invalidate]);
  useLayoutEffect(() => {
    if (changes.finishes.setSurfaceNoise(surfaceNoise)) invalidate();
  }, [changes, surfaceNoise, invalidate]);
  useFrame(() => {
    if (changes.finishes.setSurfaceNoise(surfaceNoise)) invalidate();
  });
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
  const { ambientOcclusion: occlusion, tufts, bloom } = settings;
  const state = useRef<{ create?: CreateOcclusion; shown: BeautifulExtras }>({
    shown: { occlusion, tufts, bloom },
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
    now.shown = { occlusion, tufts, bloom };
    const same = before.occlusion === occlusion && before.tufts === tufts && before.bloom === bloom;
    if (!now.create || same) return;
    const { scene, camera } = get();
    output.setAmbientOcclusion(now.create(scene, camera, phone, now.shown));
    governor.setBeautifulReady(false);
    changes.materialsChanged();
  }, [occlusion, tufts, bloom, get, output, phone, governor, changes]);
  return control;
}
