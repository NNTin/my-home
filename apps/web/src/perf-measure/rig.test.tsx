import ReactThreeTestRenderer from '@react-three/test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { graphicsDefaults } from '../graphics/settings';
import { rigFor } from '../lighting/rig';
import { FrameGovernor } from '../quality/governor';
import { FrameLoop } from '../scene/Frame';
import { bridge, MeasureRig } from './rig';
import { lightsAsked } from './what-if';

vi.mock('../lighting/environment', () => {
  const target = () => ({ texture: { mipmaps: [] }, dispose: () => undefined });
  return {
    sceneEnvironment: () => ({
      studio: null,
      room: target,
      irradiance: () => undefined,
      dispose: () => undefined,
    }),
    skyEnvironment: target,
  };
});

vi.mock('../scene/output', () => ({
  FrameOutput: class {
    beautiful = false;
    setAntialiasing = () => true;
    setRenderScale = () => false;
    owesStill = () => false;
    setGrading = () => false;
    setExposure = () => undefined;
    setBackdrop = () => undefined;
    setAmbientOcclusion = () => undefined;
    useStencil = () => undefined;
    render = () => undefined;
    gpuBehind = () => false;
    fence = { inFlight: () => 1, onGpu: () => [] };
    compile = () => Promise.resolve();
    dispose = () => undefined;
    onDrawn = () => undefined;
  },
  gpuIdle: () => Promise.resolve(),
}));

const rig = rigFor({ kind: 'free' });

function page(governor: FrameGovernor, measuring: boolean) {
  return (
    <FrameLoop
      governor={governor}
      phone={false}
      rig={rig}
      emitters={[]}
      eye={false}
      beautiful={false}
      graphics={graphicsDefaults(false)}
    >
      <mesh />
      {measuring && <MeasureRig governor={governor} setWhole={() => undefined} />}
    </FrameLoop>
  );
}

type Drawn = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const frames = async (drawn: Drawn, count: number) => {
  for (let i = 0; i < count; i++) await drawn.advanceFrames(1, 16);
};

describe('the rig of the measure page', () => {
  it('shows a light what-if through the frame loop, on the lights it has, until the page leaves', async () => {
    const governor = new FrameGovernor(undefined, { stepDown: false });
    const drawn = await ReactThreeTestRenderer.create(page(governor, true));
    await frames(drawn, 3);
    const { compileRuns, heldFrames } = governor.perf();
    expect(governor.perf().shadowLights).toBe(5);

    bridge.setLights(lightsAsked('shadows-off'));
    await frames(drawn, 2);
    expect(governor.perf().shadowLights).toBe(0);

    bridge.setLights(lightsAsked('environment-off'));
    await frames(drawn, 2);
    expect(governor.perf()).toMatchObject({ shadowLights: 5, environmentLight: 0 });

    await drawn.update(page(governor, false));
    await frames(drawn, 2);
    expect(governor.perf().environmentLight).toBeGreaterThan(0);

    bridge.setLights(lightsAsked('shadows-off'));
    await frames(drawn, 2);
    expect(governor.perf()).toMatchObject({ shadowLights: 5, compileRuns, heldFrames });
  });
});
