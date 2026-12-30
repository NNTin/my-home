import { EMEET_PIXY_CAMERA, lensPose, type PtzState } from '@my-home/shared';
import { useFrame, useStore } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  Vector3,
} from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { idleAtOnce } from '../test/models';
import { modelRow } from './assets';
import { flatMaterials, loadPieceModel, type LoadedPiece } from './piece-load';
import { useState } from 'react';
import { ASSET_TURN, PieceModels, placedRoots, turnHead, type PlacedModel } from './piece-models';
import { ptzStore, type PlacedCamera } from '../cameras/ptz-store';

vi.mock('./piece-load', async (original) => ({
  ...(await original<typeof import('./piece-load')>()),
  loadPieceModel: vi.fn(),
}));

function present<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('missing in the test');
  return value;
}

function asset(): LoadedPiece {
  const scene = new Group();
  const body = new Mesh(new BoxGeometry(0.05, 0.09, 0.05), new MeshLambertMaterial());
  body.position.y = 0.045;
  const lens = new Mesh(new BoxGeometry(0.01, 0.01, 0.002), new MeshLambertMaterial());
  lens.name = 'lens';
  lens.position.set(0, 0.077, -0.027);
  scene.add(body, lens);
  return {
    row: present(modelRow('electric.emeet-pixy')),
    scene,
    materials: [body.material, lens.material],
  };
}

function cameraAsset(): LoadedPiece {
  const [pan, tilt, lens] = [
    EMEET_PIXY_CAMERA.pivots.pan,
    EMEET_PIXY_CAMERA.pivots.tilt,
    EMEET_PIXY_CAMERA.pivots.lens,
  ];
  const scene = new Group();
  const base = new Group();
  base.name = 'base';
  const panNode = new Group();
  panNode.name = 'pan';
  panNode.position.set(...pan);
  const tiltNode = new Group();
  tiltNode.name = 'tilt';
  tiltNode.position.set(tilt[0] - pan[0], tilt[1] - pan[1], tilt[2] - pan[2]);
  const lensNode = new Object3D();
  lensNode.name = 'lens';
  lensNode.position.set(lens[0] - tilt[0], lens[1] - tilt[1], lens[2] - tilt[2]);
  const head = new Mesh(new BoxGeometry(0.05, 0.03, 0.03), new MeshLambertMaterial());
  scene.add(base.add(panNode.add(tiltNode.add(lensNode, head))));
  return { row: present(modelRow('electric.emeet-pixy')), scene, materials: [head.material] };
}

const CAMERA: PlacedCamera = {
  capability: EMEET_PIXY_CAMERA,
  home: { pan: 20, tilt: -10, zoom: 1 },
};

const pixy = (id: string, position: PlacedModel['position'], rotationY = 0): PlacedModel => ({
  id,
  model: 'electric.emeet-pixy',
  position,
  rotationY,
});

function lensAt(root: Object3D) {
  root.updateMatrixWorld(true);
  return present(root.getObjectByName('lens')).getWorldPosition(new Vector3());
}

function Drawing() {
  useFrame(({ gl }) => void (gl.info.render.frame += 1));
  return null;
}

const onSettled = vi.fn();
const onDrawn = vi.fn();

const mount = (items: readonly PlacedModel[], frame = { materialsChanged: vi.fn() }) =>
  ReactThreeTestRenderer.create(
    <>
      <Drawing />
      <PieceModels items={items} frame={frame} onSettled={onSettled} onDrawn={onDrawn} />
    </>,
  );
type Mounted = Awaited<ReturnType<typeof mount>>;

const settle = () => ReactThreeTestRenderer.act(async () => void (await Promise.resolve()));

async function frames(renderer: Mounted, count: number) {
  for (let i = 0; i < count; i++) await renderer.advanceFrames(1, 16);
}

const placements = (renderer: Mounted) =>
  present(renderer.scene.children.at(-1)).children.map((node) => node.instance);

beforeEach(() => {
  idleAtOnce(vi.stubGlobal);
  onSettled.mockReset();
  onDrawn.mockReset();
  vi.mocked(loadPieceModel).mockReset();
  vi.mocked(loadPieceModel).mockResolvedValue(asset());
});

afterEach(() => {
  vi.unstubAllGlobals();
  ptzStore.clear();
});

function SpyOnInvalidate({ spy }: { spy: () => void }) {
  const store = useStore();
  useState(() => store.setState({ invalidate: spy }));
  return null;
}

const near = (a: readonly number[], b: readonly number[]) =>
  a.forEach((value, i) => expect(value).toBeCloseTo(present(b[i]), 6));

