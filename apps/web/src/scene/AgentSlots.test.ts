import { HomeModel, HomeSeed } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import type { EditorItem } from '../editor/item';
import { AgentsInScene, movingOf } from './AgentSlots';

const placements = HomeSeed.parse(realSeedJson).placements.map(
  ({ mounting, elevation, ...placement }): EditorItem => ({
    ...placement,
    ...(mounting && { mounting }),
    ...(elevation !== undefined && { elevation }),
  }),
);
const home = HomeModel.parse(structuredClone(realHomeJson));
const staffed = HomeModel.parse({
  ...structuredClone(realHomeJson),
  agents: [{ id: 'ada', name: 'Ada', spot: 'first-floor-hallway-wait' }],
});

describe('the agents of the scene', () => {
  it('hands no agents to the scene of a home without them, so their layer never loads', () => {
    expect(movingOf(home, placements, undefined)).toEqual({
      id: 'home',
      actors: home.actors,
      placements,
    });
    expect(AgentsInScene({ levels: [] })).toBeNull();
  });

  it('hands the home and its placements to the agent layer when it has agents', () => {
    expect(movingOf(staffed, placements, undefined)).toEqual({
      id: 'home',
      actors: staffed.actors,
      placements,
      agents: { model: staffed, placements },
    });
  });
});
