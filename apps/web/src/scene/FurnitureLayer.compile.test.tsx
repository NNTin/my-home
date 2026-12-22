import ReactThreeTestRenderer from '@react-three/test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { box } from '../catalog/parts';
import { finishMaterials } from '../finishes/materials';
import { FrameGovernor } from '../quality/governor';
import { FrameContext, type FrameControl } from './frameControl';
import { FurnitureLayer, type FurnitureHandlers, type FurnitureView } from './FurnitureLayer';

const view = (id: string, x = 0): FurnitureView => ({
  id,
  position: [x, 0, 0],
  rotationY: 0,
  size: { width: 1, depth: 2, height: 0.5 },
  parts: [box([0, 0.25, 0], [1, 0.5, 2], '#888888', 'body')],
  selected: false,
  colliding: false,
});

const handlers: FurnitureHandlers = {
  onSelect: vi.fn(),
  onMoveStart: vi.fn(),
  onMove: vi.fn(),
  onRotateStart: vi.fn(),
  onRotate: vi.fn(),
  onDragEnd: vi.fn(),
};

function control() {
  const frame: FrameControl = {
    governor: new FrameGovernor(),
    castersChanged: vi.fn(),
    materialsChanged: vi.fn(),
    finishes: finishMaterials('phone'),
    finishShown: vi.fn(),
    cameraJumped: vi.fn(),
    useStencil: vi.fn(),
    beautifulReady: () => Promise.resolve(false),
    drawNow: vi.fn(),
  };
  const layer = (items: FurnitureView[]) => (
    <FrameContext.Provider value={frame}>
      <FurnitureLayer items={items} handlers={handlers} />
    </FrameContext.Provider>
  );
  return { frame, layer };
}

describe('the furniture layer while an item is dragged', () => {
  it('compiles nothing when an item glows or stops glowing, only when items come or go', async () => {
    const { frame, layer } = control();
    const renderer = await ReactThreeTestRenderer.create(layer([view('bed-1'), view('desk-1', 3)]));
    expect(frame.materialsChanged).toHaveBeenCalledTimes(1);
    await renderer.update(layer([{ ...view('bed-1', 0.1), selected: true }, view('desk-1', 3)]));
    await renderer.update(layer([{ ...view('bed-1', 0.2), colliding: true }, view('desk-1', 3)]));
    await renderer.update(layer([{ ...view('bed-1', 0.3), selected: true }, view('desk-1', 3)]));
    expect(frame.materialsChanged).toHaveBeenCalledTimes(1);
    expect(frame.castersChanged).toHaveBeenCalledTimes(4);
    await renderer.update(layer([view('bed-1')]));
    expect(frame.materialsChanged).toHaveBeenCalledTimes(2);
  });
});
