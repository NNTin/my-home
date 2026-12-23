import { describe, expect, it, vi } from 'vitest';
import { createScope } from '../scope/scope';
import { ENDED, fovOf, NO_PICTURE, photoSize, photoTap, type ArPhoto } from './arPhoto';

const image: ImageData = {
  width: 4,
  height: 3,
  data: new Uint8ClampedArray(48),
  colorSpace: 'srgb',
};
const photo: ArPhoto = { image, fovH: 1 };

describe('a photo from the AR session', () => {
  it('reads the camera only on a frame after it was asked for, once for all who asked', async () => {
    const tap = photoTap(createScope());
    const read = vi.fn(() => photo);
    tap.frame(read);
    expect(read).not.toHaveBeenCalled();
    const first = tap.take();
    const second = tap.take();
    tap.frame(read);
    tap.frame(read);
    expect(read).toHaveBeenCalledTimes(1);
    await expect(first).resolves.toBe(photo);
    await expect(second).resolves.toBe(photo);
  });

  it('says so when the session gives no camera picture, or reading it fails', async () => {
    const tap = photoTap(createScope());
    const none = tap.take();
    tap.frame(() => null);
    await expect(none).rejects.toThrow(NO_PICTURE);
    const broken = tap.take();
    tap.frame(() => {
      throw new Error('lost context');
    });
    await expect(broken).rejects.toThrow('lost context');
  });

  it('refuses a photo that waits when the session ends, and every one after', async () => {
    const session = createScope();
    const tap = photoTap(session);
    const waiting = tap.take();
    session.end();
    await expect(waiting).rejects.toThrow(ENDED);
    await expect(tap.take()).rejects.toThrow(ENDED);
  });

  it('takes the horizontal field of view from the view’s projection', () => {
    expect(fovOf([1])).toBeCloseTo(Math.PI / 2);
    expect(fovOf([1 / Math.tan(0.4)])).toBeCloseTo(0.8);
  });

  it('keeps the camera’s size up to the upload’s longest edge', () => {
    expect(photoSize(1920, 1080)).toEqual({ width: 1920, height: 1080 });
    expect(photoSize(3000, 4000, 2560)).toEqual({ width: 1920, height: 2560 });
  });
});
