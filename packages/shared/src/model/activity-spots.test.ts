import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activitySpots,
  AgentSpotsResponse,
  agentSpots,
  homeSpotIssues,
  spotIssues,
} from './activity-spots';
import { SpotId } from './actors';
import { PlacementId } from './dimensions';
import { HomeModel } from './home-model';
import { HomeSeed } from './home-seed';

const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../../data/homes/${name}`, import.meta.url), 'utf8'));
const raw = read('home.json');
const home = HomeModel.parse(raw);
const placements = HomeSeed.parse(read('home.seed.json')).placements;
const spots = activitySpots(home, placements);

const PURPOSE: Record<string, string> = {
  'ground-floor-reception': 'arrive',
  'ground-floor-office': 'code',
  'ground-floor-library': 'read',
  'ground-floor-meeting-room': 'meet',
  'ground-floor-kitchen': 'cook',
  'ground-floor-workshop': 'build',
  'ground-floor-lounge': 'idle',
  'first-floor-landing': 'arrive',
  'first-floor-server-room': 'operate',
  'first-floor-operations-room': 'monitor',
  'first-floor-control-room': 'monitor',
  'first-floor-network-room': 'operate',
  'first-floor-automation-room': 'operate',
  'first-floor-storage-room': 'operate',
};
const USED = [
  'furniture.desk',
  'furniture.conference-table',
  'furniture.dining-table',
  'furniture.workbench',
  'furniture.sofa',
  'furniture.server-rack',
  'furniture.reception-counter',
];

const variant = (change: (model: Record<string, unknown>) => void) => {
  const copy = structuredClone(raw) as Record<string, unknown>;
  change(copy);
  return HomeModel.safeParse(copy);
};

describe('activity spots of the Agent HQ', () => {
  it('gives every room of both floors a spot of its purpose', () => {
    const rooms = home.rooms
      .filter((r) => r.levelId !== 'souterrain' && r.apartmentId !== undefined)
      .map((r) => r.id);
    expect(rooms.sort()).toEqual(Object.keys(PURPOSE).sort());
    for (const [room, activity] of Object.entries(PURPOSE))
      expect(
        spots.some((s) => s.roomId === room && s.activity === activity),
        `${room} ${activity}`,
      ).toBe(true);
  });

  it('gives every desk, console, table, workbench, sofa, rack and counter a spot', () => {
    const used = placements.filter((p) => p.levelId !== 'souterrain' && USED.includes(p.typeId));
    expect(used.length).toBeGreaterThan(20);
    for (const p of used)
      expect(
        spots.some((s) => s.placementId === p.id),
        p.id,
      ).toBe(true);
  });

  it('leaves the souterrain without spots', () => {
    expect(spots.filter((s) => s.levelId === 'souterrain')).toEqual([]);
  });

  it('answers the spots of a piece whose id has capitals and underscores, and an agent can stand there', () => {
    const desk = placements.find(
      (p) => p.typeId === 'furniture.desk' && p.levelId !== 'souterrain',
    );
    if (!desk) throw new Error('no desk');
    const renamed = placements.map((p) =>
      p === desk ? { ...p, id: PlacementId.parse('Desk_2') } : p,
    );
    const staffed = { ...home, agents: [{ id: 'ada', name: 'Ada', spot: 'Desk_2:1' }] };
    const body = AgentSpotsResponse.parse(agentSpots(staffed, renamed));
    expect(body.spots.map((s) => s.id)).toContain('Desk_2:1');
    expect(spotIssues(staffed, renamed, body)).toEqual([]);
    expect(SpotId.safeParse(`${'D'.repeat(64)}:999`).success).toBe(true);
    expect(SpotId.safeParse('Desk_2:0').success).toBe(false);
  });

  it('validates on the real home: unique ids, placements there, each in its room', () => {
    const body = AgentSpotsResponse.parse(agentSpots(home, placements));
    expect(spotIssues(home, placements, body)).toEqual([]);
    expect(new Set(body.spots.map((s) => s.id)).size).toBe(body.spots.length);
  });

  it('turns the explicit spots of the landing into radians', () => {
    const wait = spots.find((s) => s.id === 'first-floor-hallway-wait');
    expect(wait).toMatchObject({ roomId: 'first-floor-landing', capacity: 3, activity: 'wait' });
    expect(wait?.yaw).toBeCloseTo(-Math.PI / 2);
    expect(spots.find((s) => s.id === 'first-floor-stair-arrival')?.placementId).toBeUndefined();
  });

  it('moves a derived spot with its piece', () => {
    const desk = placements.find(
      (p) => p.typeId === 'furniture.desk' && p.levelId !== 'souterrain',
    );
    if (!desk) throw new Error('no desk');
    const before = spots.find((s) => s.placementId === desk.id);
    const moved = { ...desk, position: { x: desk.position.x + 0.2, z: desk.position.z - 0.1 } };
    const after = activitySpots(home, [moved]).find((s) => s.placementId === desk.id);
    expect(after?.at.x).toBeCloseTo((before?.at.x ?? 0) + 0.2);
    expect(after?.at.z).toBeCloseTo((before?.at.z ?? 0) - 0.1);
  });
});

describe('spot validation', () => {
  const [first] = spots;
  if (!first) throw new Error('no spots');

  it('rejects a duplicate spot in the response, and lets spotIssues name an agent at no spot', () => {
    expect(AgentSpotsResponse.safeParse({ spots: [first, first], agents: [] }).success).toBe(false);
    const agent = { id: 'ada', name: 'Ada', spot: 'nowhere' };
    const body = AgentSpotsResponse.parse({ spots: [first], agents: [agent] });
    expect(spotIssues(home, placements, body)).toEqual([
      { spotId: 'nowhere', message: 'Agent "ada" stands at no spot' },
    ]);
  });

  it('reports an unknown placement, another level and the wrong room', () => {
    const body = (spot: typeof first) => ({ spots: [spot], agents: [] });
    expect(spotIssues(home, [], body({ ...first, placementId: undefined }))).toEqual([]);
    const derived = spots.find((s) => s.placementId !== undefined);
    if (!derived) throw new Error('no derived spot');
    expect(spotIssues(home, [], body(derived)).map((i) => i.message)).toEqual([
      `Unknown placement "${derived.placementId ?? ''}"`,
    ]);
    const elsewhere = { ...derived, roomId: null };
    expect(spotIssues(home, placements, body(elsewhere))[0]?.message).toMatch(/^In room/);
    const outside = { ...derived, at: { x: 100, z: 100 } };
    expect(spotIssues(home, placements, body(outside))[0]?.message).toBe('In no room of its level');
  });

  it('holds explicit spots and agents of the home model to unique ids and known levels', () => {
    expect(variant(() => undefined).success).toBe(true);
    const spotsOf = (m: Record<string, unknown>) => m.spots as Record<string, unknown>[];
    expect(
      variant((m) => {
        const [spot] = spotsOf(m);
        if (spot) spot.levelId = 'no-such-level';
      }).success,
    ).toBe(false);
    expect(
      variant((m) => (m.agents = [{ id: 'chili', name: 'Ada', spot: 'first-floor-hallway-wait' }]))
        .success,
    ).toBe(false);
    const gone = variant((m) => {
      const [spot] = spotsOf(m);
      if (spot)
        spot.at = { x: { value: 100, source: 'designed' }, z: { value: 0, source: 'designed' } };
      m.agents = [
        { id: 'ada', name: 'Ada', spot: 'nowhere' },
        { id: 'lin', name: 'Lin', spot: 'some-piece:1' },
      ];
    });
    if (!gone.success) throw new Error('the home model refused spots it leaves to the release');
    expect(homeSpotIssues(gone.data)).toEqual([
      { spotId: 'first-floor-stair-arrival', message: 'In no room of its level' },
      { spotId: 'nowhere', message: 'Agent "ada" stands at no spot' },
    ]);
    expect(homeSpotIssues(home)).toEqual([]);
  });
});
