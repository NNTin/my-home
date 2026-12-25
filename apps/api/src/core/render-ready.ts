import { z } from 'zod';

export const RENDER_CHECK_MS = 2_000;
export const RENDER_CHECK_TIMEOUT_MS = 1_500;

const RenderHealth = z.looseObject({ release: z.string().nullable() });

export type RenderState = 'ready' | 'starting';

export interface RenderWatch {
  url: string;
  release: string | null;
  fetch?: typeof fetch;
  now?: () => number;
}

export function createRenderWatch({
  url,
  release,
  fetch: send = fetch,
  now = () => performance.now(),
}: RenderWatch): () => RenderState {
  let state: RenderState = 'starting';
  let asked: number | undefined;
  let asking = false;
  const ask = async (): Promise<RenderState> => {
    const response = await send(`${url}/health`, {
      signal: AbortSignal.timeout(RENDER_CHECK_TIMEOUT_MS),
    });
    if (!response.ok) return 'starting';
    const health = RenderHealth.safeParse(await response.json());
    return health.success && health.data.release === release ? 'ready' : 'starting';
  };
  return () => {
    if (!asking && (asked === undefined || now() - asked >= RENDER_CHECK_MS)) {
      asking = true;
      asked = now();
      void ask()
        .catch((): RenderState => 'starting')
        .then((answer) => {
          state = answer;
          asking = false;
        });
    }
    return state;
  };
}
