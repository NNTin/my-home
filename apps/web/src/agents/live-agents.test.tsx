import { HomeModel, HomeSeed } from '@my-home/shared';
import type { LiveEntity } from '@my-home/shared/live';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import { furniture } from '../catalog/furniture';
import { createContext } from '../editor/operations';
import { seedItem } from '../test/fixtures';
import { FIGURE } from './figure';
import { LiveAgents } from './live-agents';

const home = HomeModel.parse(structuredClone(realHomeJson));
const items = HomeSeed.parse(realSeedJson).placements.map(seedItem);
const scene = buildHome(home);
const inputs = { model: home, ctx: createContext(home, furniture), items };

const agent = (spotId: string, x: number, z: number): LiveEntity => ({
  entityId: 'agent-00001',
  category: 'agent',
  source: 'synthetic',
  pose: { position: { x, y: 0, z }, yaw: 0, levelId: 'ground-floor' },
  agent: { slot: 1, role: 'worker', activity: 'code', spotId },
  updatedAt: '2026-12-28T10:00:00.000Z',
});

describe('the live agents', () => {
  it('draws Ada seated at her desk, and puts her at the next spot while the nav is not built', async () => {
    const props = { snapshot: 1, inputs, scene };
    const renderer = await ReactThreeTestRenderer.create(
      <LiveAgents entities={[agent('ground-floor-desk-1:1', 3.6, -9.53)]} {...props} />,
    );
    await renderer.advanceFrames(1, 16);
    const [layer] = renderer.scene.children;
    const [ada] = layer?.children ?? [];
    expect(ada?.instance.name).toBe('Ada');
    expect(ada?.instance.position.toArray()).toEqual([3.6, 0, -9.53]);
    expect(ada?.children[0]?.instance.position.y).toBeCloseTo(FIGURE.sit.lift);
    await renderer.update(
      <LiveAgents entities={[agent('ground-floor-sofa-1:1', 4.74, -3.83)]} {...props} />,
    );
    await renderer.advanceFrames(1, 16);
    expect(renderer.scene.children[0]?.children[0]?.instance.position.toArray()).toEqual([
      4.74, 0, -3.83,
    ]);
    await renderer.unmount();
  });
});
