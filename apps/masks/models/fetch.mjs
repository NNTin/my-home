import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PINNED } from './pinned.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function kept(target, expected) {
  try {
    return sha256(await readFile(target)) === expected;
  } catch {
    return false;
  }
}

export async function fetchModels(folder, { pinned = PINNED, get = download } = {}) {
  await mkdir(folder, { recursive: true });
  const fetched = [];
  for (const { file, url, sha256: expected } of pinned) {
    const target = path.join(folder, file);
    if (await kept(target, expected)) continue;
    const bytes = await get(url);
    const actual = sha256(bytes);
    if (actual !== expected) throw new Error(`${file}: SHA-256 ${actual}, expected ${expected}`);
    await writeFile(`${target}.part`, bytes);
    await rename(`${target}.part`, target);
    fetched.push(file);
  }
  return fetched;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  if (!folder) throw new Error('usage: node models/fetch.mjs <folder>');
  const fetched = await fetchModels(path.resolve(folder));
  console.log(`models in ${folder}: ${fetched.length} fetched, ${PINNED.length} in all`);
}
