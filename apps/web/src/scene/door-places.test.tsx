import {
  add,
  DOOR_OPEN_DEGREES,
  HomeModel,
  HomeSeed,
  leafDirection,
  rotate,
  scale,
  type DoorSwing,
} from '@my-home/shared';
import type { LiveDoor } from '@my-home/shared/live';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { act } from 'react';
import { BufferGeometry, Euler, Group, Mesh, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { buildHome, type OpeningDescriptor } from '../builder/buildHome';
import { openingParts } from '../builder/pieces';
import { applyLiveMessage, liveFeed } from '../live-feed/feed';
import { LiveDoors } from '../live/live-doors';
import { angleAt, DOOR_EASE_MS, leafRig, modelAngle, useDoorLayer } from './door-places';
import { replacedPieces } from './replacedPieces';

const model = HomeModel.parse(realHomeJson);
const seed = HomeSeed.parse(realSeedJson);
const scene = buildHome(model, new Map(seed.openingOverrides.map((o) => [o.useId, o.params])));
const hinged = scene.openings.filter(
  (o): o is OpeningDescriptor & { swing: DoorSwing } => !!o.swing,
);

const door = (openingId: string, angle: number): LiveDoor => ({
  openingId,
  angle,
  confidence: 0.8,
  observedAt: '2026-12-16T10:00:00.000Z',
});

afterEach(() => {
  vi.restoreAllMocks();
  act(() => applyLiveMessage({ type: 'snapshot', entities: [] }));
});

const leafMiddle = (opening: OpeningDescriptor, angle: number) => {
  const parts = openingParts(opening, { ...opening.values, openAmount: angle / DOOR_OPEN_DEGREES });
  const leaf = parts.filter((part) => part.role === 'leaf' || part.role === 'sash');
  const middle = leaf
    .reduce((sum, part) => sum.add(new Vector3(...part.center)), new Vector3())
    .divideScalar(leaf.length)
    .applyEuler(new Euler(0, opening.rotationY, 0))
    .add(new Vector3(...opening.center));
  return [middle.x, middle.z] as const;
};

function Doors() {
  const doors = useDoorLayer(scene, undefined);
  return <LiveDoors homeId={model.id} {...doors} />;
}

describe('a live door in the 3D home', () => {
  it('has hinged doors with a leaf in the home, and each leaf turns where its swing says', () => {
    expect(hinged.length).toBeGreaterThanOrEqual(6);
    for (const opening of hinged) {
      const { swing } = opening;
      for (const angle of [0, 30, 60, 90]) {
        const [x, z] = leafMiddle(opening, angle);
        const [ex, ez] = add(swing.pivot, scale(leafDirection(swing, angle), swing.width / 2));
        expect(Math.hypot(x - ex, z - ez), `${opening.id} at ${angle}°`).toBeLessThan(0.12);
      }
    }
  });

  it('turns each leaf as one piece about its hinge, the same as the model at any angle', () => {
    for (const opening of hinged) {
      const rig = leafRig(opening);
      expect(rig.moving.length, opening.id).toBeGreaterThan(0);
      for (const angle of [0, 37, 90]) {
        const turn = (rig.quarter * angle) / DOOR_OPEN_DEGREES;
        const turned = rig.moving.map((part) => {
          const [x, z] = rotate([part.center[0], part.center[2]], turn);
          return {
            ...part,
            center: [rig.hinge[0] + x, part.center[1], rig.hinge[1] + z],
            rotationY: part.rotationY + turn,
          };
        });
        const model = openingParts(opening, {
          ...opening.values,
          openAmount: angle / DOOR_OPEN_DEGREES,
        });
        const rigged = [...rig.still, ...turned];
        expect(rigged).toHaveLength(model.length);
        for (const part of model)
          expect(
            rigged.some(
              (other) =>
                other.role === part.role &&
                Math.abs(other.rotationY - part.rotationY) < 1e-6 &&
                other.center.every((v, k) => Math.abs(v - (part.center[k] ?? NaN)) < 1e-6),
            ),
            `${opening.id} ${part.role} at ${angle}°`,
          ).toBe(true);
      }
    }
  });

  it('eases from where it was to the new angle, quickly', () => {
    const turn = { from: 0, to: 90, start: 1000 };
    expect(angleAt(turn, 1000)).toBe(0);
    expect(angleAt(turn, 1000 + DOOR_EASE_MS / 2)).toBeGreaterThan(45);
    expect(angleAt(turn, 1000 + DOOR_EASE_MS)).toBe(90);
    expect(angleAt(turn, 1000 + 10 * DOOR_EASE_MS)).toBe(90);
    expect(modelAngle({ values: { openAmount: 0.5 } })).toBe(45);
  });

  it('replaces the model’s door while it has a live angle, and gives it back when forgotten', async () => {
    const [opening] = hinged;
    if (!opening) throw new Error('no hinged door');
    const drawn = await ReactThreeTestRenderer.create(<Doors />);
    const meshes = () => drawn.scene.findAll((node) => node.instance instanceof Mesh).length;
    expect(meshes()).toBe(0);
    await act(async () => applyLiveMessage({ type: 'door', door: door(opening.id, 45) }));
    await drawn.advanceFrames(1, DOOR_EASE_MS);
    expect([...replacedPieces.of(scene)]).toEqual([opening.id]);
    expect(meshes()).toBeGreaterThan(0);
    await act(async () => applyLiveMessage({ type: 'door', door: door('no-such-door', 45) }));
    expect([...replacedPieces.of(scene)]).toEqual([opening.id]);
    await act(async () => applyLiveMessage({ type: 'door-gone', openingId: opening.id }));
    expect(replacedPieces.of(scene).size).toBe(0);
    expect(meshes()).toBe(0);
    expect(liveFeed.doors().map(({ openingId }) => openingId)).toEqual(['no-such-door']);
    await drawn.unmount();
  });

  it('turns a live leaf smoothly to a new angle without building it again', async () => {
    const [opening] = hinged;
    if (!opening) throw new Error('no hinged door');
    const rig = leafRig(opening);
    const drawn = await ReactThreeTestRenderer.create(<Doors />);
    const geometries = () =>
      new Set(
        drawn.scene
          .findAll((node) => node.instance instanceof Mesh)
          .map((node) => (node.instance as Mesh).geometry as BufferGeometry),
      );
    const turned = () => {
      const leaf = drawn.scene.findAll(
        (node) =>
          node.instance instanceof Group &&
          node.children.some((child) => child.instance instanceof Mesh) &&
          node.instance.position.x === rig.hinge[0],
      )[0];
      return ((leaf?.instance as Group).rotation.y * DOOR_OPEN_DEGREES) / rig.quarter;
    };
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const at = async (ms: number) => {
      clock += ms;
      await drawn.advanceFrames(1, ms);
    };
    await act(async () => applyLiveMessage({ type: 'door', door: door(opening.id, 0) }));
    await at(DOOR_EASE_MS);
    const before = geometries();
    expect(turned()).toBeCloseTo(0);
    await act(async () => applyLiveMessage({ type: 'door', door: door(opening.id, 80) }));
    const halfway: number[] = [];
    for (let k = 0; k < 3; k++) {
      await at(DOOR_EASE_MS / 5);
      halfway.push(turned());
    }
    await at(DOOR_EASE_MS);
    expect(turned()).toBeCloseTo(80);
    expect(halfway.every((angle) => angle > 1 && angle < 79)).toBe(true);
    expect(halfway).toEqual([...halfway].sort((a, b) => a - b));
    expect(geometries()).toEqual(before);
    await drawn.unmount();
  });
});
