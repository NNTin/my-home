import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { PointLight } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { graphicsDefaults, type Graphics } from '../graphics/settings';
import { rigFor } from '../lighting/rig';
import { FrameGovernor } from '../quality/governor';
import { FrameLoop } from './Frame';

vi.mock('../lighting/environment', () => ({
  studioEnvironment: () => ({ texture: null, dispose: () => undefined }),
}));

const grading = vi.hoisted(() => ({ given: [] as unknown[], links: false }));

vi.mock('./output', () => ({
  FrameOutput: class {
    beautiful = false;
    setAntialiasing = () => true;
    setGrading = (given: unknown) => {
      grading.given.push(given);
      return grading.links;
    };
    setExposure = () => undefined;
    setBackdrop = () => undefined;
    setAmbientOcclusion = () => undefined;
    useStencil = () => undefined;
    render = () => undefined;
    compile = () => Promise.resolve();
    dispose = () => undefined;
  },
  gpuIdle: () => Promise.resolve(),
}));

const rig = rigFor({ kind: 'free' });

function loop(governor: FrameGovernor, graphics: Graphics) {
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
      <mesh />
    </FrameLoop>
  );
}

type Drawn = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const pointLights = (drawn: Drawn) => {
  const found: PointLight[] = [];
  drawn.scene.instance.traverse((o) => {
    if ((o as PointLight).isPointLight) found.push(o as PointLight);
  });
  return found;
};

describe('the frame loop with the graphics settings', () => {
  it('builds the lights again for fewer lamps and holds the next frame for their programs', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const desktop = graphicsDefaults(false);
    const drawn = await ReactThreeTestRenderer.create(loop(governor, desktop));
    await drawn.advanceFrames(2, 16);
    expect(pointLights(drawn)).toHaveLength(12);
    const held = governor.perf().heldFrames;
    await drawn.update(loop(governor, { ...desktop, lamps: 2 }));
    await drawn.advanceFrames(1, 16);
    expect(pointLights(drawn)).toHaveLength(2);
    expect(governor.perf().heldFrames).toBeGreaterThan(held);
  });

  it('casts no shadow with shadows off', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const drawn = await ReactThreeTestRenderer.create(
      loop(governor, { ...graphicsDefaults(false), shadows: false }),
    );
    await drawn.advanceFrames(2, 16);
    const casting: unknown[] = [];
    drawn.scene.instance.traverse((o) => {
      if ((o as PointLight).isLight && (o as PointLight).castShadow) casting.push(o);
    });
    expect(casting).toHaveLength(0);
  });

  it('gives the output pass its grading, and holds a frame only for a new output program', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const desktop = graphicsDefaults(false);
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

  it('keeps the lights when only soft shadows or dynamic lighting change', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const desktop = graphicsDefaults(false);
    const drawn = await ReactThreeTestRenderer.create(loop(governor, desktop));
    await drawn.advanceFrames(2, 16);
    const before = pointLights(drawn)[0];
    await drawn.update(loop(governor, { ...desktop, softShadows: false, dynamicLighting: false }));
    await drawn.advanceFrames(1, 16);
    expect(pointLights(drawn)[0]).toBe(before);
  });
});
