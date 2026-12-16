import { useThree } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { act, useEffect } from 'react';
import {
  BoxGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  SphereGeometry,
  Vector3,
  type Camera,
  type Object3D,
} from 'three';
import { HomeModel, HomeSeed } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../../data/homes/home.json';
import realSeedJson from '../../../../../data/homes/home.seed.json';
import { replacedPieces } from '../../scene/replacedPieces';
import { BONES } from '../hands/mesh';
import { placed, xrToHome } from './ar-camera';
import { arHome } from './ar-home';
import { ArDoors, ArParts, blankFrame } from './ar-scene';
import { HAND_JOINTS } from './hand-joints';

const PROJECTION = [1.4, 0, 0, 0, 0, 2.8, 0, 0, 0.02, -0.01, -1.002, -1, 0, 0, -0.2002, 0];
const PLAN = { yaw: 0.7, tx: 3.2, tz: -1.4, ty: 0 };
const FLOOR_XR = 0.15;
const FLOOR_HOME = -2.6;

const pose = () =>
  new Matrix4()
    .makeRotationY(0.4)
    .multiply(new Matrix4().makeRotationX(-0.3))
    .setPosition(1.5, 1.4, -2);

function Probe({ onCamera }: { onCamera: (camera: Camera) => void }) {
  const camera = useThree((state) => state.camera);
  useEffect(() => onCamera(camera), [camera, onCamera]);
  return null;
}

async function mounted() {
  const frame = blankFrame();
  let camera: Camera | null = null;
  const onCamera = (seen: Camera) => {
    camera = seen;
  };
  const renderer = await ReactThreeTestRenderer.create(
    <>
      <ArParts frame={frame} />
      <Probe onCamera={onCamera} />
    </>,
  );
  const meshes: Object3D[] = [];
  renderer.scene.instance.traverse((object) => {
    if (object instanceof Mesh) meshes.push(object);
  });
  const joints = meshes.find(
    (mesh): mesh is InstancedMesh =>
      mesh instanceof InstancedMesh && mesh.geometry instanceof SphereGeometry,
  );
  const bones = meshes.find(
    (mesh): mesh is InstancedMesh =>
      mesh instanceof InstancedMesh && !(mesh.geometry instanceof SphereGeometry),
  );
  const cube = meshes.find(
    (mesh): mesh is Mesh => mesh instanceof Mesh && mesh.geometry instanceof BoxGeometry,
  );
  const eye = camera as Camera | null;
  if (!joints || !bones || !cube || !eye) throw new Error('the parts are mounted');
  return { frame, renderer, joints, bones, cube, camera: eye };
}

