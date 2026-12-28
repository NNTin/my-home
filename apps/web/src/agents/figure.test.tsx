import { HomeModel, HomeSeed } from '@my-home/shared';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { CapsuleGeometry, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { AgentFigures } from './AgentFigures';
import {
  agentPose,
  BOB,
  FIGURE,
  figureParts,
  figureState,
  handOf,
  idleLoop,
  placedAgents,
  STRIDE,
  type PlacedAgent,
} from './figure';

const placements = HomeSeed.parse(realSeedJson).placements;
const home = HomeModel.parse(structuredClone(realHomeJson));
const desk = placements.find((p) => p.typeId === 'furniture.desk' && p.levelId === 'ground-floor');
if (!desk) throw new Error('no desk');
const staffed = HomeModel.parse({
  ...structuredClone(realHomeJson),
  agents: [
    { id: 'ada', name: 'Ada', spot: 'first-floor-hallway-wait' },
    { id: 'lin', name: 'Lin', spot: `${desk.id}:1` },
    { id: 'gone', name: 'Gone', spot: 'no-such-piece:1' },
  ],
});
type Node = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>['scene']['children'][number];
const all = (node: Node): Node[] => [node, ...node.children.flatMap(all)];
const view = {
  levels: [
    { id: 'souterrain', index: 0, elevation: -2.6 },
    { id: 'ground-floor', index: 1, elevation: 0 },
    { id: 'first-floor', index: 2, elevation: 2.75 },
  ],
  maxLevelIndex: 2,
  hiddenLevels: [],
};

describe('agents at their spots', () => {
  it('places none in a home without agents, at no cost', () => {
    expect(placedAgents(home, placements)).toEqual([]);
  });

  it('places each agent at its spot, derived or explicit, and leaves out one at no spot', () => {
    const [ada, lin, ...rest] = placedAgents(staffed, placements);
    expect(rest).toEqual([]);
    expect(ada).toMatchObject({
      id: 'ada',
      levelId: 'first-floor',
      x: 6,
      z: -4.6,
      posture: 'stand',
    });
    expect(ada?.yaw).toBeCloseTo(-Math.PI / 2);
    expect(lin).toMatchObject({ id: 'lin', spotId: `${desk.id}:1`, levelId: 'ground-floor' });
    const moved = { ...desk, position: { x: desk.position.x + 0.5, z: desk.position.z } };
    const [, after] = placedAgents(
      staffed,
      placements.map((p) => (p.id === desk.id ? moved : p)),
    );
    expect(after?.x).toBeCloseTo((lin?.x ?? 0) + 0.5);
  });

  it('stands an agent on the floor of its level and hides it with its level', () => {
    const agent: PlacedAgent = {
      id: 'ada',
      name: 'Ada',
      spotId: 's',
      levelId: 'first-floor',
      x: 1,
      z: 2,
      yaw: 0.5,
      posture: 'sit',
    };
    expect(agentPose(agent, view)).toMatchObject({ shown: true, position: [1, 2.75, 2], yaw: 0.5 });
    expect(agentPose(agent, { ...view, maxLevelIndex: 1 }).shown).toBe(false);
    expect(agentPose(agent, { ...view, hiddenLevels: ['first-floor'] }).shown).toBe(false);
  });

  it('draws a placeholder figure per shown agent, turned to its yaw', async () => {
    const agents = placedAgents(staffed, placements);
    const renderer = await ReactThreeTestRenderer.create(
      <AgentFigures
        agents={agents}
        levels={view.levels}
        visibility={{ ...view, maxLevelIndex: 1 }}
      />,
    );
    const [layer] = renderer.scene.children;
    expect(layer?.children.map((c) => c.instance.name)).toEqual(['Lin']);
    const [lin] = layer?.children ?? [];
    expect(lin?.instance.rotation.y).toBeCloseTo(agents[1]?.yaw ?? NaN);
    const meshes = (lin ? all(lin) : []).filter(({ instance }) => instance instanceof Mesh);
    expect(meshes.map(({ instance }) => instance.name)).toEqual([
      'body',
      'head',
      'visor',
      'left-arm',
      'right-arm',
    ]);
    const capsules = meshes.filter(
      ({ instance }) => (instance as Mesh).geometry instanceof CapsuleGeometry,
    );
    expect(capsules).toHaveLength(3);
    const body = meshes[0]?.instance as Mesh;
    expect(new Vector3().setFromMatrixPosition(body.matrix).y).toBeLessThan(0.5);
    await renderer.unmount();
  });

  it('draws nothing when no agent is shown', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AgentFigures agents={[]} levels={view.levels} />,
    );
    expect(renderer.scene.children).toHaveLength(0);
    await renderer.unmount();
  });
});

