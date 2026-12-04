import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { messageOf } from '../core/errors';

sharp.cache(false);
sharp.concurrency(1);

export const MAX_PHOTO_EDGE = 2560;
export const THUMBNAIL_EDGE = 480;
export const MAX_INPUT_PIXELS = 120_000_000;
export const STORED_CONTENT_TYPE = 'image/webp';

const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp']);

export interface EncodedImage {
  data: Buffer;
  contentType: string;
  width: number;
  height: number;
}

export interface ProcessedImage {
  image: EncodedImage;
  thumbnail: EncodedImage;
  sha256: string;
}

export class UnsupportedImageError extends Error {
  readonly statusCode = 415;
  readonly code = 'Unsupported Media Type';
}

async function encode(input: Buffer, edge: number, quality: number): Promise<EncodedImage> {
  const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
    .webp({ quality })
    .toBuffer({ resolveWithObject: true });
  return { data, contentType: STORED_CONTENT_TYPE, width: info.width, height: info.height };
}

let queue: Promise<unknown> = Promise.resolve();

export const PHOTO_QUALITY = 82;
export const TEXTURE_QUALITY = 95;

export function processImage(input: Buffer, quality = PHOTO_QUALITY): Promise<ProcessedImage> {
  const run = async (): Promise<ProcessedImage> => {
    let format: string | undefined;
    try {
      format = (await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata()).format;
    } catch {
      throw new UnsupportedImageError('The upload is not an image this server can read');
    }
    if (!format || !ACCEPTED_FORMATS.has(format)) {
      throw new UnsupportedImageError(
        `Unsupported image format "${format ?? 'unknown'}": upload a JPEG, PNG or WebP`,
      );
    }
    let image: EncodedImage;
    try {
      image = await encode(input, MAX_PHOTO_EDGE, quality);
    } catch (err) {
      throw new UnsupportedImageError(`The image cannot be decoded: ${messageOf(err)}`);
    }
    const thumbnail = await encode(image.data, THUMBNAIL_EDGE, 70);
    return { image, thumbnail, sha256: createHash('sha256').update(image.data).digest('hex') };
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}
