import { Appearance } from '@my-home/shared/masks';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { appearances, unit, type Embedder } from '../src/appearance';
import { masked, pictureOf, planes, type Picture } from '../src/picture';
import { BOX, jpeg, leftHalf, threeNumbers } from './helpers';

const crop = async () => ({ category: 'pet' as const, box: BOX, jpeg: await jpeg() });

describe('what the service answers for a crop', () => {
  it('is the mask as a picture of the whole crop and a vector of length one', async () => {
    const answer = await appearances(leftHalf(), threeNumbers)(await crop());
    expect(Appearance.parse(answer)).toEqual(answer);
    expect(answer.vector).toEqual({ model: 'test-vector', values: [0.6, 0, 0.8] });
    expect(answer.mask).toMatchObject({
      model: 'test-mask',
      width: 8,
      height: 4,
      coverage: 0.5,
      confidence: 0.8,
    });
    const png = await sharp(Buffer.from(answer.mask.png, 'base64')).greyscale().raw().toBuffer();
    expect([...png.subarray(0, 8)]).toEqual([255, 255, 255, 255, 0, 0, 0, 0]);
  });

  it('is a vector of the animal alone: outside the mask the embedder sees one colour', async () => {
    let seen: Picture | null = null;
    const embedder: Embedder = {
      name: 'looks',
      embed: async (picture) => {
        seen = picture;
        return Float32Array.from([1]);
      },
    };
    await appearances(leftHalf(), embedder)(await crop());
    const { rgb, width } = seen ?? (await pictureOf(Buffer.from(await jpeg(), 'base64')));
    expect([...rgb.subarray((width - 1) * 3, width * 3)]).toEqual([124, 116, 104]);
    expect(rgb[0]).toBeGreaterThan(180);
  });

  it('is a vector of the whole crop when the mask is empty', async () => {
    const nothing = {
      name: 'nothing',
      mask: async () => ({ width: 2, height: 2, inside: new Uint8Array(4), confidence: 1.2 }),
    };
    let red = 0;
    const embedder: Embedder = {
      name: 'looks',
      embed: async ({ rgb }) => {
        red = rgb.at(-3) ?? 0;
        return Float32Array.from([1]);
      },
    };
    const answer = await appearances(nothing, embedder)(await crop());
    expect(answer.mask).toMatchObject({ coverage: 0, confidence: 1 });
    expect(red).toBeGreaterThan(180);
  });

  it('refuses a vector without a direction', () => {
    expect(() => unit(new Float32Array(3))).toThrow('no direction');
    expect(() => unit(Float32Array.from([Number.NaN, 1]))).toThrow('no direction');
  });
});

describe('a crop', () => {
  it('is decoded only as a JPEG within the limits', async () => {
    const decoded = await pictureOf(Buffer.from(await jpeg(64, 48), 'base64'));
    expect(decoded).toMatchObject({ width: 64, height: 48 });
    expect(decoded.rgb).toHaveLength(64 * 48 * 3);
    const png = await sharp({
      create: { width: 64, height: 48, channels: 3, background: '#000' },
    })
      .png()
      .toBuffer();
    await expect(pictureOf(png)).rejects.toMatchObject({ kind: 'invalid' });
    await expect(pictureOf(Buffer.from([0xff, 0xd8, 1, 2]))).rejects.toMatchObject({
      kind: 'invalid',
      message: 'The crop could not be decoded',
    });
    await expect(pictureOf(Buffer.from(await jpeg(15, 48), 'base64'))).rejects.toMatchObject({
      message: "A crop's sides are 16 to 1024 px",
    });
    await expect(pictureOf(Buffer.from(await jpeg(1025, 20), 'base64'))).rejects.toMatchObject({
      message: "A crop's sides are 16 to 1024 px",
    });
  });

  it('is handed to a model channel by channel, normalised', async () => {
    const rgb = Buffer.from(Array.from({ length: 16 * 16 }, () => [255, 0, 128]).flat());
    const values = await planes({ width: 16, height: 16, rgb }, 4);
    expect(values).toHaveLength(48);
    expect(values[0]).toBeCloseTo((1 - 0.485) / 0.229, 4);
    expect(values[16]).toBeCloseTo((0 - 0.456) / 0.224, 4);
    expect(values[47]).toBeCloseTo((128 / 255 - 0.406) / 0.225, 4);
  });

  it('keeps its own pixels inside the mask and is not changed itself', () => {
    const rgb = Buffer.from(Array.from({ length: 4 }, () => [10, 20, 30]).flat());
    const picture = { width: 2, height: 2, rgb };
    const seen = masked(picture, { width: 2, height: 1, inside: Uint8Array.from([0, 1]) });
    expect([...seen.rgb]).toEqual([124, 116, 104, 10, 20, 30, 124, 116, 104, 10, 20, 30]);
    expect([...rgb.subarray(0, 3)]).toEqual([10, 20, 30]);
  });
});
