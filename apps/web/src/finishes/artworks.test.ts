import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ARTWORK_IDS, ARTWORKS, TEXTURE_SIZES } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { artworkUrl } from './urls';

const DIR = path.join(import.meta.dirname, 'artworks');

function chunks(bytes: Buffer) {
  expect(bytes.toString('latin1', 0, 4)).toBe('RIFF');
  expect(bytes.toString('latin1', 8, 12)).toBe('WEBP');
  const found: { type: string; data: Buffer }[] = [];
  for (let at = 12; at + 8 <= bytes.length;) {
    const length = bytes.readUInt32LE(at + 4);
    found.push({
      type: bytes.toString('latin1', at, at + 4),
      data: bytes.subarray(at + 8, at + 8 + length),
    });
    at += 8 + length + (length % 2);
  }
  return found;
}

function sizeOf(image: { type: string; data: Buffer }) {
  if (image.type === 'VP8 ') {
    return {
      width: image.data.readUInt16LE(6) & 0x3fff,
      height: image.data.readUInt16LE(8) & 0x3fff,
    };
  }
  const bits = image.data.readUInt32LE(1);
  return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
}

describe("a picture's committed artwork", () => {
  it.each(ARTWORK_IDS)(
    '%s ships at 512 and 1024 px on its longer side, in its own shape, with nothing but the image',
    (id) => {
      const artwork = ARTWORKS[id];
      for (const size of Object.values(TEXTURE_SIZES)) {
        const file = `${id}-${size}.webp`;
        expect(artworkUrl(file), file).toBeDefined();
        const found = chunks(readFileSync(path.join(DIR, file)));
        expect(found.map((chunk) => chunk.type)).toEqual(['VP8 ']);
        const { width, height } = sizeOf(found[0] ?? { type: '', data: Buffer.alloc(0) });
        expect(Math.max(width, height)).toBe(size);
        expect(width / height / (artwork.width / artwork.height)).toBeCloseTo(1, 2);
      }
    },
  );
});
