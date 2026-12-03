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
