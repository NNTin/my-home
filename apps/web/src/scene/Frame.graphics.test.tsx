import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, type ReactNode } from 'react';
import type { Camera, PointLight } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { finishMaterials } from '../finishes/materials';
import { bakedLampsOn, bakeUniforms } from '../finishes/bakedSurface';
import {
  bakeLampLight,
  interiorUniforms,
  probeUniforms,
  surfaceOf,
  surfaceSwitches,
} from '../finishes/surface';
import { SURFACE_NOISE } from '../finishes/surfaceNoise';
import { graphicsDefaults, type Graphics } from '../graphics/settings';
import type { Emitter } from '../lighting/lamps';
import { rigFor, type LightRig } from '../lighting/rig';
import type { SunInterior } from '../lighting/sunShadow';
import { FrameGovernor, SETTLE_MS } from '../quality/governor';
import { onGpuBetween, viewerFrames } from '../quality/renderCount';
import { SceneLights } from '../lighting/sceneLights';
import { fakeClock } from '../test/governorRig';
import { BakedLamps } from '../lighting/bakedLamps';
import { BAKED_GAIN, bakedSky } from './bakedFrame';
import { FrameLoop } from './Frame';
import { useFrameControl, type FrameControl } from './frameControl';
import { SunShadowFrames } from './sunShadowFrames';

const probes = vi.hoisted(() => ({ at: [] as unknown[] }));

vi.mock('../lighting/environment', () => {
  const target = () => ({ texture: { mipmaps: [] }, dispose: () => undefined });
  return {
    sceneEnvironment: () => ({
      studio: null,
      room: target,
      irradiance: (_scene: unknown, at: unknown) => {
        probes.at.push(at);
      },
      dispose: () => undefined,
    }),
    skyEnvironment: target,
  };
});

const grading = vi.hoisted(() => ({ given: [] as unknown[], links: false }));
const gpu = vi.hoisted(() => ({
  behind: false,
  renders: 0,
  background: [] as boolean[],
  onGpu: 1,
}));

vi.mock('./output', () => ({
  FrameOutput: class {
    beautiful = false;
    setAntialiasing = () => true;
    setRenderScale = () => false;
    owesStill = () => false;
    owesSettle = () => false;
    setGrading = (given: unknown) => {
      grading.given.push(given);
      return grading.links;
    };
    setExposure = () => undefined;
    setBackdrop = () => undefined;
    setAmbientOcclusion = () => undefined;
    useStencil = () => undefined;
    render = (scene: { traverse(visit: (o: object) => void): void }) => {
      gpu.renders += 1;
      scene.traverse((o) => {
        const shadow = (o as { shadow?: { needsUpdate: boolean } }).shadow;
        if (shadow) shadow.needsUpdate = false;
      });
    };
    gpuBehind = (background: boolean) => {
      gpu.background.push(background);
      return gpu.behind;
    };
    fence = { inFlight: () => gpu.onGpu, onGpu: () => [] };
    compile = () => Promise.resolve();
    dispose = () => undefined;
    onDrawn = () => undefined;
  },
  gpuIdle: () => Promise.resolve(),
}));

const rig = rigFor({ kind: 'free' });

function loop(
  governor: FrameGovernor,
  graphics: Graphics,
  children: ReactNode = <mesh />,
  pacedByXr = false,
) {
  return (
    <FrameLoop
      governor={governor}
      phone={false}
      rig={rig}
      emitters={[]}
      eye={false}
      beautiful={false}
      graphics={graphics}
      pacedByXr={pacedByXr}
    >
      {children}
    </FrameLoop>
  );
}

const got: { control?: FrameControl | undefined } = {};

function Control() {
  const control = useFrameControl();
  useEffect(() => {
    got.control = control;
  }, [control]);
  return null;
}

const living: SunInterior = {
  rooms: [
    {
      id: 'living',
      levelId: 'eg',
      outline: [
        [-3, -3],
        [3, -3],
        [3, 3],
        [-3, 3],
      ],
      floor: 0,
      ceiling: 2.5,
    },
  ],
  min: [-3, 0, -3],
  max: [3, 2.5, 3],
  portals: [],
};

function Stand() {
  const camera = useThree((s) => s.camera);
  useLayoutEffect(() => void camera.position.set(0, 1.6, 0), [camera]);
  return null;
}

const asked = { frames: 0 };

function Asked() {
  const set = useThree((s) => s.set);
  useLayoutEffect(() => {
    set((state) => ({
      invalidate: (frames) => {
        asked.frames += 1;
        state.invalidate(frames);
      },
    }));
  }, [set]);
  return null;
}

