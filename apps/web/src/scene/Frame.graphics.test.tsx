import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, type ReactNode } from 'react';
import type { PointLight } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { finishMaterials } from '../finishes/materials';
import { SURFACE_NOISE, surfaceOf, surfaceSwitches } from '../finishes/surface';
import { graphicsDefaults, type Graphics } from '../graphics/settings';
import { rigFor, type LightRig } from '../lighting/rig';
import type { SunInterior } from '../lighting/sunShadow';
import { PROBE_HOLD_MS } from '../lighting/probe';
import { FrameGovernor, SETTLE_MS } from '../quality/governor';
import { fakeClock } from '../test/governorRig';
import { FrameLoop } from './Frame';
import { useFrameControl, type FrameControl } from './frameControl';

const probes = vi.hoisted(() => ({
  at: [] as unknown[],
  lands: true,
  afterDraws: 0,
  waiting: [] as { at: number; land: () => void }[],
  landed: 0,
}));

vi.mock('../lighting/environment', () => {
  const target = () => ({ texture: { mipmaps: [] }, dispose: () => undefined });
  return {
    sceneEnvironment: () => ({
      studio: null,
      room: target,
      irradiance: (_scene: unknown, at: unknown) => {
        probes.at.push(at);
        if (!probes.lands) return new Promise<never>(() => undefined);
        if (!probes.afterDraws) return Promise.resolve({ coefficients: [] });
        return new Promise((resolve) =>
          probes.waiting.push({
            at: gpu.renders + probes.afterDraws,
            land: () => {
              probes.landed += 1;
              resolve({ coefficients: [] });
            },
          }),
        );
      },
      dispose: () => undefined,
    }),
    skyEnvironment: target,
  };
});

const grading = vi.hoisted(() => ({ given: [] as unknown[], links: false }));
const gpu = vi.hoisted(() => ({ behind: false, renders: 0 }));

vi.mock('./output', () => ({
  FrameOutput: class {
    beautiful = false;
    setAntialiasing = () => true;
    setRenderScale = () => false;
    owesStill = () => false;
    setGrading = (given: unknown) => {
      grading.given.push(given);
      return grading.links;
    };
    setExposure = () => undefined;
    setBackdrop = () => undefined;
    setAmbientOcclusion = () => undefined;
    useStencil = () => undefined;
    render = () => {
      gpu.renders += 1;
      const due = probes.waiting.filter(({ at }) => at <= gpu.renders);
      probes.waiting = probes.waiting.filter(({ at }) => at > gpu.renders);
      for (const { land } of due) land();
    };
    gpuBehind = () => gpu.behind;
    compile = () => Promise.resolve();
    dispose = () => undefined;
  },
  gpuIdle: () => Promise.resolve(),
  DRAWN_WAIT_MS: 0,
}));

const rig = rigFor({ kind: 'free' });

function loop(governor: FrameGovernor, graphics: Graphics, children: ReactNode = <mesh />) {
  return (
    <FrameLoop
      governor={governor}
      phone={false}
      rig={rig}
      emitters={[]}
      eye={false}
      beautiful={false}
      graphics={graphics}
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

function inRoom(governor: FrameGovernor, minute: LightRig, extra?: ReactNode) {
  return (
    <FrameLoop
      governor={governor}
      phone={false}
      rig={minute}
      emitters={[]}
      eye
      interior={living}
      beautiful={false}
      graphics={{ ...graphicsDefaults(false), indirectLight: 'room', environmentLight: true }}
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

  it('settles in a room the probe lights, a capture of each new scene minute holding nothing', async () => {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock, { stepDown: false });
    probes.at = [];
    const drawn = await ReactThreeTestRenderer.create(inRoom(governor, { ...rig }));
    await frames(drawn, 2);
    expect(probes.at).toEqual([[0, 1.25, 0]]);
    for (let minute = 1; minute <= 3; minute += 1) {
      await drawn.update(inRoom(governor, { ...rig }));
      await drawn.advanceFrames(1, 16);
      expect(probes.at).toHaveLength(1 + minute);
      await settle(drawn, governor, advance);
      expect(governor.state).toBe('settled');
      expect(governor.held).toBe('');
    }
  });

  it('holds the view for a room’s first light only until the bound, when its capture never lands', async () => {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock, { stepDown: false });
    const now = { t: 0 };
    const spied = vi.spyOn(performance, 'now').mockImplementation(() => now.t);
    probes.at = [];
    probes.lands = false;
    try {
      const drawn = await ReactThreeTestRenderer.create(inRoom(governor, { ...rig }));
      await frames(drawn, 2);
      expect(probes.at).toHaveLength(1);
      await settle(drawn, governor, advance);
      expect(governor.state).toBe('moving');
      expect(governor.held).toBe('frame');
      now.t = PROBE_HOLD_MS;
      await settle(drawn, governor, advance);
      expect(governor.state).toBe('settled');
      expect(probes.at).toHaveLength(1);
    } finally {
      probes.lands = true;
      spied.mockRestore();
    }
  });

  it('keeps drawing while a room’s first light is on its way, so a read back that lands only after the next frames is in the settled view', async () => {
    const { clock, advance } = fakeClock();
    const governor = new FrameGovernor(clock, { stepDown: false });
    probes.at = [];
    probes.afterDraws = 2;
    probes.landed = 0;
    asked.frames = 0;
    try {
      const drawn = await ReactThreeTestRenderer.create(inRoom(governor, { ...rig }, <Asked />));
      await drawn.advanceFrames(1, 16);
      for (let step = 0; step < 20 && governor.state !== 'settled'; step += 1) {
        advance(SETTLE_MS);
        await flush();
        if (asked.frames > 0) {
          asked.frames = 0;
          await drawn.advanceFrames(1, 16);
          await flush();
        }
      }
      expect(probes.at).toHaveLength(1);
      expect(probes.landed).toBe(1);
      expect(governor.state).toBe('settled');
    } finally {
      probes.afterDraws = 0;
      probes.waiting = [];
    }
  });
});
