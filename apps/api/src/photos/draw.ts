import sharp from 'sharp';

export interface Drawn {
  data: Buffer;
  mimeType: 'image/png';
  width: number;
  height: number;
}

export async function rasterize(svg: string): Promise<Drawn> {
  const { data, info } = await sharp(Buffer.from(svg), { density: 72 })
    .png({ compressionLevel: 9, palette: false })
    .toBuffer({ resolveWithObject: true });
  return { data, mimeType: 'image/png', width: info.width, height: info.height };
}

const QUALITIES = [80, 70, 60, 50];

export async function jpegWithin(data: Buffer, maxBytes: number): Promise<Buffer> {
  if (data.length <= maxBytes) return data;
  let smaller = data;
  for (const quality of QUALITIES) {
    smaller = await sharp(data).jpeg({ quality }).toBuffer();
    if (smaller.length <= maxBytes) break;
  }
  return smaller;
}
