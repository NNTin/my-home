import { describe, expect, it } from 'vitest';
import { GraphicsChoice } from '@my-home/shared';
import realHomeJson from '../../../../data/homes/home.json';
import poses from '../../info-tips/poses.json';
import { CEILING_LIGHTS_KEY } from '../quality/ceilingLights';
import { PLAN_COLOURS_KEY } from '../quality/planColours';
import { LOOKS, VIEW_KINDS } from '../views/named';
import { CONTROLS } from './controls';

const STORED: Record<string, readonly string[]> = {
  [PLAN_COLOURS_KEY]: ['on', 'off'],
  [CEILING_LIGHTS_KEY]: ['on', 'off'],
};

const badSettings = (graphics: Record<string, unknown> = {}) =>
  Object.entries(graphics)
    .filter(([option, value]) => {
      const schema = GraphicsChoice.shape[option as keyof typeof GraphicsChoice.shape];
      return !schema?.safeParse(value).success;
    })
    .map(([option, value]) => `${option}: ${JSON.stringify(value)}`);

describe('the poses of the info-tip images', () => {
  it('give every control with a visual effect one pose, and no other control', () => {
    const shown = CONTROLS.filter((c) => c.image).map((c) => c.id);
    expect(poses.poses.map((p) => p.control).sort()).toEqual([...shown].sort());
  });

  it('name every control of the five tabs once', () => {
    const ids = CONTROLS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('render from fixed settings: a preset, the beautiful tier and a fixed time of day', () => {
    expect(badSettings(poses.base)).toEqual([]);
    expect(poses.base).toMatchObject({ quality: 'beautiful', sun: 'fixed', stepDown: false });
    expect(typeof poses.base.preset).toBe('string');
    expect(typeof poses.base.sunMinute).toBe('number');
    expect(Number.isNaN(Date.parse(poses.day))).toBe(false);
    expect(poses.image.width / poses.image.height).toBeCloseTo(
      poses.viewport.width / poses.viewport.height,
    );
  });

  it('set only settings that exist, to values they take', () => {
    for (const pose of poses.poses)
      for (const side of [pose.off, pose.on]) {
        expect(badSettings('graphics' in side ? side.graphics : {}), pose.control).toEqual([]);
        for (const [key, value] of Object.entries('storage' in side ? side.storage : {}))
          expect(STORED[key], `${pose.control}: ${key}`).toContain(value);
      }
  });

  it('show two different settings, each with its label', () => {
    for (const { control, off, on, why } of poses.poses) {
      expect(JSON.stringify(off), control).not.toBe(JSON.stringify({ ...on, label: off.label }));
      expect(off.label && on.label && off.label !== on.label, control).toBeTruthy();
      expect(why.length, control).toBeGreaterThan(10);
    }
  });

  it('stand in a named view of this home', () => {
    const rooms = new Map(realHomeJson.rooms.map((r) => [r.id, r.levelId]));
    const levels = new Set(realHomeJson.levels.map((l) => l.id));
    for (const { control, view } of poses.poses) {
      const url = new URL(view, 'https://home.invalid');
      expect(url.pathname, control).toBe('/');
      const kind = url.searchParams.get('view') ?? '';
      expect(VIEW_KINDS, control).toContain(kind);
      if (kind === 'eye')
        expect(rooms.get(url.searchParams.get('room') ?? ''), control).toBe('souterrain');
      if (kind === 'cutaway')
        expect(levels.has(url.searchParams.get('level') ?? ''), control).toBe(true);
      if (kind === 'section') expect(LOOKS, control).toContain(url.searchParams.get('look'));
    }
  });
});
