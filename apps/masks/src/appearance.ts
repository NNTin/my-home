import type { Appearance, AppearanceRequest } from '@my-home/shared/masks';
import { coverage, masked, pictureOf, pngOf, type Mask, type Picture } from './picture';

export type Box = AppearanceRequest['box'];

export interface Masker {
  readonly name: string;
  mask(picture: Picture, box: Box): Promise<Mask & { confidence: number }>;
}

export interface Embedder {
  readonly name: string;
  embed(picture: Picture): Promise<Float32Array>;
}

const DIGITS = 1e5;
const round = (value: number) => Math.round(value * DIGITS) / DIGITS;
const share = (value: number) => round(Math.min(1, Math.max(0, value)));

export function unit(vector: Float32Array): number[] {
  const length = Math.hypot(...vector);
  if (!Number.isFinite(length) || length === 0) throw new Error('the vector has no direction');
  return Array.from(vector, (value) => round(value / length));
}

export function appearances(masker: Masker, embedder: Embedder) {
  return async ({ jpeg, box }: AppearanceRequest): Promise<Appearance> => {
    const picture = await pictureOf(Buffer.from(jpeg, 'base64'));
    const mask = await masker.mask(picture, box);
    const covered = coverage(mask);
    const seen = covered > 0 ? masked(picture, mask) : picture;
    const values = unit(await embedder.embed(seen));
    return {
      mask: {
        model: masker.name,
        width: mask.width,
        height: mask.height,
        png: await pngOf(mask),
        coverage: share(covered),
        confidence: share(mask.confidence),
      },
      vector: { model: embedder.name, values },
    };
  };
}