type Drawn = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const frames = async (drawn: Drawn, count: number) => {
  for (let i = 0; i < count; i++) await drawn.advanceFrames(1, 16);
};

const flush = async () => {
  for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
};

function inRoom(
  governor: FrameGovernor,
  minute: LightRig,
  extra?: ReactNode,
  chosen: Partial<Graphics> = {},
  emitters: readonly Emitter[] = [],
) {
  return (
    <FrameLoop
      governor={governor}
      phone={false}
      rig={minute}
      emitters={emitters}
      eye
      interior={living}
      beautiful={false}
      graphics={{
        ...graphicsDefaults(false),
        indirectLight: 'room',
        environmentLight: true,
        ...chosen,
      }}
    >
      <Stand />
      {extra}
    </FrameLoop>
  );
}

async function settle(drawn: Drawn, governor: FrameGovernor, advance: (ms: number) => void) {
  const settled = () => governor.state === 'settled';
  for (let step = 0; step < 10 && !settled(); step += 1) {
    advance(SETTLE_MS);
    await flush();
    if (!settled()) await drawn.advanceFrames(1, 16);
  }
}

const pointLights = (drawn: Drawn) => {
  const found: PointLight[] = [];
  drawn.scene.instance.traverse((o) => {
    if ((o as PointLight).isPointLight) found.push(o as PointLight);
  });
  return found;
};

