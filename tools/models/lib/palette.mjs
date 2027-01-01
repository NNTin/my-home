import sharp from 'sharp';
import { GOGGLE_REGIONS } from './goggles.mjs';

export const PERSON_REGIONS = ['skin', 'top', 'trousers', 'shoes', 'hair', ...GOGGLE_REGIONS];
export const PALETTE_CELLS = 4;
export const PALETTE_CELL_PIXELS = 8;
export const PALETTE_PIXELS = PALETTE_CELLS * PALETTE_CELL_PIXELS;

const BODY_REGION = [
  [/^(Head|neck_01)$/, 'skin'],
  [/^(hand|index_01|thumb_01)_/, 'skin'],
  [/^(spine_0\d|clavicle_|upperarm_|lowerarm_)/, 'top'],
  [/^(pelvis|thigh_|calf_)/, 'trousers'],
  [/^(foot_|ball_)/, 'shoes'],
];

export const regionOfJoint = (name) => BODY_REGION.find(([pattern]) => pattern.test(name))?.[1];

export const paletteUv = (region) => {
  const cell = PERSON_REGIONS.indexOf(region);
  if (cell < 0) throw new Error(`no palette cell for ${region}`);
  const [column, row] = [cell % PALETTE_CELLS, Math.floor(cell / PALETTE_CELLS)];
  return [(column + 0.5) / PALETTE_CELLS, (row + 0.5) / PALETTE_CELLS];
};

export async function paletteImage(palette) {
  const pixels = Buffer.alloc(PALETTE_PIXELS * PALETTE_PIXELS * 3, 0);
  PERSON_REGIONS.forEach((region) => {
    const hex = palette[region];
    if (!/^#[0-9a-f]{6}$/.test(hex ?? ''))
      throw new Error(`the palette has no colour for ${region}`);
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const [u, v] = paletteUv(region).map((x) => Math.floor(x * PALETTE_CELLS));
    for (let y = 0; y < PALETTE_CELL_PIXELS; y++)
      for (let x = 0; x < PALETTE_CELL_PIXELS; x++)
        pixels.set(
          rgb,
          ((v * PALETTE_CELL_PIXELS + y) * PALETTE_PIXELS + u * PALETTE_CELL_PIXELS + x) * 3,
        );
  });
  return sharp(pixels, { raw: { width: PALETTE_PIXELS, height: PALETTE_PIXELS, channels: 3 } })
    .webp({ lossless: true })
    .toBuffer();
}