describe("a camera's head", () => {
  it('turns its pan and tilt nodes so that the lens is where the shared lens pose says', () => {
    const root = cameraAsset().scene;
    root.rotation.y = ASSET_TURN;
    const placement = new Group().add(root);
    placement.position.set(1, 0.75, -2);
    placement.rotation.y = 0.4;
    const state: PtzState = { pan: 70, tilt: 35, zoom: 1 };
    turnHead(root, state);
    expect(present(root.getObjectByName('pan')).rotation.y).toBeCloseTo((-70 * Math.PI) / 180);
    expect(present(root.getObjectByName('tilt')).rotation.x).toBeCloseTo((35 * Math.PI) / 180);
    placement.updateMatrixWorld(true);
    const lens = present(root.getObjectByName('lens'));
    const pose = lensPose({ position: [1, 0.75, -2], rotationY: 0.4 }, state, EMEET_PIXY_CAMERA);
    near(lens.getWorldPosition(new Vector3()).toArray(), pose.position);
    near(new Vector3(0, 0, -1).transformDirection(lens.matrixWorld).toArray(), pose.forward);
  });

  it('shows the home position, follows the runtime state, and draws one frame for each change', async () => {
    vi.mocked(loadPieceModel).mockResolvedValue(cameraAsset());
    const invalidate = vi.fn();
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <SpyOnInvalidate spy={invalidate} />
        <Drawing />
        <PieceModels
          items={[{ ...pixy('souterrain-emeet-pixy-1', [0, 0, 0]), camera: CAMERA }]}
          onSettled={onSettled}
          onDrawn={onDrawn}
        />
      </>,
    );
    await settle();
    await frames(renderer, 2);
    const root = present(placements(renderer)[0]);
    const pan = present(root.getObjectByName('pan'));
    const tilt = present(root.getObjectByName('tilt'));
    expect(pan.rotation.y).toBeCloseTo((-20 * Math.PI) / 180);
    expect(tilt.rotation.x).toBeCloseTo((-10 * Math.PI) / 180);
    invalidate.mockClear();
    await ReactThreeTestRenderer.act(
      async () =>
        void ptzStore.set('souterrain-emeet-pixy-1', { pan: -90, tilt: 45, zoom: 1.5 }, CAMERA),
    );
    expect(pan.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(tilt.rotation.x).toBeCloseTo(Math.PI / 4);
    expect(invalidate).toHaveBeenCalledTimes(1);
    await ReactThreeTestRenderer.act(
      async () =>
        void ptzStore.set('souterrain-emeet-pixy-1', { pan: -90, tilt: 45, zoom: 1.5 }, CAMERA),
    );
    expect(invalidate).toHaveBeenCalledTimes(1);
    await renderer.unmount();
  });
});

describe('a placed model', () => {
  it('turns the asset so that its face, towards -z, is the front of the placement, +z', () => {
    const loaded = asset();
    const root = present(
      placedRoots('electric.emeet-pixy a', new Map([['electric.emeet-pixy', loaded]]))
        .values()
        .next().value,
    );
    expect(root.rotation.y).toBe(ASSET_TURN);
    const placement = new Group().add(root);
    expect(lensAt(placement).z).toBeCloseTo(0.027);
    placement.rotation.y = Math.PI / 2;
    expect(lensAt(placement).x).toBeCloseTo(0.027);
  });

  it('clones one parse per placement, sharing its geometry and materials', () => {
    const loaded = asset();
    const roots = [
      ...placedRoots(
        'electric.emeet-pixy a|electric.emeet-pixy b',
        new Map([['electric.emeet-pixy', loaded]]),
      ).values(),
    ];
    expect(roots).toHaveLength(2);
    const meshes = roots.map((root) => root.children[0] as Mesh);
    expect(meshes[0]).not.toBe(meshes[1]);
    const [first, second] = [present(meshes[0]), present(meshes[1])];
    expect(first.geometry).toBe(second.geometry);
    expect(first.material).toBe(second.material);
  });

  it('keeps the flat colours of the file, one Lambert material for each of its materials', () => {
    const scene = new Group();
    const red = new MeshStandardMaterial({ name: 'body', color: '#ff0000' });
    const led = new MeshStandardMaterial({ name: 'led', color: '#00ff00', emissive: '#00ff00' });
    scene.add(new Mesh(new BoxGeometry(), red), new Mesh(new BoxGeometry(), red));
    scene.add(new Mesh(new BoxGeometry(), led));
    const materials = flatMaterials(scene);
    expect(materials).toHaveLength(2);
    const [body, glow] = materials as MeshLambertMaterial[];
    expect(present(body).color.getHexString()).toBe('ff0000');
    expect(present(glow).emissive.getHexString()).toBe('00ff00');
    expect((scene.children[0] as Mesh).material).toBe((scene.children[1] as Mesh).material);
  });

  it('stands at each placement, links its materials, and hands the boxes over once drawn', async () => {
    const frame = { materialsChanged: vi.fn() };
    const renderer = await mount(
      [pixy('a', [1, 0.75, 2], Math.PI / 2), pixy('b', [3, 0, 4])],
      frame,
    );
    await settle();
    expect(loadPieceModel).toHaveBeenCalledTimes(1);
    const [a, b] = placements(renderer).map(present);
    expect(a?.position.toArray()).toEqual([1, 0.75, 2]);
    expect(a?.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(b?.position.toArray()).toEqual([3, 0, 4]);
    expect(frame.materialsChanged).toHaveBeenCalled();
    expect(onDrawn).not.toHaveBeenCalled();
    await frames(renderer, 2);
    expect(onDrawn).toHaveBeenLastCalledWith(new Set(['a', 'b']));
    expect(onSettled).toHaveBeenLastCalledWith('ready');
    await renderer.unmount();
  });

  it('draws nothing and fails when the model does not arrive, so the boxes stay', async () => {
    vi.mocked(loadPieceModel).mockRejectedValue(new Error('gone'));
    const renderer = await mount([pixy('a', [0, 0, 0])]);
    await settle();
    await frames(renderer, 2);
    expect(placements(renderer)).toHaveLength(0);
    expect(onSettled).toHaveBeenCalledWith('failed');
    expect(onDrawn).not.toHaveBeenCalled();
    await renderer.unmount();
  });
});
