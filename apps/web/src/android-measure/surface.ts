import {
  FileAppended,
  FileCommitted,
  FileHandle,
  MAX_CHUNK_BYTES,
  SURFACE_PATH,
  SurfaceManifest,
  SurfaceState,
} from '@my-home/shared/android';
import type { NativeClient } from './client';

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

export function base64Of(bytes: Uint8Array): string {
  let text = '';
  for (let at = 0; at < bytes.length; at += 8192)
    text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return btoa(text);
}

export async function sendFile(app: NativeClient, bytes: Uint8Array, sha256: string) {
  const { handle } = await app.request('files.begin', { size: bytes.length, sha256 }, FileHandle);
  for (let offset = 0; offset < bytes.length; offset += MAX_CHUNK_BYTES) {
    const data = base64Of(bytes.subarray(offset, offset + MAX_CHUNK_BYTES));
    await app.request('files.append', { handle, offset, data }, FileAppended, 15_000);
  }
  await app.request('files.commit', { handle }, FileCommitted);
  return handle;
}

export async function prepareSurface(
  app: NativeClient,
  load: (path: string) => Promise<Response> = (path) => fetch(path, { cache: 'no-store' }),
): Promise<SurfaceState> {
  const listed = await load(`${SURFACE_PATH}manifest.json`);
  if (!listed.ok) throw new Error(`the surface manifest answered ${listed.status}`);
  const manifest = SurfaceManifest.parse(await listed.json());
  const files: Record<string, string> = {};
  for (const file of manifest.files) {
    const answered = await load(`${SURFACE_PATH}${file.name}`);
    if (!answered.ok) throw new Error(`${file.name} answered ${answered.status}`);
    const bytes = new Uint8Array(await answered.arrayBuffer());
    const digest = hex(await crypto.subtle.digest('SHA-256', bytes));
    if (bytes.length !== file.size || digest !== file.sha256)
      throw new Error(`${file.name} is not the file the manifest names: a deployment in between?`);
    files[file.name] = await sendFile(app, bytes, file.sha256);
  }
  return app.request('surfaces.prepare', { manifest, files }, SurfaceState, 15_000);
}
