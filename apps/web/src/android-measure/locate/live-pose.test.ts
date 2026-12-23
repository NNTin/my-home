import { describe, expect, it } from 'vitest';
import { Euler, Matrix4 } from 'three';
import {
  deviceOf,
  LIMITED_AFTER_MS,
  LivePoseSource,
  LOST_AFTER_MS,
  readingOfTracked,
  trackedFigure,
  type Tracked,
} from './live-pose';
import { liveMarkdown, type LiveRow } from './live-replay';
import type { TrackedPose } from './trajectory-types';

const floor = { y: -2.6, levelId: 'souterrain' };
const at = (x: number, status: TrackedPose['status'] = 'tracking', yaw: number | null = 0.5) =>
  ({ x, z: -3, yaw, room: 'Kitchen', status }) satisfies TrackedPose;
const tracked = (position: TrackedPose | null, extra: Partial<Tracked> = {}): Tracked => ({
  position,
  checked: true,
  steady: true,
  score: 0.62,
  ...extra,
});

describe('the Android tracking as a live pose', () => {
  it('puts the phone’s holder on the floor of the level, with the heading and a quality', () => {
    expect(readingOfTracked(tracked(at(4.2)), floor)).toEqual({
      pose: { position: { x: 4.2, y: -2.6, z: -3 }, yaw: 0.5, levelId: 'souterrain' },
      quality: { state: 'tracking', confidence: 0.6 },
    });
    expect(readingOfTracked(tracked(at(4.2), { score: null }), { y: 0 })).toEqual({
      pose: { position: { x: 4.2, y: 0, z: -3 }, yaw: 0.5 },
      quality: { state: 'tracking' },
    });
    expect(readingOfTracked(tracked(at(1), { score: 1.3 }), floor)?.quality.confidence).toBe(1);
  });

  it('reads the phone’s height above the floor, its pitch and its roll from the view, whatever its heading', () => {
    const view = (pitch: number, yaw: number, roll: number, y: number) =>
      new Matrix4().makeRotationFromEuler(new Euler(pitch, yaw, roll, 'YXZ')).setPosition(3, y, -2)
        .elements;
    expect(deviceOf(view(0.4, 0, -0.25, 1.32), 0)).toEqual({
      height: 1.32,
      pitch: 0.4,
      roll: -0.25,
    });
    expect(deviceOf(view(0.4, 2.1, -0.25, -1.28), -2.6)).toEqual({
      height: 1.32,
      pitch: 0.4,
      roll: -0.25,
    });
    expect(deviceOf(view(-1.2, -3, 3, 1), 0)).toEqual({ height: 1, pitch: -1.2, roll: 3 });
  });

  it('puts the walk figure where the phone is tracked, with its tilt within what a figure looks', () => {
    const start = { x: 1, y: -2.6, z: 2, yaw: 0.5, pitch: 0.1, levelId: 'souterrain' };
    expect(trackedFigure(start, at(4), { pitch: -0.4 })).toEqual({
      ...start,
      x: 4,
      z: -3,
      yaw: 0.5,
      pitch: -0.4,
    });
    expect(trackedFigure(start, at(4, 'tracking', 2), { pitch: 1.5 })).toMatchObject({
      yaw: 2,
      pitch: 1.45,
    });
    expect(trackedFigure(start, at(4, 'position', null), { pitch: -1.5 }).pitch).toBe(-1.45);
    expect(trackedFigure(start, at(4, 'position', null), null)).toMatchObject({
      yaw: 0.5,
      pitch: 0.1,
    });
  });

  it('keeps the height within the contract and refuses a view it cannot read', () => {
    const level = new Matrix4().elements;
    expect(deviceOf(level, 0)).toEqual({ height: 0, pitch: 0, roll: 0 });
    expect(deviceOf(new Matrix4().setPosition(0, -1, 0).elements, 0)?.height).toBe(0);
    expect(deviceOf(new Matrix4().setPosition(0, 9, 0).elements, 0)?.height).toBe(3);
    expect(deviceOf(level.slice(0, 12), 0)).toBeNull();
    expect(deviceOf(level, Number.NaN)).toBeNull();
  });

  it('publishes the device pose with the position, and leaves it out when there is none', () => {
    const device = { height: 1.3, pitch: -0.2, roll: 0.05 };
    expect(readingOfTracked(tracked(at(4.2), { device }), floor)?.pose).toEqual({
      position: { x: 4.2, y: -2.6, z: -3 },
      yaw: 0.5,
      levelId: 'souterrain',
      device,
    });
    expect(readingOfTracked(tracked(at(4.2), { device: null }), floor)?.pose).not.toHaveProperty(
      'device',
    );
  });

  it('sends a new pose when the phone is raised 3 cm or tilted 2°, not for less', () => {
    const source = new LivePoseSource(floor);
    const device = { height: 1.3, pitch: 0, roll: 0 };
    const held = (changed: Partial<typeof device>) =>
      source.read(0, tracked(at(1), { device: { ...device, ...changed } }));
    const first = held({});
    expect(held({ height: 1.32, pitch: 0.02, roll: -0.02 })).toBe(first);
    expect(held({ height: 1.34 })?.pose.device?.height).toBe(1.34);
    expect(held({ height: 1.34, pitch: 0.05 })?.pose.device?.pitch).toBe(0.05);
    expect(held({ height: 1.34, pitch: 0.05, roll: 0.05 })?.pose.device?.roll).toBe(0.05);
  });

  it('calls a position limited when it is unchecked, unsteady or without a heading', () => {
    const state = (value: Tracked) => readingOfTracked(value, floor)?.quality.state;
    expect(state(tracked(at(1), { checked: false }))).toBe('limited');
    expect(state(tracked(at(1), { steady: false }))).toBe('limited');
    const uncertain = readingOfTracked(tracked(at(1, 'position', null)), floor);
    expect(uncertain?.quality.state).toBe('limited');
    expect(uncertain?.pose).not.toHaveProperty('yaw');
  });

  it('publishes nothing from the start alone, and nothing before a checked fix', () => {
    const source = new LivePoseSource(floor);
    expect(readingOfTracked(tracked(at(1, 'start')), floor)).toBeNull();
    expect(source.read(0, tracked(null))).toBeNull();
    expect(source.read(100, tracked(at(1, 'start')))).toBeNull();
    expect(source.read(200, tracked(at(1, 'position', null)))).toBeNull();
    expect(source.read(300, tracked(at(1), { checked: false }))).toBeNull();
    expect(source.read(400, tracked(at(1)))?.quality.state).toBe('tracking');
  });

  it('does not send a new pose for a step under 3 cm or a turn under 2°', () => {
    const source = new LivePoseSource(floor);
    const first = source.read(0, tracked(at(1)));
    expect(source.read(100, tracked(at(1.02, 'tracking', 0.52)))).toBe(first);
    expect(source.read(200, tracked(at(1.02), { score: 0.61 }))).toBe(first);
    expect(source.read(300, tracked(at(1.04)))?.pose.position.x).toBe(1.04);
    expect(source.read(400, tracked(at(1.04, 'tracking', 0.6)))?.pose.yaw).toBe(0.6);
  });

  it('keeps the last pose as limited through a short loss, then takes it off', () => {
    const source = new LivePoseSource(floor);
    source.read(0, tracked(at(2)));
    const held = source.read(1_000, tracked(null));
    expect(held).toMatchObject({ pose: { position: { x: 2 } }, quality: { state: 'limited' } });
    expect(source.read(LOST_AFTER_MS, tracked(null))).toBe(held);
    expect(source.read(LOST_AFTER_MS + 1, tracked(null))).toBeNull();
  });

  it('comes back only with a checked fix, and gives up on a position that stays limited', () => {
    const source = new LivePoseSource(floor);
    source.read(0, tracked(at(2)));
    expect(source.read(5_000, tracked(null))).toBeNull();
    expect(source.read(5_100, tracked(at(3), { checked: false }))).toBeNull();
    expect(source.read(5_200, tracked(at(3)))?.pose.position.x).toBe(3);
    const unsteady = tracked(at(3), { steady: false });
    expect(source.read(5_300, unsteady)?.quality.state).toBe('limited');
    expect(source.read(5_200 + LIMITED_AFTER_MS, unsteady)?.quality.state).toBe('limited');
    expect(source.read(5_201 + LIMITED_AFTER_MS, unsteady)).toBeNull();
  });

  it('prints the stream with its first pose, its rate, its largest step and each hide', () => {
    const pose = (x: number, state: 'tracking' | 'limited' = 'tracking') => ({
      pose: { position: { x, y: 0, z: 1 }, yaw: Math.PI / 2 },
      quality: { state, confidence: 0.6 },
    });
    const rows: LiveRow[] = [
      { t: 0, kind: 'keepalive', reading: undefined, stepM: null },
      { t: 9_000, kind: 'pose', reading: pose(1), stepM: null },
      { t: 9_100, kind: 'pose', reading: pose(1.5), stepM: 0.5 },
      { t: 9_300, kind: 'pose', reading: pose(1.5, 'limited'), stepM: 0 },
      { t: 11_400, kind: 'hide', reading: undefined, stepM: null },
    ];
    const text = liveMarkdown(rows);
    expect(text).toContain(
      'First pose at 9.0 s. 3 poses (1 limited), 1 keepalives, taken off the feed 1 times.',
    );
    expect(text).toContain(
      'At most 3 poses in one second. Largest step between two poses 0.50 m at 9.1 s.',
    );
    expect(text).toContain('| 9.1 | pose | 1.50 | 1.00 | 90 | tracking 0.60 | 0.50 |');
    expect(text).toContain('| 11.4 | hide | – | – | – | – | – |');
    expect(liveMarkdown([])).toContain('No pose would be published');
  });
});