describe('the frame loop with the graphics settings', () => {
  const desktop = graphicsDefaults(false);
  afterEach(() => {
    gpu.behind = false;
    gpu.onGpu = 1;
  });

  it('draws no frame while the GPU is behind the last one, asks for the next, and draws it once the GPU caught up', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const drawn = await ReactThreeTestRenderer.create(loop(governor, desktop, <Asked />));
    await frames(drawn, 3);
    const { renders } = gpu;
    const { frames: counted, heldFrames } = governor.perf();
    expect(renders).toBeGreaterThan(0);
    gpu.behind = true;
    asked.frames = 0;
    await frames(drawn, 3);
    expect(gpu.renders).toBe(renders);
    expect(asked.frames).toBe(3);
    gpu.behind = false;
    await drawn.advanceFrames(1, 16);
    expect(gpu.renders).toBe(renders + 1);
    expect(governor.perf()).toMatchObject({ frames: counted + 1, heldFrames });
  });

  it('draws every frame the XR compositor paces while the GPU is behind, and counts the frames still on it', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const drawn = await ReactThreeTestRenderer.create(loop(governor, desktop, <Asked />, true));
    await frames(drawn, 3);
    const { renders } = gpu;
    const before = viewerFrames().onGpu;
    gpu.behind = true;
    gpu.onGpu = 2;
    await frames(drawn, 3);
    expect(gpu.renders).toBe(renders + 3);
    expect(onGpuBetween(before, viewerFrames().onGpu)).toEqual({ mean: 2, most: 2 });
  });

  it('asks the GPU for an idle slot at rest and while only a pet walks, and for any slot while the view moves', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const drawn = await ReactThreeTestRenderer.create(loop(governor, desktop, <Asked />));
    const asked = async () => {
      gpu.background = [];
      await frames(drawn, 2);
      return new Set(gpu.background);
    };
    await frames(drawn, 3);
    expect(await asked()).toEqual(new Set([true]));
    governor.setMoving('actors', true);
    expect(await asked()).toEqual(new Set([true]));
    governor.setMoving('walk', true);
    expect(await asked()).toEqual(new Set([false]));
    governor.setMoving('walk', false);
    governor.setMoving('actors', false);
  });

  it('fits the shadows of a frame before the room light reads whether they are drawn', async () => {
    const order: string[] = [];
    const fit = vi.spyOn(SunShadowFrames.prototype, 'draw');
    const pending = vi.spyOn(SceneLights.prototype, 'shadowsPending');
    fit.mockImplementation(() => void order.push('fit'));
    pending.mockImplementation(() => {
      order.push('pending');
      return false;
    });
    try {
      const governor = new FrameGovernor(undefined, { stepDown: false });
      const drawn = await ReactThreeTestRenderer.create(loop(governor, desktop, <Asked />));
      await frames(drawn, 2);
      expect(order.slice(0, 2)).toEqual(['fit', 'pending']);
    } finally {
      fit.mockRestore();
      pending.mockRestore();
    }
  });

  it('keeps the lights and holds no frame when a light setting changes within them', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const drawn = await ReactThreeTestRenderer.create(loop(governor, desktop));
    await frames(drawn, 3);
    const lights = pointLights(drawn);
    expect(lights).toHaveLength(12);
    const { compileRuns, heldFrames } = governor.perf();
    const changes: Partial<Graphics>[] = [
      { lamps: 2 },
      { lamps: 0 },
      { shadows: false },
      { shadowLamps: 1 },
      { sunShadowMap: 4096 },
      { softShadows: false, dynamicLighting: false },
      { environmentLight: false },
      {},
    ];
    for (const change of changes) {
      await drawn.update(loop(governor, { ...desktop, ...change }));
      await drawn.advanceFrames(1, 16);
      expect(pointLights(drawn)).toEqual(lights);
    }
    expect(governor.perf()).toMatchObject({ compileRuns, heldFrames });
  });

  it('fades the shadows out and turns the environment light off at once', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const drawn = await ReactThreeTestRenderer.create(loop(governor, desktop));
    await frames(drawn, 3);
    expect(governor.perf().shadowLights).toBe(5);
    expect(governor.perf().environmentLight).toBeGreaterThan(0);
    await drawn.update(loop(governor, { ...desktop, shadows: false, environmentLight: false }));
    await drawn.advanceFrames(1, 16);
    expect(governor.perf()).toMatchObject({ shadowLights: 0, environmentLight: 0 });
    expect(finishMaterials('desktop').outdoorLight.intensity).toBe(0);
    await drawn.update(loop(governor, desktop));
    await drawn.advanceFrames(1, 16);
    expect(governor.perf().shadowLights).toBe(5);
    expect(governor.perf().environmentLight).toBeGreaterThan(0);
    expect(finishMaterials('desktop').outdoorLight.intensity).toBe(rig.environment);
  });

  it('makes more lights for more lamps than the view was made with, once, and holds the next frame for their programs', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const drawn = await ReactThreeTestRenderer.create(loop(governor, { ...desktop, lamps: 2 }));
    await frames(drawn, 3);
    const first = pointLights(drawn);
    expect(first).toHaveLength(2);
    const { compileRuns, heldFrames } = governor.perf();
    await drawn.update(loop(governor, desktop));
    await drawn.advanceFrames(1, 16);
    expect(pointLights(drawn)).toHaveLength(12);
    expect(pointLights(drawn).slice(0, 2)).toEqual(first);
    expect(governor.perf().compileRuns).toBe(compileRuns + 1);
    expect(governor.perf().heldFrames).toBeGreaterThan(heldFrames);
    await drawn.update(loop(governor, { ...desktop, lamps: 2 }));
    await frames(drawn, 3);
    await drawn.update(loop(governor, desktop));
    await frames(drawn, 3);
    expect(pointLights(drawn)).toHaveLength(12);
    expect(governor.perf().compileRuns).toBe(compileRuns + 1);
  });

  it('casts no shadow with shadows off', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const drawn = await ReactThreeTestRenderer.create(
      loop(governor, { ...graphicsDefaults(false), shadows: false }),
    );
    await frames(drawn, 3);
    const casting: unknown[] = [];
    drawn.scene.instance.traverse((o) => {
      if ((o as PointLight).isLight && (o as PointLight).castShadow) casting.push(o);
    });
    expect(casting).toHaveLength(0);
  });

  it('gives the output pass its grading, and holds a frame only for a new output program', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const drawn = await ReactThreeTestRenderer.create(loop(governor, desktop));
    await drawn.advanceFrames(2, 16);
    expect(grading.given.at(-1)).toEqual({
      toneMapping: 'neutral',
      exposure: 0,
      whiteBalance: 6500,
      contrast: 'medium',
      dither: true,
    });
    const held = governor.perf().heldFrames;
    await drawn.update(loop(governor, { ...desktop, exposure: 1 }));
    await drawn.advanceFrames(1, 16);
    expect(grading.given.at(-1)).toMatchObject({ exposure: 1, toneMapping: 'neutral' });
    expect(governor.perf().heldFrames).toBe(held);
    grading.links = true;
    await drawn.update(loop(governor, { ...desktop, exposure: 1, toneMapping: 'agx' }));
    await drawn.advanceFrames(1, 16);
    grading.links = false;
    expect(grading.given.at(-1)).toMatchObject({ exposure: 1, toneMapping: 'agx' });
    expect(governor.perf().heldFrames).toBeGreaterThan(held);
  });

  it('shows the lights the measuring page asks for over the settings, and the settings again after', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const drawn = await ReactThreeTestRenderer.create(loop(governor, desktop, <Control />));
    await frames(drawn, 3);
    const lights = pointLights(drawn);
    const { compileRuns, heldFrames } = governor.perf();
    expect(governor.perf().shadowLights).toBe(5);
    got.control?.askLights({ lamps: 0, shadows: false, environmentLight: false });
    await drawn.advanceFrames(1, 16);
    expect(governor.perf()).toMatchObject({ shadowLights: 0, environmentLight: 0, litLamps: 0 });
    await drawn.update(loop(governor, { ...desktop, shadowLamps: 1 }, <Control />));
    await drawn.advanceFrames(1, 16);
    expect(governor.perf().shadowLights).toBe(0);
    got.control?.askLights(undefined);
    await drawn.advanceFrames(1, 16);
    expect(governor.perf().shadowLights).toBe(2);
    expect(governor.perf().environmentLight).toBeGreaterThan(0);
    expect(pointLights(drawn)).toEqual(lights);
    expect(governor.perf()).toMatchObject({ compileRuns, heldFrames });
  });

  it('switches to the baked lamp light the measuring page asks for, and back to the setting after', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const drawn = await ReactThreeTestRenderer.create(loop(governor, desktop, <Control />));
    await frames(drawn, 3);
    expect(bakedLampsOn()).toBe(false);
    await ReactThreeTestRenderer.act(async () => {
      got.control?.askLights({ lampLight: 'baked', shadowLamps: 0 });
      await Promise.resolve();
    });
    await frames(drawn, 1);
    expect(bakedLampsOn()).toBe(true);
    await drawn.advanceFrames(1, 16);
    expect(governor.perf().shadowLights).toBe(1);
    await ReactThreeTestRenderer.act(async () => {
      got.control?.askLights(undefined);
      await Promise.resolve();
    });
    await frames(drawn, 1);
    expect(bakedLampsOn()).toBe(false);
    await drawn.unmount();
  });
});