describe('the home around the phone', () => {
  it('shows a point of the phone’s frame where the phone sees it, through the alignment', async () => {
    const { frame, renderer, camera } = await mounted();
    const view = pose();
    const toHome = xrToHome(PLAN, FLOOR_XR, FLOOR_HOME);
    frame.view = { projection: PROJECTION, matrix: view.elements };
    frame.toHome = toHome;
    await renderer.advanceFrames(1, 0.016);
    camera.updateMatrixWorld();
    const eye = placed(toHome, 1.5, 1.4, -2);
    expect(camera.position.x).toBeCloseTo(eye.x, 6);
    expect(camera.position.y).toBeCloseTo(1.4 - FLOOR_XR + FLOOR_HOME, 6);
    expect(camera.position.z).toBeCloseTo(eye.z, 6);
    const projection = new Matrix4().fromArray(PROJECTION);
    const inverse = view.clone().invert();
    for (const [x, y, z] of [
      [0.4, 0.2, -1.5],
      [-0.3, -0.6, -3],
      [0, 0.1, -0.4],
    ] as const) {
      const inPhone = new Vector3(x, y, z).applyMatrix4(view);
      const expected = inPhone.clone().applyMatrix4(inverse).applyMatrix4(projection);
      const home = placed(toHome, inPhone.x, inPhone.y, inPhone.z);
      const drawn = new Vector3(home.x, home.y, home.z).project(camera);
      expect(drawn.x).toBeCloseTo(expected.x, 5);
      expect(drawn.y).toBeCloseTo(expected.y, 5);
      expect(drawn.z).toBeCloseTo(expected.z, 5);
    }
  });

  it('draws nothing of the hand and the cube before a position exists', async () => {
    const { frame, renderer, joints, bones, cube } = await mounted();
    frame.cube = { x: 1, y: FLOOR_HOME, z: 2, held: false };
    frame.hand = Array.from({ length: HAND_JOINTS }, () => ({ x: 0, y: 0, z: 0 }));
    await renderer.advanceFrames(1, 0.016);
    expect([joints.visible, bones.visible, cube.visible]).toEqual([false, false, false]);
  });

  it('puts the hand’s joints and bones and the cube where the frame says', async () => {
    const { frame, renderer, joints, bones, cube } = await mounted();
    frame.view = { projection: PROJECTION, matrix: pose().elements };
    frame.toHome = xrToHome(PLAN, FLOOR_XR, FLOOR_HOME);
    frame.cube = { x: 1, y: FLOOR_HOME, z: 2, held: true };
    frame.hand = Array.from({ length: HAND_JOINTS }, (_, i) => ({
      x: 4 + i * 0.01,
      y: -1.5 + (i % 4) * 0.02,
      z: 0.5,
    }));
    await renderer.advanceFrames(1, 0.016);
    expect([joints.visible, bones.visible, cube.visible]).toEqual([true, true, true]);
    expect(cube.position.toArray()).toEqual([1, FLOOR_HOME + 0.15, 2]);
    const at = new Matrix4();
    const where = new Vector3();
    joints.getMatrixAt(5, at);
    where.setFromMatrixPosition(at);
    expect(where.x).toBeCloseTo(4.05, 6);
    expect(where.y).toBeCloseTo(-1.48, 6);
    const [from, to] = BONES[0] ?? [0, 1];
    const a = frame.hand[from];
    const b = frame.hand[to];
    if (!a || !b) throw new Error('the first bone has two joints');
    bones.getMatrixAt(0, at);
    where.setFromMatrixPosition(at);
    expect(where.x).toBeCloseTo((a.x + b.x) / 2, 6);
    expect(where.y).toBeCloseTo((a.y + b.y) / 2, 6);
    const along = new Vector3(0, 1, 0).transformDirection(at);
    const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    expect(along.x).toBeCloseTo((b.x - a.x) / length, 5);
    expect(along.y).toBeCloseTo((b.y - a.y) / length, 5);
    frame.hand = null;
    await renderer.advanceFrames(1, 0.016);
    expect([joints.visible, bones.visible, cube.visible]).toEqual([false, false, true]);
  });
});

describe('the doors around the phone', () => {
  it('turns a door to the angle the phone sent, in place of the model’s door', async () => {
    const model = HomeModel.parse(realHomeJson);
    const seed = HomeSeed.parse(realSeedJson);
    const home = arHome(model, [], new Map(seed.openingOverrides.map((o) => [o.useId, o.params])));
    const opening = home.scene.openings.find((o) => o.swing);
    if (!opening) throw new Error('no hinged door');
    const frame = blankFrame();
    const drawn = await ReactThreeTestRenderer.create(<ArDoors home={home} frame={frame} />);
    const meshes = () => drawn.scene.findAll((node) => node.instance instanceof Mesh).length;
    expect(meshes()).toBe(0);
    frame.doors = new Map([
      [opening.id, 45],
      ['no-such-door', 30],
    ]);
    await act(async () => drawn.advanceFrames(1, 0.016));
    expect([...replacedPieces.of(home.scene)]).toEqual([opening.id]);
    expect(meshes()).toBeGreaterThan(0);
    frame.doors = new Map();
    await act(async () => drawn.advanceFrames(1, 0.016));
    expect(replacedPieces.of(home.scene).size).toBe(0);
    expect(meshes()).toBe(0);
    await drawn.unmount();
  });
});
