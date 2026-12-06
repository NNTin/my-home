import { expect, it, vi } from 'vitest';
import { sharedLayoutCamera, type LayoutCamera } from './layoutCamera';

it('shares orbit, tilt, zoom, target and height updates across the comparison', () => {
  const initial: LayoutCamera = { position: [1, 2, 3], target: [0, 0, 0], zoom: 1 };
  const shared = sharedLayoutCamera(initial);
  const before = vi.fn();
  const after = vi.fn();
  const stop = shared.subscribe(before);
  shared.subscribe(after);
  const orbit: LayoutCamera = { position: [4, 5, 6], target: [1, 2, 3], zoom: 1.5 };
  shared.move(orbit);
  expect(before).toHaveBeenLastCalledWith(orbit);
  const pan: LayoutCamera = { position: [5, 5, 6], target: [2, 2, 3], zoom: 2 };
  shared.move(pan);
  expect(after).toHaveBeenLastCalledWith(pan);
  shared.raise(0.5);
  expect(after).toHaveBeenLastCalledWith({ position: [5, 5.5, 6], target: [2, 2.5, 3], zoom: 2 });
  stop();
  shared.reset();
  expect(before).toHaveBeenCalledTimes(4);
  expect(after).toHaveBeenLastCalledWith(initial);
});
