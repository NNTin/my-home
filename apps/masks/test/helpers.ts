import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import sharp from 'sharp';
import type { Box, Embedder, Masker } from '../src/appearance';

export const BOX: Box = [0.1, 0.1, 0.8, 0.8];

export async function jpeg(width = 64, height = 48): Promise<string> {
  const picture = sharp({ create: { width, height, channels: 3, background: '#c08040' } });
  return (await picture.jpeg().toBuffer()).toString('base64');
}

export const leftHalf = (confidence = 0.8): Masker => ({
  name: 'test-mask',
  mask: async () => ({
    width: 8,
    height: 4,
    inside: Uint8Array.from({ length: 32 }, (_, i) => Number(i % 8 < 4)),
    confidence,
  }),
});

export const threeNumbers: Embedder = {
  name: 'test-vector',
  embed: async () => Float32Array.from([3, 0, 4]),
};

export async function listening(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  return {
    get: (path: string) => fetch(`${base}${path}`),
    post: (body: unknown, path = '/appearance') =>
      fetch(`${base}${path}`, {
        method: 'POST',
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    close: () => new Promise<void>((resolve) => void server.close(() => resolve())),
  };
}
