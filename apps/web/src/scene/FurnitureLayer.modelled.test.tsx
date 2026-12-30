import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { Mesh, Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { box } from '../catalog/parts';
import { FurnitureLayer, type FurnitureHandlers, type FurnitureView } from './FurnitureLayer';
import { modelledPieces } from './modelledPieces';

const BOX = [box([0, 0.046, 0], [0.056, 0.092, 0.055], '#2e3033', 'body')];
const DESK = [box([0, 0.37, 0], [1.2, 0.74, 0.6], '#888888', 'body')];

const view = (id: string, x: number, parts = BOX, more = {}): FurnitureView => ({
  id,
  position: [x, 0, 0],
  rotationY: 0,
  size: { width: 0.056, depth: 0.055, height: 0.092 },
  parts,
  selected: false,
  colliding: false,
  ...more,
});

const handlers = (): FurnitureHandlers => ({
  onSelect: vi.fn(),
  onMoveStart: vi.fn(),
  onMove: vi.fn(),
  onRotateStart: vi.fn(),
  onRotate: vi.fn(),
  onDragEnd: vi.fn(),
});

function drawn(object: Object3D) {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

const triangles = (mesh: Mesh) => (mesh.geometry.getIndex()?.count ?? 0) / 3;

describe("a model type's box", () => {
  it('is drawn until its model is, then hidden but still there to be picked', async () => {
    const items = [view('camera', 0, BOX, { model: 'electric.emeet-pixy' }), view('desk', 2, DESK)];
    const renderer = await ReactThreeTestRenderer.create(
      <FurnitureLayer items={items} handlers={handlers()} editable={false} />,
    );
    const shown = () =>
      renderer.scene
        .findAll((n) => n.type === 'Mesh')
        .map((n) => n.instance as Mesh)
        .filter(drawn)
        .map(triangles);
    expect(shown()).toEqual([24]);

    await ReactThreeTestRenderer.act(async () =>
      modelledPieces.set(renderer.scene.instance, new Set(['camera'])),
    );
    expect(shown()).toEqual([12]);
    const camera = renderer.scene
      .findAll((n) => n.type === 'Mesh')
      .map((n) => n.instance as Mesh)
      .find(
        (mesh) => !drawn(mesh) && triangles(mesh) === 12 && mesh.parent?.parent?.position.x === 0,
      );
    expect(camera).toBeDefined();
    await renderer.unmount();
  });

  it.each([{ selected: true }, { colliding: true }])(
    'wraps its model again while %o, for the glow and tint of that state',
    async (state) => {
      const items = [view('camera', 0, BOX, { model: 'electric.emeet-pixy', ...state })];
      const renderer = await ReactThreeTestRenderer.create(
        <FurnitureLayer items={items} handlers={handlers()} editable={false} />,
      );
      await ReactThreeTestRenderer.act(async () =>
        modelledPieces.set(renderer.scene.instance, new Set(['camera'])),
      );
      const visible = renderer.scene
        .findAll((n) => n.type === 'Mesh')
        .map((n) => n.instance as Mesh)
        .filter(drawn);
      expect(visible.map(triangles)).toEqual([12]);
      await renderer.unmount();
    },
  );

  it('stays when another piece of the same id has no model', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <FurnitureLayer items={[view('camera', 0, BOX)]} handlers={handlers()} />,
    );
    await ReactThreeTestRenderer.act(async () =>
      modelledPieces.set(renderer.scene.instance, new Set(['camera'])),
    );
    const visible = renderer.scene
      .findAll((n) => n.type === 'Mesh')
      .map((n) => n.instance as Mesh)
      .filter(drawn);
    expect(visible.map(triangles)).toEqual([12]);
    await renderer.unmount();
  });
});
