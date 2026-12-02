import { Captured } from '@my-home/shared/viewer';
import { z } from 'zod';
import { Unavailable, type Renderer } from './registry';

export const RENDER_TIMEOUT_MS = 25_000;

const Rendered = z.strictObject({ images: z.array(Captured) });
const NOT_NOW = 'The pictures are not available right now: try again in a moment';

export interface RenderService {
  url: string;
  viewer: string;
  host: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export function createRenderer({
  url,
  viewer,
  host,
  fetch: send = fetch,
  timeoutMs = RENDER_TIMEOUT_MS,
}: RenderService): Renderer {
  return {
    async shots(scene, shots) {
      let answered: unknown;
      try {
        const response = await send(`${url}/render`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ viewer, host, scene, shots }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) throw new Unavailable(NOT_NOW);
        answered = await response.json();
      } catch {
        throw new Unavailable(NOT_NOW);
      }
      const rendered = Rendered.safeParse(answered);
      if (!rendered.success || rendered.data.images.length !== shots.length) {
        throw new Unavailable(NOT_NOW);
      }
      return rendered.data.images;
    },
  };
}
