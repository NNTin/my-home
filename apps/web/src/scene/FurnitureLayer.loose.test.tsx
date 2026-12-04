import ReactThreeTestRenderer from '@react-three/test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { box } from '../catalog/parts';
import {
  FurnitureLayer,
  looseCenter,
  type FurnitureHandlers,
  type FurnitureView,
} from './FurnitureLayer';

const item: FurnitureView = {
  id: 'tables-1',
  position: [1, 0, 2],
  rotationY: Math.PI / 2,
  size: { width: 0.9, depth: 0.4, height: 0.38 },
  parts: [
    box([0, 0.19, 0], [0.9, 0.38, 0.4], '#222222', 'frame'),
    { ...box([-0.8, 0.22, 0], [0.5, 0.44, 0.5], '#222222', 'frame'), loose: true },
  ],
  loose: { center: [-0.8, 0], rotationY: 0, radius: 0.25 },
  selected: true,
  colliding: false,
};

const handlers = (): FurnitureHandlers => ({
  onSelect: vi.fn(),
  onMoveStart: vi.fn(),
  onMove: vi.fn(),
  onRotateStart: vi.fn(),
  onRotate: vi.fn(),
  onDragEnd: vi.fn(),
  onPieceMove: vi.fn(),
  onPieceTurn: vi.fn(),
});

type Node = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>['scene']['children'][number];

const render = async (editable: boolean) => {
  const renderer = await ReactThreeTestRenderer.create(
    <FurnitureLayer items={[item]} handlers={handlers()} editable={editable} />,
  );
  const nodes: Node[] = [];
  const walk = (node: Node): void => {
    nodes.push(node);
    node.children.forEach(walk);
  };
  walk(renderer.scene);
  return nodes;
};

describe('a piece of furniture with a loose piece', () => {
  it('gives the loose piece its own drag and a ring of its own to turn it', async () => {
    const nodes = await render(true);
    const dragged = nodes.filter((n) => n.type === 'Group' && 'onPointerDown' in n.props);
    const rings = nodes.filter((n) => n.type === 'Mesh' && 'onPointerDown' in n.props);
    expect(dragged).toHaveLength(2);
    expect(rings).toHaveLength(2);
  });

  it('only selects on a click in view mode, either piece', async () => {
    const nodes = await render(false);
    const clicked = nodes.filter((n) => 'onClick' in n.props);
    expect(clicked).toHaveLength(2);
    expect(nodes.filter((n) => 'onPointerDown' in n.props)).toHaveLength(0);
  });

  it('finds the loose piece in the plan through the turn of the set', () => {
    const [x, z] = looseCenter(item);
    expect(x).toBeCloseTo(1);
    expect(z).toBeCloseTo(2.8);
  });
});
