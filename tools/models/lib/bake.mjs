import { createHash } from 'node:crypto';
import sharp from 'sharp';

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const EDGE = 0.6;

function sampler({ data, width, height }) {
  return (u, v, out, at) => {
    const x = Math.min(width - 1.001, Math.max(0, u * width - 0.5));
    const y = Math.min(height - 1.001, Math.max(0, v * height - 0.5));
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - x0, y - y0];
    for (let c = 0; c < 3; c++) {
      const a = data[(y0 * width + x0) * 3 + c];
      const b = data[(y0 * width + x0 + 1) * 3 + c];
      const d = data[((y0 + 1) * width + x0) * 3 + c];
      const e = data[((y0 + 1) * width + x0 + 1) * 3 + c];
      out[at + c] = Math.round((a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy);
    }
  };
}

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function filledNeighbour(before, size, x, y) {
  for (const [dx, dy] of NEIGHBOURS) {
    const [nx, ny] = [x + dx, y + dy];
    if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
    if (before[ny * size + nx]) return ny * size + nx;
  }
  return undefined;
}

function spread(pixels, filled, size, passes) {
  for (let pass = 0; pass < passes; pass++) {
    const before = Uint8Array.from(filled);
    for (let p = 0; p < size * size; p++) {
      if (before[p]) continue;
      const from = filledNeighbour(before, size, p % size, Math.floor(p / size));
      if (from === undefined) continue;
      pixels.copyWithin(p * 3, from * 3, from * 3 + 3);
      filled[p] = 1;
    }
  }
}

function bakeTriangle({ from, to }, [a, b, c], size, pixels, filled, sample) {
  const [ax, ay] = [to[a * 2] * size, to[a * 2 + 1] * size];
  const [bx, by] = [to[b * 2] * size, to[b * 2 + 1] * size];
  const [cx, cy] = [to[c * 2] * size, to[c * 2 + 1] * size];
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  if (Math.abs(area) < 1e-9) return;
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 1));
  const x1 = Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx) + 1));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy) - 1));
  const y1 = Math.min(size - 1, Math.ceil(Math.max(ay, by, cy) + 1));
  for (let p = y0 * size; p <= y1 * size; p += size)
    for (let x = x0; x <= x1; x++) {
      const [px, py] = [x + 0.5, p / size + 0.5];
      const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
      const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
      const w2 = 1 - w0 - w1;
      const least = Math.min(w0, w1, w2);
      const inside = least >= -1e-6;
      if (least < -EDGE || filled[p + x] === 2 || (!inside && filled[p + x])) continue;
      sample?.(
        w0 * from[a * 2] + w1 * from[b * 2] + w2 * from[c * 2],
        w0 * from[a * 2 + 1] + w1 * from[b * 2 + 1] + w2 * from[c * 2 + 1],
        pixels,
        (p + x) * 3,
      );
      filled[p + x] = inside ? 2 : 1;
    }
}

export function bakeAtlas({ meshes, source, size, padding }) {
  const pixels = source ? new Uint8Array(size * size * 3) : undefined;
  const filled = new Uint8Array(size * size);
  const sample = source ? sampler(source) : undefined;
  for (const mesh of meshes)
    for (let t = 0; t < mesh.indices.length; t += 3)
      bakeTriangle(mesh, mesh.indices.subarray(t, t + 3), size, pixels, filled, sample);
  let inside = 0;
  for (const value of filled) if (value === 2) inside++;
  if (pixels) spread(pixels, filled, size, padding);
  return { pixels, used: inside / (size * size) };
}

export function atlasLayout(meshes) {
  const hash = createHash('sha256');
  for (const { from, to, indices } of meshes) hash.update(from).update(to).update(indices);
  return hash.digest('hex');
}

async function paintedAtlas({ size, paint }, meshes, bytes) {
  const layout = atlasLayout(meshes);
  if (layout !== paint.layoutSha256)
    throw new Error('Painted atlas needs a new projection for UV layout ' + layout);
  if (!bytes || sha256(bytes) !== paint.sha256)
    throw new Error('Missing or incorrect painted atlas ' + paint.file);
  const image = await sharp(bytes).metadata();
  if (image.format !== 'webp' || image.width !== size || image.height !== size || image.pages > 1)
    throw new Error('Expected a single ' + size + ' × ' + size + ' WebP atlas');
  return bytes;
}

export async function atlasTexture(atlas, meshes, sourceBytes, paint) {
  const { size, padding, quality } = atlas;
  if (atlas.paint) {
    const webp = await paintedAtlas(atlas, meshes, paint);
    const { used } = bakeAtlas({ meshes, size });
    return { webp, used };
  }
  const image = sharp(Buffer.from(sourceBytes)).removeAlpha();
  const {
    data,
    info: { width, height },
  } = await image.raw().toBuffer({ resolveWithObject: true });
  const { pixels, used } = bakeAtlas({ meshes, source: { data, width, height }, size, padding });
  const webp = await sharp(Buffer.from(pixels), { raw: { width: size, height: size, channels: 3 } })
    .webp({ quality, effort: 6 })
    .toBuffer();
  return { webp, used };
}
