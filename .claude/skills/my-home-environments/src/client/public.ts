import { writeFile } from 'node:fs/promises';
import { CheckError } from '../exit';
import type { z } from 'zod';

export async function publicJson<T>(
  fetch: typeof globalThis.fetch,
  url: string,
  schema: z.ZodType<T>,
): Promise<T | null> {
  try {
    const response = await fetch(url, {
      headers: { 'user-agent': 'Mozilla/5.0 (my-home CI)' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    const parsed = schema.safeParse(JSON.parse(await response.text()));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function download(
  fetch: typeof globalThis.fetch,
  url: string,
  file: string,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  } catch (error) {
    throw new CheckError(
      `cannot download ${url}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!response.ok) throw new CheckError(`cannot download ${url}: HTTP ${response.status}`);
  await writeFile(file, Buffer.from(await response.arrayBuffer()));
}
