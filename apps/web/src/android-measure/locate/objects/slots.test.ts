import { describe, expect, it } from 'vitest';
import { readingOfTrack, Slots } from './slots';
import type { Track } from './tracks';

const track = (
  id: number,
  state: Track['state'],
  seenAt = 0,
  kind: Track['kind'] = 'pet',
): Track => ({
  id,
  kind,
  state,
  x: id + 0.123456,
  z: -id,
  heightM: 0,
  vx: 0,
  vz: 0,
  score: 0.7234,
  hits: 5,
  firstAt: id,
  seenAt,
  looks: [],
  earlier: [],
  claim: null,
});

const ids = (shown: (Track | null)[]) => shown.map((slot) => slot?.id ?? null);

describe('the markers of tracked animals', () => {
  it('gives a visible animal a marker and keeps that marker while it is lost', () => {
    const slots = new Slots(3);
    expect(ids(slots.assign([track(1, 'visible'), track(2, 'tentative')]))).toEqual([
      1,
      null,
      null,
    ]);
    expect(ids(slots.assign([track(1, 'lost'), track(2, 'visible')]))).toEqual([null, 2, null]);
    expect(ids(slots.assign([track(1, 'visible'), track(2, 'visible')]))).toEqual([1, 2, null]);
  });

  it('says which cat a marker is only when that is known', () => {
    const floor = { y: 0, levelId: 'souterrain' };
    expect(readingOfTrack(track(1, 'visible'), floor)).not.toHaveProperty('actorId');
    expect(readingOfTrack(track(1, 'visible'), floor, true, 'chili')).toMatchObject({
      actorId: 'chili',
      quality: { state: 'limited' },
    });
  });

  it('frees the marker of a forgotten track', () => {
    const slots = new Slots(2);
    slots.assign([track(1, 'visible'), track(2, 'visible')]);
    expect(ids(slots.assign([track(2, 'visible'), track(3, 'visible')]))).toEqual([3, 2]);
  });

  it('takes the marker of the animal lost longest when none is free, never a visible one’s', () => {
    const slots = new Slots(2);
    slots.assign([track(1, 'visible'), track(2, 'visible')]);
    const lost = [track(1, 'lost', 500), track(2, 'lost', 100)];
    expect(ids(slots.assign([...lost, track(3, 'visible')]))).toEqual([null, 3]);
    expect(
      ids(slots.assign([track(1, 'visible', 900), track(3, 'visible'), track(4, 'visible')])),
    ).toEqual([1, 3]);
  });

  it('gives no marker to a person', () => {
    expect(ids(new Slots(2).assign([track(1, 'visible', 0, 'person')]))).toEqual([null, null]);
  });

  it('gives people their own markers, and no animal one of them', () => {
    const people = new Slots(2, 'person');
    expect(ids(people.assign([track(1, 'visible'), track(2, 'visible', 0, 'person')]))).toEqual([
      2,
      null,
    ]);
  });

  it('publishes a place on the level’s floor, in centimetres, with the detector’s confidence', () => {
    expect(readingOfTrack(track(2, 'visible'), { y: -2.6, levelId: 'souterrain' })).toEqual({
      pose: { position: { x: 2.12, y: -2.6, z: -2 }, levelId: 'souterrain' },
      quality: { state: 'tracking', confidence: 0.72 },
    });
    expect(readingOfTrack(track(2, 'visible'), { y: 0 }).pose).toEqual({
      position: { x: 2.12, y: 0, z: -2 },
    });
    expect(readingOfTrack(track(2, 'visible'), { y: 0 }, true).quality).toEqual({
      state: 'limited',
      confidence: 0.72,
    });
  });

  it('publishes an animal seen off the floor at the height it was measured on', () => {
    const onSeat = { ...track(2, 'visible'), heightM: 0.47 };
    expect(readingOfTrack(onSeat, { y: -2.6 }).pose.position).toEqual({ x: 2.12, y: -2.13, z: -2 });
  });
});
