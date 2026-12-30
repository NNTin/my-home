import { Group, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { MARKER, seenWhile, UNSEEN } from './unseen';

function sceneOf() {
  const scene = new Group();
  const wall = new Mesh();
  const unseen = new Group();
  unseen.userData[UNSEEN] = true;
  unseen.visible = false;
  const marker = new Group();
  marker.userData[MARKER] = true;
  const ghost = new Mesh();
  marker.add(ghost);
  const hiddenMarker = new Group();
  hiddenMarker.userData[MARKER] = true;
  hiddenMarker.visible = false;
  scene.add(wall, unseen, marker, hiddenMarker);
  return { scene, wall, unseen, marker, hiddenMarker };
}

describe('seenWhile', () => {
  it('draws the unseen pieces and none of the markers, and puts both back afterwards', () => {
    const { scene, wall, unseen, marker, hiddenMarker } = sceneOf();
    const during = seenWhile(scene, () => ({
      wall: wall.visible,
      unseen: unseen.visible,
      marker: marker.visible,
      hiddenMarker: hiddenMarker.visible,
    }));
    expect(during).toEqual({ wall: true, unseen: true, marker: false, hiddenMarker: false });
    expect([wall.visible, unseen.visible, marker.visible, hiddenMarker.visible]).toEqual([
      true,
      false,
      true,
      false,
    ]);
  });

  it('puts the markers back when the capture throws', () => {
    const { scene, marker } = sceneOf();
    expect(() =>
      seenWhile(scene, () => {
        throw new Error('lost context');
      }),
    ).toThrow('lost context');
    expect(marker.visible).toBe(true);
  });
});
