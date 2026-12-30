import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { Mesh, Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { seenWhile } from '../lighting/unseen';
import { PhotoMarkers, RequestGhosts, type RequestGhostView } from './PhotoMarkers';

const ghosts: RequestGhostView[] = [
  { id: 'bath', position: [8, 0, -8.5], yaw: -Math.PI / 2, pitch: 0, active: false },
  { id: 'work', position: [4.6, 0, -9.3], yaw: null, pitch: null, active: true },
];

function drawn(object: Object3D) {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

const drawnMeshes = (root: Object3D) => {
  const found: Mesh[] = [];
  root.traverse((o) => {
    if ((o as Partial<Mesh>).isMesh === true && drawn(o)) found.push(o as Mesh);
  });
  return found;
};

describe('markers in a room capture', () => {
  it('a photo request ghost is drawn in the view, never in the capture that lights a room', async () => {
    const renderer = await ReactThreeTestRenderer.create(<RequestGhosts ghosts={ghosts} />);
    const root = renderer.scene.instance;
    expect(drawnMeshes(root).length).toBeGreaterThan(0);
    expect(seenWhile(root, () => drawnMeshes(root))).toEqual([]);
    expect(drawnMeshes(root).length).toBeGreaterThan(0);
  });

  it('a photo marker is drawn in the view, never in the capture that lights a room', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <PhotoMarkers
        markers={[
          {
            id: 'photo',
            position: [3, 1.5, -3],
            corners: [
              [2.5, 1.2, -4],
              [3.5, 1.2, -4],
              [3.5, 1.8, -4],
              [2.5, 1.8, -4],
            ],
            selected: false,
          },
        ]}
        onSelect={() => {}}
      />,
    );
    const root = renderer.scene.instance;
    const shown = root.children.length;
    expect(shown).toBeGreaterThan(0);
    const during = seenWhile(root, () => {
      let any = false;
      root.traverse((o) => {
        if (o !== root && drawn(o)) any = true;
      });
      return any;
    });
    expect(during).toBe(false);
  });
});
