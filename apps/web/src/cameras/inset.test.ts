import { afterEach, describe, expect, it } from 'vitest';
import { insetLayout, insetRect } from './inset';
import { CAMERA_INSET_KEY, insetChoice } from './insetChoice';

const ASPECT = 16 / 9;

afterEach(() => {
  localStorage.removeItem(CAMERA_INSET_KEY);
  insetChoice.reread();
});

describe("the camera picture's place", () => {
  it('is on a desktop and on a phone held sideways, not on one held upright', () => {
    expect(insetLayout({ width: 1600, height: 900 })).toBe('desktop');
    expect(insetLayout({ width: 844, height: 390 })).toBe('landscape');
    expect(insetLayout({ width: 390, height: 844 })).toBeUndefined();
  });

  it('sits above the bottom-right tools, 16:9, sized to the stage', () => {
    expect(insetRect({ width: 1600, height: 900 }, 'desktop', ASPECT)).toEqual({
      left: 1264,
      top: 648,
      width: 320,
      height: 180,
    });
    expect(insetRect({ width: 1000, height: 700 }, 'desktop', ASPECT)).toEqual({
      left: 684,
      top: 459,
      width: 300,
      height: 169,
    });
    expect(insetRect({ width: 844, height: 390 }, 'landscape', ASPECT)).toEqual({
      left: 608,
      top: 200,
      width: 224,
      height: 126,
    });
    expect(insetRect({ width: 300, height: 200 }, 'landscape', ASPECT)).toBeUndefined();
  });
});

describe('the stored choice', () => {
  it('is shown at first, and remembers being closed as a versioned value', () => {
    expect(insetChoice.shown()).toBe(true);
    insetChoice.set(false);
    expect(insetChoice.shown()).toBe(false);
    expect(JSON.parse(localStorage.getItem(CAMERA_INSET_KEY) ?? 'null')).toEqual({
      v: 1,
      value: false,
    });
    insetChoice.reread();
    expect(insetChoice.shown()).toBe(false);
    insetChoice.set(true);
    expect(JSON.parse(localStorage.getItem(CAMERA_INSET_KEY) ?? 'null')).toEqual({
      v: 1,
      value: true,
    });
  });

  it('is shown again for a stored value it cannot read', () => {
    for (const raw of ['{"v":2,"value":false}', 'nope', '{"v":1,"value":"no"}']) {
      localStorage.setItem(CAMERA_INSET_KEY, raw);
      insetChoice.reread();
      expect(insetChoice.shown(), raw).toBe(true);
    }
  });
});