describe('the frame loop with the surface variation', () => {
  afterEach(() => {
    surfaceSwitches.noise = true;
  });

  const noiseOf = (material: Parameters<typeof surfaceOf>[0]) =>
    surfaceOf(material).surfaceNoiseAmplitude.value;

  it('switches the floors’ and walls’ noise at once, holding no frame and compiling nothing', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const desktop = graphicsDefaults(false);
    const floor = finishMaterials('desktop').material('tile.oak-look');
    const drawn = await ReactThreeTestRenderer.create(loop(governor, desktop));
    await drawn.advanceFrames(2, 16);
    expect(noiseOf(floor)).toBe(SURFACE_NOISE.amplitude);
    const { heldFrames, compileRuns } = governor.perf();
    await drawn.update(loop(governor, { ...desktop, surfaceNoise: false }));
    await drawn.advanceFrames(1, 16);
    expect(noiseOf(floor)).toBe(0);
    await drawn.update(loop(governor, desktop));
    await drawn.advanceFrames(1, 16);
    expect(noiseOf(floor)).toBe(SURFACE_NOISE.amplitude);
    expect(governor.perf()).toMatchObject({ heldFrames, compileRuns });
  });

  it('turns the noise off on the next frame for the measure page’s what-if, the setting on', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const wall = finishMaterials('desktop').material('paint.plain');
    const drawn = await ReactThreeTestRenderer.create(loop(governor, graphicsDefaults(false)));
    await drawn.advanceFrames(2, 16);
    const { heldFrames, compileRuns } = governor.perf();
    surfaceSwitches.noise = false;
    await drawn.advanceFrames(1, 16);
    expect(noiseOf(wall)).toBe(0);
    surfaceSwitches.noise = true;
    await drawn.advanceFrames(1, 16);
    expect(noiseOf(wall)).toBe(SURFACE_NOISE.amplitude);
    expect(governor.perf()).toMatchObject({ heldFrames, compileRuns });
  });

  it('settles in a room the probe lights, captured once its first shadows are drawn, a capture of each new scene minute holding nothing', async () => {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock, { stepDown: false });
    probes.at = [];
    const drawn = await ReactThreeTestRenderer.create(inRoom(governor, { ...rig }));
    await frames(drawn, 2);
    expect(probes.at).toEqual([]);
    await frames(drawn, 1);
    expect(probes.at).toEqual([[0, 1.25, 0]]);
    for (let minute = 1; minute <= 3; minute += 1) {
      await drawn.update(inRoom(governor, { ...rig }));
      await frames(drawn, 2);
      expect(probes.at).toHaveLength(1 + minute);
      await settle(drawn, governor, advance);
      expect(governor.state).toBe('settled');
      expect(governor.held).toBe('');
    }
  });

  it('does not settle while the lamp bake is still baking, and settles once it is shown', async () => {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock, { stepDown: false });
    const baking = vi.spyOn(BakedLamps.prototype, 'baking', 'get').mockReturnValue(true);
    try {
      const drawn = await ReactThreeTestRenderer.create(
        inRoom(governor, { ...rig }, undefined, { lampLight: 'baked' }),
      );
      await frames(drawn, 2);
      await settle(drawn, governor, advance);
      expect(governor.state).not.toBe('settled');
      baking.mockReturnValue(false);
      await settle(drawn, governor, advance);
      expect(governor.state).toBe('settled');
      await drawn.unmount();
    } finally {
      baking.mockRestore();
      bakeLampLight(false);
    }
  });

  it('lights each room by its box with baked lamp light, and captures no room probe for it', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    probes.at = [];
    const dynamic = await ReactThreeTestRenderer.create(inRoom(governor, { ...rig }));
    await frames(dynamic, 3);
    expect(interiorUniforms.interiorRooms.value).toBe(0);
    const baked = await ReactThreeTestRenderer.create(
      inRoom(governor, { ...rig }, undefined, { lampLight: 'baked' }),
    );
    probes.at = [];
    await frames(baked, 3);
    expect(interiorUniforms.interiorRooms.value).toBe(living.rooms.length);
    expect(interiorUniforms.interiorScale.value[0]?.x).toBeGreaterThan(0);
    expect(probes.at).toEqual([]);
    expect(probeUniforms.probeWeight.value.toArray()).toEqual([0, 0]);
  });

  it('bakes the lamps of every room, the same light wherever the eye is', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const lamp: Emitter = {
      id: 'lamp',
      position: [0, 2.25, 0],
      color: '#ffd8a8',
      intensity: 65,
      range: 6,
      roomId: 'living',
      bounds: [{ low: [-3, 0, -3], high: [3, 2.5, 3] }],
    };
    const held = { camera: undefined as Camera | undefined };
    function Held() {
      const camera = useThree((state) => state.camera);
      useLayoutEffect(() => {
        held.camera = camera;
      }, [camera]);
      return null;
    }
    const chosen = { lampLight: 'baked' } as const;
    const drawn = await ReactThreeTestRenderer.create(
      inRoom(governor, { ...rig }, <Held />, chosen, [lamp]),
    );
    await frames(drawn, 2);
    await flush();
    await vi.waitFor(async () => {
      await frames(drawn, 1);
      expect(bakeUniforms.bakeVolume.value).not.toBeNull();
    });
    expect(bakedLampsOn()).toBe(true);
    const volume = bakeUniforms.bakeVolume.value;
    expect(bakeUniforms.bakeMap.value).not.toBeNull();
    expect(bakeUniforms.bakeIntensity.value).toBeCloseTo(
      (rig.lamps.on ? rig.lamps.intensity : 0) * BAKED_GAIN.lamps,
      6,
    );
    bakedSky(rig).forEach((sky, axis) =>
      expect(bakeUniforms.bakeSky.value.getComponent(axis)).toBeCloseTo(sky * BAKED_GAIN.sky, 5),
    );
    const slab = bakeUniforms.bakeSlab.value[0]?.toArray();
    held.camera?.position.set(2.5, 1.6, -2.5);
    await frames(drawn, 3);
    expect(bakeUniforms.bakeVolume.value).toBe(volume);
    expect(bakeUniforms.bakeSlab.value[0]?.toArray()).toEqual(slab);
    await drawn.unmount();
    bakeLampLight(false);
  });

  it('lights the room in the frame of its capture, and settles asking for no frame of its own', async () => {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock, { stepDown: false });
    probes.at = [];
    asked.frames = 0;
    const drawn = await ReactThreeTestRenderer.create(inRoom(governor, { ...rig }, <Asked />));
    for (let frame = 0; frame < 4 && probes.at.length === 0; frame += 1)
      await drawn.advanceFrames(1, 16);
    expect(probes.at).toHaveLength(1);
    expect(probeUniforms.probeWeight.value.x).toBe(1);
    expect(probeUniforms.probeSh0.value).not.toBeNull();
    const drawsBefore = gpu.renders;
    asked.frames = 0;
    for (let step = 0; step < 10 && governor.state !== 'settled'; step += 1) {
      advance(SETTLE_MS);
      await flush();
    }
    expect(governor.state).toBe('settled');
    expect(governor.held).toBe('');
    expect(gpu.renders).toBe(drawsBefore);
    expect(asked.frames).toBe(0);
    expect(probes.at).toHaveLength(1);
  });
});
