import { useThree, type RootState } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useEffect } from 'react';
import { Texture } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { finishMaterials, releaseOtherDevices } from '../finishes/materials';
import { graphicsDefaults } from '../graphics/settings';
import { rigFor } from '../lighting/rig';
import { FrameGovernor } from '../quality/governor';
import { FrameLoop } from './Frame';

const order = vi.hoisted((): string[] => []);

vi.mock('../lighting/environment', () => {
  const target = () => ({ texture: { mipmaps: [] }, dispose: () => undefined });
  return {
    sceneEnvironment: () => ({
      studio: null,
      room: target,
      irradiance: () => Promise.resolve({ coefficients: [] }),
      dispose: () => undefined,
    }),
    skyEnvironment: target,
  };
});

vi.mock('./output', async (original) => {
  const real = await original<typeof import('./output')>();
  return {
    ...real,
    FrameOutput: class extends real.FrameOutput {
      override render() {
        order.push('draw');
      }
      override compile() {
        return Promise.resolve();
      }
    },
    gpuIdle: () => Promise.resolve(),
  };
});

vi.mock('../finishes/load', async (original) => ({
  ...(await original<typeof import('../finishes/load')>()),
  loadFromNetwork: () => Promise.resolve(new Texture()),
}));

function Renderer({ onRenderer }: { onRenderer(gl: RootState['gl']): void }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    onRenderer(gl);
  }, [gl, onRenderer]);
  return null;
}

async function arrivals() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

async function frameLoop() {
  const seen: { gl?: RootState['gl'] } = {};
  const drawn = await ReactThreeTestRenderer.create(
    <FrameLoop
      governor={new FrameGovernor(undefined, { stepDown: false })}
      phone={false}
      rig={rigFor({ kind: 'free' })}
      emitters={[]}
      eye={false}
      beautiful={false}
      graphics={graphicsDefaults(false)}
    >
      <Renderer
        onRenderer={(gl) => {
          seen.gl = gl;
        }}
      />
    </FrameLoop>,
  );
  await drawn.advanceFrames(2, 16);
  if (!seen.gl) throw new Error('the frame loop has no renderer');
  vi.spyOn(seen.gl, 'initTexture').mockImplementation(() => void order.push('upload'));
  order.length = 0;
  const { textures } = finishMaterials('desktop');
  textures.request('tile.oak-look');
  await arrivals();
  return { drawn, textures };
}

afterEach(() => {
  vi.useRealTimers();
  releaseOtherDevices('phone');
  order.length = 0;
});

describe('the frame loop and the textures that arrive', () => {
  it('uploads one texture a task between frames, and a frame draws all handed over before it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { drawn, textures } = await frameLoop();
    expect(textures.counts()).toEqual({ loaded: 0, failed: 0, pending: 3 });
    vi.advanceTimersToNextTimer();
    expect(order).toEqual(['upload']);
    expect(textures.counts()).toEqual({ loaded: 1, failed: 0, pending: 2 });
    vi.advanceTimersToNextTimer();
    vi.advanceTimersToNextTimer();
    expect(order).toEqual(['upload', 'upload', 'upload']);
    expect(textures.counts()).toEqual({ loaded: 3, failed: 0, pending: 0 });
    await drawn.advanceFrames(1, 16);
    expect(order).toEqual(['upload', 'upload', 'upload', 'draw']);
    await drawn.unmount();
  });

  it('hands over at once what still waits when it goes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { drawn, textures } = await frameLoop();
    await drawn.unmount();
    vi.runAllTimers();
    expect(order).toEqual([]);
    expect(textures.counts()).toEqual({ loaded: 3, failed: 0, pending: 0 });
    expect(Object.keys(textures.maps('tile.oak-look')).sort()).toEqual([
      'color',
      'normal',
      'roughness',
    ]);
  });
});
