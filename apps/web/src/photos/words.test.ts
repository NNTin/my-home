import { describe, expect, it } from 'vitest';
import { testPhoto } from '../test/fixtures';
import { poseInWords, reasonParts, thumbnailTimes, tiltOf, windOf } from './words';

const deg = (d: number) => (d * Math.PI) / 180;

describe('a pose in words', () => {
  it('names the way the camera looks by the plan’s eight winds', () => {
    expect(windOf(0)).toBe('north');
    expect(windOf(deg(-90))).toBe('east');
    expect(windOf(deg(90))).toBe('west');
    expect(windOf(deg(180))).toBe('south');
    expect(windOf(deg(-130))).toBe('south-east');
    expect(windOf(deg(-350))).toBe('north');
  });

  it('says how far it looks up or down', () => {
    expect(tiltOf(deg(3))).toBe('straight ahead');
    expect(tiltOf(deg(-8))).toBe('slightly down');
    expect(tiltOf(deg(40))).toBe('up');
    expect(tiltOf(deg(-75))).toBe('steeply down');
  });

  it('says where it was taken, how high above the floor and where it looks', () => {
    const pose = { position: { x: 3.3, y: -1, z: -5.18 }, yaw: deg(-91), pitch: deg(-8) };
    expect(poseInWords(pose, { where: 'in the Bath room', floor: -2 })).toBe(
      'Taken in the Bath room, 1.0 m above the floor, looking east and slightly down.',
    );
    expect(poseInWords({ ...pose, pitch: 0 }, { where: 'outside', floor: undefined })).toBe(
      'Taken outside, looking east.',
    );
  });
});

describe('a request’s reason', () => {
  it('splits at its first line, else at its first sentence', () => {
    expect(reasonParts('Window width\nMeasure from the wall.')).toEqual({
      first: 'Window width',
      rest: 'Measure from the wall.',
    });
    expect(reasonParts('How wide is the window? From the east wall, please.')).toEqual({
      first: 'How wide is the window?',
      rest: 'From the east wall, please.',
    });
    expect(reasonParts('Where is the radiator?')).toEqual({
      first: 'Where is the radiator?',
      rest: '',
    });
  });
});

describe('the time of a thumbnail', () => {
  it('is to the minute alone, with the seconds in a minute shared, and numbered past that', () => {
    const photos = [
      testPhoto({ id: 'alone', takenAt: '2026-12-23T09:00:00.000Z' }),
      testPhoto({ id: 'a', takenAt: '2026-12-23T10:14:05.000Z' }),
      testPhoto({ id: 'b', takenAt: '2026-12-23T10:14:40.000Z' }),
      testPhoto({ id: 'c', takenAt: '2026-12-23T10:14:40.000Z' }),
    ];
    const times = thumbnailTimes(photos);
    expect(new Set(times.values()).size).toBe(4);
    expect(times.get('alone')).not.toMatch(/, photo/);
    expect(times.get('a')).toMatch(/:05\b/);
    expect(times.get('b')).toMatch(/:40\b.*, photo 2 of 3$/);
    expect(times.get('c')).toMatch(/, photo 3 of 3$/);
  });

  it('counts photos of other rooms in the same minute apart', () => {
    const photos = [
      testPhoto({ id: 'a', takenAt: '2026-12-23T10:14:05.000Z' }),
      testPhoto({
        id: 'b',
        takenAt: '2026-12-23T10:14:05.000Z',
        room: null,
        capturedRoomName: 'Kitchen',
      }),
    ];
    const times = thumbnailTimes(photos);
    expect(times.get('a')).toBe(times.get('b'));
    expect(times.get('a')).not.toMatch(/:05/);
  });
});
