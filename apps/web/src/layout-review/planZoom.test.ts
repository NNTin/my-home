import { expect, it } from 'vitest';
import type { Projection } from './layoutPlan';
import { pinched, WHOLE_PLAN, zoomed } from './planZoom';

const identity: Projection = {
  pixelsPerMetre: 10,
  project: ([x, z]) => [x * 10, z * 10],
  unproject: ([x, y]) => [x / 10, y / 10],
};

it('zooms around the fingers and keeps the point under them', () => {
  const start = {
    view: WHOLE_PLAN,
    a: [90, 100] as [number, number],
    b: [110, 100] as [number, number],
  };
  const view = pinched(start, [80, 100], [120, 100]);
  expect(view.scale).toBe(2);
  const projection = zoomed(identity, view);
  expect(projection.project([10, 10])).toEqual([100, 100]);
  expect(projection.unproject([100, 100])).toEqual([10, 10]);
  expect(projection.pixelsPerMetre).toBe(20);
});

it('pans with two fingers, never zooms out past the whole plan, and caps the zoom', () => {
  const start = { view: WHOLE_PLAN, a: [0, 0] as [number, number], b: [10, 0] as [number, number] };
  expect(pinched(start, [0, 2], [2, 2])).toEqual(WHOLE_PLAN);
  expect(pinched(start, [0, 0], [100, 0]).scale).toBe(6);
  const zoomedIn = {
    view: { scale: 2, offset: [0, 0] as [number, number] },
    a: [0, 0] as [number, number],
    b: [10, 0] as [number, number],
  };
  expect(pinched(zoomedIn, [5, 5], [15, 5]).offset).toEqual([5, 5]);
});
