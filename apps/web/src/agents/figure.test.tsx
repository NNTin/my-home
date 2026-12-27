import { HomeModel, HomeSeed } from '@my-home/shared';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { CapsuleGeometry, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { AgentFigures } from './AgentFigures';
import { agentPose, movingOf, placedAgents, type PlacedAgent } from './figure';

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
    expect(movingOf(home, placements, undefined)).toEqual({
      id: 'home',
      actors: home.actors,
      agents: [],
    });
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
    const bodies = (lin ? all(lin) : []).filter(
      ({ instance }) => instance instanceof Mesh && instance.geometry instanceof CapsuleGeometry,
    );
    expect(bodies).toHaveLength(1);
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
