import ReactThreeTestRenderer from '@react-three/test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { FrameView } from './SceneCanvas';

const frame = (key: number) => ({
  key,
  center: [0, 0, 0] as [number, number, number],
  from: [1, 1, 1] as [number, number, number],
  radius: 2,
});

describe('FrameView', () => {
  it('says which frame it applied, once the camera stands there', async () => {
    const onApplied = vi.fn();
    const renderer = await ReactThreeTestRenderer.create(
      <FrameView frame={frame(1)} onApplied={onApplied} />,
    );
    await vi.waitFor(() => expect(onApplied).toHaveBeenLastCalledWith(1));
    await renderer.update(<FrameView frame={frame(2)} onApplied={onApplied} />);
    await vi.waitFor(() => expect(onApplied).toHaveBeenLastCalledWith(2));
    expect(onApplied).toHaveBeenCalledTimes(2);
  });
});
