import ReactThreeTestRenderer from '@react-three/test-renderer';
import { Ray, Raycaster, Vector3, type Mesh, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { box } from '../catalog/parts';
import { FurnitureLayer, type FurnitureHandlers, type FurnitureView } from './FurnitureLayer';

const BED = [box([0, 0.25, 0], [1, 0.5, 2], '#888888', 'body')];
const CABINET = [
  box([0, 0.5, 0], [0.8, 1, 0.4], '#664422', 'body'),
  box([0, 0.5, 0.21], [0.7, 0.9, 0.01], '#ffffff', 'body', { transparent: true, opacity: 0.3 }),
];

const view = (id: string, x: number, parts = BED, state = {}): FurnitureView => ({
  id,
  position: [x, 0, 0],
  rotationY: 0,
  size: { width: 1, depth: 2, height: 0.5 },
  parts,
  selected: false,
  colliding: false,
  ...state,
});

const handlers = (): FurnitureHandlers => ({
  onSelect: vi.fn(),
  onMoveStart: vi.fn(),
  onMove: vi.fn(),
  onRotateStart: vi.fn(),
  onRotate: vi.fn(),
  onDragEnd: vi.fn(),
});

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const meshes = (renderer: Renderer) =>
  renderer.scene.findAll((n) => n.type === 'Mesh').map((n) => n.instance as Mesh);

function drawn(object: Object3D) {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

const triangles = (mesh: Mesh) => (mesh.geometry.getIndex()?.count ?? 0) / 3;

const down = (x: number) => new Ray(new Vector3(x, 5, 0.3), new Vector3(0, -1, 0));

const press = (ray: Ray, pointerId = 1) => ({
  button: 0,
  pointerId,
  ray,
  nativeEvent: { target: document.createElement('canvas'), clientX: 0, clientY: 0 },
  target: { setPointerCapture: vi.fn(), releasePointerCapture: vi.fn() },
  stopPropagation: vi.fn(),
});

describe('furniture merged per material', () => {
  it('draws the resting pieces as one mesh a material, and a translucent part with its piece', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <FurnitureLayer
        items={[view('bed-1', 0), view('bed-2', 3), view('cabinet-1', 6, CABINET)]}
        handlers={handlers()}
      />,
    );
    const shown = meshes(renderer).filter(drawn);
    expect(shown.map(triangles).sort((a, b) => a - b)).toEqual([12, 36]);
    expect(meshes(renderer)).toHaveLength(5);
    const covers = meshes(renderer).map((m) => {
      const { cover } = m.userData as { cover?: boolean };
      return [drawn(m), triangles(m), cover] as const;
    });
    expect(covers).toContainEqual([true, 36, false]);
    expect(covers.filter(([shown, , cover]) => !shown && cover === true)).toHaveLength(3);
    expect(covers).toContainEqual([true, 12, undefined]);
  });

  it('draws a selected or colliding piece on its own, out of the merged mesh', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <FurnitureLayer
        items={[
          view('bed-1', 0, BED, { selected: true }),
          view('bed-2', 3, BED, { colliding: true }),
          view('bed-3', 6),
        ]}
        handlers={handlers()}
        editable={false}
      />,
    );
    expect(meshes(renderer).filter(drawn).map(triangles)).toEqual([12, 12, 12]);
    const glows = meshes(renderer)
      .filter(drawn)
      .map((m) => (m.material as { emissiveIntensity?: number }).emissiveIntensity);
    expect(glows.filter((g) => g === 0.4)).toHaveLength(1);
    expect(glows.filter((g) => g === 0.55)).toHaveLength(1);
  });

  it('picks a merged piece by its own shape and drags it', async () => {
    const held = handlers();
    const renderer = await ReactThreeTestRenderer.create(
      <FurnitureLayer items={[view('bed-1', 0), view('bed-2', 3)]} handlers={held} />,
    );
    renderer.scene.instance.updateMatrixWorld(true);
    const groups = renderer.scene.findAll((n) => n.type === 'Group' && 'onPointerDown' in n.props);
    expect(groups).toHaveLength(2);
    const hit = groups.filter((g) => {
      const ray = down(3);
      return new Raycaster(ray.origin, ray.direction).intersectObject(g.instance, true).length > 0;
    });
    expect(hit).toHaveLength(1);
    const [piece] = hit;
    if (!piece) throw new Error('no piece under the pointer');
    expect(drawn(piece.instance.children[0] ?? piece.instance)).toBe(false);
    const start = press(down(3));
    (piece.props.onPointerDown as (e: unknown) => void)(start);
    expect(held.onMoveStart).toHaveBeenCalledWith('bed-2');
    expect(start.target.setPointerCapture).toHaveBeenCalledWith(1);
    (piece.props.onPointerMove as (e: unknown) => void)(press(down(3.5)));
    expect(held.onMove).toHaveBeenCalledWith('bed-2', [3.5, 0]);
    (piece.props.onPointerUp as (e: unknown) => void)(press(down(3.5)));
    expect(held.onDragEnd).toHaveBeenCalledTimes(1);
  });

  it('takes a piece out of the merged mesh while it is dragged, and leaves the others merged', async () => {
    const layer = (items: FurnitureView[]) => (
      <FurnitureLayer items={items} handlers={handlers()} />
    );
    const renderer = await ReactThreeTestRenderer.create(
      layer([view('bed-1', 0), view('bed-2', 3), view('bed-3', 6)]),
    );
    const merged = () => meshes(renderer).filter((m) => drawn(m) && triangles(m) > 12);
    expect(merged().map(triangles)).toEqual([36]);
    await renderer.update(
      layer([view('bed-1', 0), view('bed-2', 3.1, BED, { selected: true }), view('bed-3', 6)]),
    );
    const [resting] = merged();
    expect(resting && triangles(resting)).toBe(24);
    await renderer.update(
      layer([view('bed-1', 0), view('bed-2', 3.4, BED, { selected: true }), view('bed-3', 6)]),
    );
    expect(merged()[0]?.geometry).toBe(resting?.geometry);
    await renderer.update(layer([view('bed-1', 0), view('bed-2', 3.4), view('bed-3', 6)]));
    const [after] = merged();
    expect(after && triangles(after)).toBe(36);
    after?.geometry.computeBoundingBox();
    expect(after?.geometry.boundingBox?.max.x).toBeCloseTo(6.5);
  });
});
