import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { SpotActivity } from '../catalog/spot-kinds';
import {
  activitySpots,
  allocateSpots,
  placeOrder,
  spotOrder,
  spotPlace,
  type AllocatedAgent,
} from './activity-spots';
import type { AgentSlot } from './agent-roster';
import { HomeModel } from './home-model';
import { HomeSeed } from './home-seed';

const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../data/homes/${name}`, import.meta.url), 'utf8'));
const home = HomeModel.parse(read('home.json'));
const placements = HomeSeed.parse(read('home.seed.json')).placements;
const spots = activitySpots(home, placements);
const roomOf = new Map(spots.map((spot) => [spot.id, spot.roomId]));

const all = (activity: SpotActivity, count: number, from = 1): AllocatedAgent[] =>
  Array.from({ length: count }, (_, i) => ({ slot: from + i, activity }));
const roomsOf = (taken: Map<AgentSlot, string>) =>
  [...taken.entries()].sort(([a], [b]) => a - b).map(([, id]) => roomOf.get(id));

describe('allocating spots to the live agents', () => {
  it('has the Reception wait for four beside the counter, on the ground floor', () => {
    const wait = spots.find((spot) => spot.id === 'ground-floor-reception-wait');
    expect(wait).toMatchObject({
      levelId: 'ground-floor',
      roomId: 'ground-floor-reception',
      elevation: 0,
      activity: 'wait',
      posture: 'stand',
      capacity: 4,
    });
  });

  it('seats the first waiting agent at the Reception and the fifth in the attic hallway', () => {
    const taken = allocateSpots(spots, all('wait', 7));
    expect(taken.get(1)).toBe('ground-floor-reception-wait');
    expect(taken.get(4)).toBe('ground-floor-reception-wait');
    expect(taken.get(5)).toBe('first-floor-hallway-wait');
    expect(taken.get(7)).toBe('first-floor-hallway-wait');
  });

  it('gives the fifth reader a Lounge armchair, after the Library is full', () => {
    const rooms = roomsOf(allocateSpots(spots, all('read', 7)));
    expect(rooms.slice(0, 4)).toEqual(Array(4).fill('ground-floor-library'));
    expect(rooms[4]).toBe('ground-floor-lounge');
    expect(rooms[5]).toBe('ground-floor-lounge');
    expect(rooms[6]).toBe('first-floor-control-room');
    const fifth = allocateSpots(spots, all('read', 5)).get(5);
    expect(fifth).toMatch(/^ground-floor-armchair-[34]:1$/);
  });

  it("puts the third monitoring agent at the automation room's desk", () => {
    const taken = allocateSpots(spots, all('monitor', 4));
    expect(roomsOf(taken)).toEqual([
      'first-floor-operations-room',
      'first-floor-operations-room',
      'first-floor-automation-room',
      'first-floor-control-room',
    ]);
    expect(taken.get(3)).toBe('first-floor-desk-4:1');
  });

  it('takes the first free spot by room and spot id, so a new desk never depends on timing', () => {
    expect(spotOrder(spots, 'code').map(({ id }) => id)).toEqual([
      'ground-floor-desk-1:1',
      'ground-floor-desk-2:1',
      'ground-floor-desk-3:1',
      'ground-floor-desk-4:1',
      'ground-floor-desk-5:1',
      'ground-floor-desk-6:1',
    ]);
    const taken = allocateSpots(spots, [
      { slot: 3, activity: 'code' },
      { slot: 1, activity: 'code' },
    ]);
    expect(taken).toEqual(
      new Map([
        [1, 'ground-floor-desk-1:1'],
        [3, 'ground-floor-desk-2:1'],
      ]),
    );
  });

  it('keeps a spot while the activity stays, and moves the agent when it changes', () => {
    const previous = new Map<AgentSlot, string>([
      [1, 'ground-floor-desk-4:1'],
      [2, 'ground-floor-desk-1:1'],
    ]);
    const taken = allocateSpots(
      spots,
      [
        { slot: 1, activity: 'code' },
        { slot: 2, activity: 'meet' },
        { slot: 3, activity: 'code' },
      ],
      previous,
    );
    expect(taken.get(1)).toBe('ground-floor-desk-4:1');
    expect(taken.get(2)).toBe('ground-floor-conference-table-1:1');
    expect(taken.get(3)).toBe('ground-floor-desk-1:1');
  });

  it('overflows into wait and then idle, and keeps an overflowing agent where it waits', () => {
    const taken = allocateSpots(spots, all('build', 8));
    expect(roomsOf(taken)).toEqual([
      'ground-floor-workshop',
      'ground-floor-workshop',
      'ground-floor-workshop',
      'ground-floor-reception',
      'ground-floor-reception',
      'ground-floor-reception',
      'ground-floor-reception',
      'first-floor-landing',
    ]);
    const waiting = all('wait', 4);
    const again = allocateSpots(spots, [...waiting, ...all('build', 4, 5)], taken);
    expect(again.get(5)).toBe('ground-floor-tool-cabinet-1:1');
    expect(again.get(8)).toBe('first-floor-hallway-wait');
    const crowded = [...allocateSpots(spots, all('type', 12)).values()];
    const at = (id: string) => crowded.filter((spot) => spot === id).length;
    expect(at('ground-floor-reception-wait')).toBe(4 + 2);
    expect(at('first-floor-hallway-wait')).toBe(3);
    expect(crowded.filter((spot) => roomOf.get(spot) === 'ground-floor-lounge')).toHaveLength(3);
    expect(at('ground-floor-bed-1:1')).toBe(1);
  });

  it('frees the agent of a trashed piece and allocates it again', () => {
    const previous = new Map<AgentSlot, string>([[1, 'ground-floor-desk-1:1']]);
    const trashed = spots.filter(({ placementId }) => placementId !== 'ground-floor-desk-1');
    expect(allocateSpots(trashed, all('code', 1), previous).get(1)).toBe('ground-floor-desk-2:1');
  });

  it('takes the overflow when an activity has no spot of its own', () => {
    expect(allocateSpots(spots, all('type', 1)).get(1)).toBe('ground-floor-reception-wait');
    expect(allocateSpots([], all('code', 1)).size).toBe(0);
  });
});

describe('the places of the agents who share a spot', () => {
  it('queues them behind the spot, 0.6 m apart, facing the way it faces', () => {
    const wait = spots.find((spot) => spot.id === 'ground-floor-reception-wait');
    if (!wait) throw new Error('no Reception wait');
    expect(spotPlace(wait, 0)).toEqual(wait.at);
    const third = spotPlace(wait, 2);
    expect(third.x).toBeCloseTo(wait.at.x, 6);
    expect(third.z).toBeCloseTo(wait.at.z + 1.2, 6);
    const hallway = spots.find((spot) => spot.id === 'first-floor-hallway-wait');
    if (!hallway) throw new Error('no hallway wait');
    expect(spotPlace(hallway, 1).x).toBeCloseTo(hallway.at.x - 0.6, 6);
    expect(spotPlace(hallway, 1).z).toBeCloseTo(hallway.at.z, 6);
  });

  it('numbers the agents at each spot in slot order', () => {
    const taken = allocateSpots(spots, [
      ...all('wait', 2),
      ...all('code', 1, 3),
      ...all('wait', 1, 4),
    ]);
    expect([...placeOrder(taken)].sort(([a], [b]) => a - b)).toEqual([
      [1, 0],
      [2, 1],
      [3, 0],
      [4, 2],
    ]);
  });
});
