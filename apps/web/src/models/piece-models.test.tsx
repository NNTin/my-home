import { useFrame } from '@react-three/fiber';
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
import { ASSET_TURN, PieceModels, placedRoots, type PlacedModel } from './piece-models';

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

afterEach(() => vi.unstubAllGlobals());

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
