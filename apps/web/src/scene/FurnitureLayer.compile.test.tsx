import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { Material, Mesh } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LACQUER } from '../catalog/cabinet';
import { box } from '../catalog/parts';
import { finishMaterials } from '../finishes/materials';
import { FrameGovernor } from '../quality/governor';
import { FrameContext, type FrameControl } from './frameControl';
import { FurnitureLayer, type FurnitureHandlers, type FurnitureView } from './FurnitureLayer';

const BED_PARTS = [box([0, 0.25, 0], [1, 0.5, 2], '#888888', 'body')];
const view = (id: string, x = 0): FurnitureView => ({
  id,
  position: [x, 0, 0],
  rotationY: 0,
  size: { width: 1, depth: 2, height: 0.5 },
  parts: BED_PARTS,
  selected: false,
  colliding: false,
});

const table = box([0, 0.2, 0], [1, 0.4, 0.6], '#888888', 'body', LACQUER);
const side = {
  ...box([1, 0.2, 0], [0.5, 0.4, 0.5], '#888888', 'body', LACQUER),
  loose: true as const,
};
const loose = (x = 0, selected = false): FurnitureView => ({
  ...view('coffee-table-1', x),
  parts: LOOSE_PARTS,
  loose: { center: [1, 0], rotationY: 0, radius: 0.35 },
  selected,
});
const LOOSE_PARTS = [table, side];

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
    idle: () => Promise.resolve(),
    drawNow: vi.fn(),
    askLights: vi.fn(),
    baking: () => false,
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

  it("keeps a loose item's batches while it or a neighbour moves, so it compiles nothing", async () => {
    const { frame, layer } = control();
    const renderer = await ReactThreeTestRenderer.create(layer([view('bed-1'), loose(3)]));
    const layerRoot = renderer.scene.children[0]?.instance;
    const geometries = () =>
      renderer.scene
        .findAll((n) => n.type === 'Mesh' && (n.instance as Mesh).parent !== layerRoot)
        .map((n) => (n.instance as Mesh).geometry.uuid);
    const first = geometries();
    expect(first).toHaveLength(3);
    const compiles = vi.mocked(frame.materialsChanged).mock.calls.length;
    await renderer.update(layer([{ ...view('bed-1', 0.1), colliding: true }, loose(3)]));
    await renderer.update(layer([view('bed-1', 0.2), loose(3.1)]));
    expect(geometries()).toEqual(first);
    expect(frame.materialsChanged).toHaveBeenCalledTimes(compiles);
  });

  it("keeps the selection rings' material when the selection ends, so it links once", async () => {
    const { layer } = control();
    const renderer = await ReactThreeTestRenderer.create(layer([loose(0, true)]));
    const ring = renderer.scene
      .findAll((n) => n.type === 'Mesh')
      .map((n) => (n.instance as Mesh).material as Material)
      .find((m) => m.type === 'MeshBasicMaterial');
    expect(ring).toBeDefined();
    const disposed = vi.fn();
    ring?.addEventListener('dispose', disposed);
    await renderer.update(layer([loose(0)]));
    await renderer.update(layer([loose(0, true)]));
    await renderer.update(layer([loose(0)]));
    expect(disposed).not.toHaveBeenCalled();
  });
});
