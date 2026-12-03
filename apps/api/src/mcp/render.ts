import { Captured } from '@my-home/shared/viewer';
import { z } from 'zod';
import { Unavailable, type Renderer } from './registry';

export const RENDER_TIMEOUT_MS = 60_000;
export const WARM_TIMEOUT_MS = 10_000;

const Rendered = z.strictObject({ images: z.array(Captured) });
const Refused = z.looseObject({ kind: z.string(), message: z.string().optional() });

export const NOT_NOW = 'The pictures are not available right now: try again in a moment';
export const STARTING = 'The 3D view is still starting: try again in half a minute';

export interface RenderService {
  url: string;
  viewer: string;
  host: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  failed?: (why: string) => void;
}

export function createRenderer({
  url,
  viewer,
  host,
  fetch: send = fetch,
  timeoutMs = RENDER_TIMEOUT_MS,
  failed = () => {},
}: RenderService): Renderer {
  const post = (path: string, body: Record<string, unknown>, ms: number) =>
    send(`${url}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ viewer, host, ...body }),
      signal: AbortSignal.timeout(ms),
    });
  return {
    warm(scene) {
      void post('/warm', { scene }, WARM_TIMEOUT_MS).then(
        (response) => {
          if (!response.ok) failed(`warm: HTTP ${response.status}`);
        },
        (error: unknown) => failed(`warm: ${error instanceof Error ? error.message : 'failed'}`),
      );
    },
    async shots(scene, shots) {
      let response: Response;
      let answered: unknown;
      try {
        response = await post('/render', { scene, shots }, timeoutMs);
        answered = await response.json();
      } catch (error) {
        failed(`render: ${error instanceof Error ? error.message : 'failed'}`);
        throw new Unavailable(NOT_NOW);
      }
      if (!response.ok) {
        const refused = Refused.safeParse(answered);
        const kind = refused.success ? refused.data.kind : 'unknown';
        failed(
          `render: HTTP ${response.status} ${kind}${refused.success && refused.data.message ? `: ${refused.data.message}` : ''}`,
        );
        throw new Unavailable(kind === 'starting' ? STARTING : NOT_NOW);
      }
      const rendered = Rendered.safeParse(answered);
      if (!rendered.success || rendered.data.images.length !== shots.length) {
        failed('render: an answer that is no list of pictures');
        throw new Unavailable(NOT_NOW);
      }
      return rendered.data.images;
    },
  };
}