const y = (m: { elements: number[] }) => m.elements[13] ?? NaN;

describe('the state of a figure', () => {
  it('comes from its spot and its walk', () => {
    const base = { walking: false, leaving: false };
    expect(figureState({ ...base, posture: 'stand' })).toBe('stand');
    expect(figureState({ ...base, posture: 'sit', activity: 'meet' })).toBe('sit');
    expect(figureState({ ...base, posture: 'sit', activity: 'code' })).toBe('type');
    expect(figureState({ ...base, posture: 'stand', activity: 'code' })).toBe('stand');
    expect(figureState({ ...base, posture: 'lie', activity: 'idle' })).toBe('lie');
    expect(figureState({ ...base, walking: true, posture: 'sit', activity: 'code' })).toBe('walk');
    expect(figureState({ walking: true, leaving: true, posture: 'sit' })).toBe('leave');
  });

  it('loops only while typing, reading or in a meeting, and never on the way', () => {
    expect(idleLoop('type', 'code')).toBe('type');
    expect(idleLoop('sit', 'read')).toBe('read');
    expect(idleLoop('sit', 'meet')).toBe('nod');
    expect(idleLoop('sit', 'idle')).toBeUndefined();
    expect(idleLoop('lie', 'idle')).toBeUndefined();
    expect(idleLoop('walk', 'meet')).toBeUndefined();
    expect(idleLoop('leave', 'read')).toBeUndefined();
  });

  it('stands with its arms down and sits lower', () => {
    const stand = figureParts('stand');
    const sit = figureParts('sit');
    expect(y(sit.body)).toBeCloseTo(y(stand.body) + FIGURE.sit.lift);
    const hand = handOf(stand['right-arm']);
    expect(hand[0]).toBeCloseTo(FIGURE.arm.shoulderX);
    expect(hand[2]).toBeCloseTo(0);
    expect(hand[1]).toBeCloseTo(FIGURE.arm.shoulderY - FIGURE.arm.length - 2 * FIGURE.arm.radius);
  });

  it('types with both hands forward at the desk, tapping in turn', () => {
    const [left, right] = (['left-arm', 'right-arm'] as const).map((arm) =>
      handOf(figureParts('type', { loop: 'type', now: 1000 / 12 })[arm]),
    );
    for (const hand of [left, right]) {
      expect(hand?.[2]).toBeLessThan(-0.4);
      expect(hand?.[1]).toBeGreaterThan(0.65);
      expect(hand?.[1]).toBeLessThan(0.85);
    }
    expect(left?.[1]).not.toBeCloseTo(right?.[1] ?? NaN, 3);
  });

  it('bobs and swings its arms in a step cycle while walking', () => {
    const still = figureParts('walk', { walked: 0 });
    const mid = figureParts('walk', { walked: STRIDE / 2 });
    expect(y(mid.body) - y(still.body)).toBeCloseTo(BOB);
    const [left, right] = [handOf(mid['left-arm']), handOf(mid['right-arm'])];
    expect(Math.sign(left[2])).toBe(-Math.sign(right[2]));
    expect(Math.abs(left[2])).toBeGreaterThan(0.2);
    expect(y(figureParts('walk', { walked: STRIDE }).body)).toBeCloseTo(y(still.body));
  });

  it('lies flat, and leaves walking then standing', () => {
    const lie = figureParts('lie');
    expect(y(lie.head)).toBeCloseTo(y(lie.body), 1);
    expect(figureParts('leave', { walked: STRIDE / 2 })).toEqual(
      figureParts('walk', { walked: STRIDE / 2 }),
    );
    expect(figureParts('leave')).toEqual(figureParts('stand'));
  });
});
