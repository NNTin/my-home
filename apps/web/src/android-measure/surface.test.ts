// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { surfaceBundle } from '../../camera-surface-plugin';
import type { NativeClient } from './client';
import { base64Of, prepareSurface } from './surface';

const bundle = surfaceBundle();

function fakeApp() {
  const held = new Map<string, { size: number; sha256: string; chunks: Buffer[] }>();
  const calls: string[] = [];
  let prepared: { manifest: { bundle: string }; files: Record<string, string> } | undefined;
  const app: NativeClient = {
    request(method, params, result) {
      calls.push(method);
      const p = params as { size: number; sha256: string; handle: string; data: string };
      let answer: unknown;
      if (method === 'files.begin') {
        const handle = `5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e${String(held.size).padStart(2, '0')}`;
        held.set(handle, { size: p.size, sha256: p.sha256, chunks: [] });
        answer = { handle };
      } else if (method === 'files.append') {
        const file = held.get(p.handle)!;
        file.chunks.push(Buffer.from(p.data, 'base64'));
        answer = { received: Buffer.concat(file.chunks).length };
      } else if (method === 'files.commit') {
        const file = held.get(p.handle)!;
        const bytes = Buffer.concat(file.chunks);
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(file.sha256);
        answer = { size: bytes.length };
      } else {
        prepared = params as typeof prepared;
        answer = { bundle: prepared!.manifest.bundle, surfaceProtocol: 1 };
      }
      const shaped = result.safeParse(answer);
      if (!shaped.success) return Promise.reject(new Error(`${method} answered another shape`));
      return Promise.resolve(shaped.data);
    },
  };
  return { app, calls, held, prepared: () => prepared };
}

const serving =
  (change: (name: string, data: Buffer) => Buffer = (_name, data) => data) =>
  (path: string) => {
    const name = path.slice('/camera-surface/'.length);
    if (name === 'manifest.json') return Promise.resolve(Response.json(bundle.manifest));
    const data = bundle.files.get(name);
    return Promise.resolve(
      data ? new Response(new Uint8Array(change(name, data))) : new Response('', { status: 404 }),
    );
  };

describe('handing the camera surface to the app', () => {
  it('sends every file of the manifest in chunks, then asks the app to install the bundle', async () => {
    const fake = fakeApp();
    const state = await prepareSurface(fake.app, serving());
    expect(state).toEqual({ bundle: bundle.manifest.bundle, surfaceProtocol: 1 });
    expect(Object.keys(fake.prepared()!.files).sort()).toEqual(
      bundle.manifest.files.map((file) => file.name),
    );
    expect(fake.held.size).toBe(bundle.manifest.files.length);
    expect(fake.calls.at(-1)).toBe('surfaces.prepare');
    expect(fake.calls.filter((call) => call === 'files.append').length).toBeGreaterThan(
      bundle.manifest.files.length,
    );
  });

  it('sends nothing to install when a file is not the one the manifest names', async () => {
    const fake = fakeApp();
    await expect(
      prepareSurface(
        fake.app,
        serving((name, data) => (name === 'surface.js' ? Buffer.from('changed') : data)),
      ),
    ).rejects.toThrow(/surface\.js is not the file the manifest names/);
    expect(fake.calls).not.toContain('surfaces.prepare');
  });

  it('encodes bytes as the app decodes them', () => {
    const bytes = Uint8Array.from({ length: 20_000 }, (_, index) => (index * 7) % 256);
    expect(Buffer.from(base64Of(bytes), 'base64')).toEqual(Buffer.from(bytes));
  });
});
