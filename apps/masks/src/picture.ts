import { MASKS_LIMITS } from '@my-home/shared/masks';
import sharp from 'sharp';
import { Problem } from './problem';

const MEAN = [0.485, 0.456, 0.406] as const;
const SPREAD = [0.229, 0.224, 0.225] as const;

export interface Picture {
  width: number;
  height: number;
  rgb: Buffer;
}

export interface Mask {
  width: number;
  height: number;
  inside: Uint8Array;
}

const raw = ({ width, height, rgb }: Picture) =>
  sharp(rgb, { raw: { width, height, channels: 3 } });

export async function pictureOf(jpeg: Buffer): Promise<Picture> {
  const { leastSidePx, mostSidePx } = MASKS_LIMITS;
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Problem('invalid', 'The crop is no JPEG');
  try {
    const decoded = await sharp(jpeg, { limitInputPixels: mostSidePx * mostSidePx })
      .toColourspace('srgb')
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width, height, channels } = decoded.info;
    const fits = (side: number) => side >= leastSidePx && side <= mostSidePx;
    if (channels === 3 && fits(width) && fits(height)) return { width, height, rgb: decoded.data };
  } catch {
    throw new Problem('invalid', 'The crop could not be decoded');
  }
  throw new Problem('invalid', `A crop's sides are ${leastSidePx} to ${mostSidePx} px`);
}

export async function planes(picture: Picture, side: number): Promise<Float32Array> {
  const pixels = await raw(picture).resize(side, side, { fit: 'fill' }).raw().toBuffer();
  const area = side * side;
  const out = new Float32Array(3 * area);
  for (const [channel, mean] of MEAN.entries()) {
    const spread = SPREAD[channel] ?? 1;
    for (let i = 0; i < area; i++)
      out[channel * area + i] = ((pixels[i * 3 + channel] ?? 0) / 255 - mean) / spread;
  }
  return out;
}

export const coverage = ({ inside }: Mask): number =>
  inside.reduce((sum, value) => sum + (value ? 1 : 0), 0) / Math.max(1, inside.length);

export function masked(picture: Picture, mask: Mask): Picture {
  const { width, height } = picture;
  const rgb = Buffer.from(picture.rgb);
  for (let y = 0; y < height; y++) {
    const row = Math.floor((y * mask.height) / height) * mask.width;
    for (let x = 0; x < width; x++) {
      if (mask.inside[row + Math.floor((x * mask.width) / width)]) continue;
      for (const [channel, mean] of MEAN.entries())
        rgb[(y * width + x) * 3 + channel] = Math.round(mean * 255);
    }
  }
  return { width, height, rgb };
}

export async function pngOf({ width, height, inside }: Mask): Promise<string> {
  const grey = Buffer.from(inside.map((value) => (value ? 255 : 0)));
  const png = await sharp(grey, { raw: { width, height, channels: 1 } })
    .png({ palette: true, colours: 2 })
    .toBuffer();
  return png.toString('base64');
}
