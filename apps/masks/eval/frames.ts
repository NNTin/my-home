import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { Picture } from '../src/picture';

export type Shares = [x: number, y: number, width: number, height: number];

const PHONE_JPEG_QUALITY = 85;

export function ffmpeg(): string {
  const cache = path.join(homedir(), '.cache', 'ms-playwright');
  const found = existsSync(cache)
    ? readdirSync(cache)
        .filter((name) => name.startsWith('ffmpeg-'))
        .sort()
        .map((name) => path.join(cache, name, 'ffmpeg-linux'))
        .filter((file) => existsSync(file))
    : [];
  const last = found.at(-1);
  if (!last)
    throw new Error('no ffmpeg: install Playwright’s with `pnpm exec playwright install ffmpeg`');
  return last;
}

export function framePng(video: string, ms: number): Buffer {
  const seconds = (Math.max(0, ms) / 1000).toFixed(3);
  const folder = mkdtempSync(path.join(tmpdir(), 'locate-eval-'));
  const file = path.join(folder, 'frame.png');
  try {
    execFileSync(ffmpeg(), [
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      seconds,
      '-i',
      video,
      '-frames:v',
      '1',
      '-f',
      'image2',
      '-c:v',
      'png',
      file,
    ]);
    return readFileSync(file);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export async function frameAt(video: string, ms: number): Promise<Picture> {
  const { data, info } = await sharp(framePng(video, ms))
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, rgb: data };
}

export function pixelsOf(
  [x, y, width, height]: Shares,
  picture: Pick<Picture, 'width' | 'height'>,
) {
  const left = Math.max(0, Math.round(x * picture.width));
  const top = Math.max(0, Math.round(y * picture.height));
  return {
    left,
    top,
    width: Math.max(1, Math.min(picture.width - left, Math.round(width * picture.width))),
    height: Math.max(1, Math.min(picture.height - top, Math.round(height * picture.height))),
  };
}

export async function cropJpeg(picture: Picture, crop: Shares): Promise<Buffer> {
  return sharp(picture.rgb, { raw: { width: picture.width, height: picture.height, channels: 3 } })
    .extract(pixelsOf(crop, picture))
    .jpeg({ quality: PHONE_JPEG_QUALITY })
    .toBuffer();
}
