import { Appearance, MasksProblem, type AppearanceRequest } from '@my-home/shared/masks';
import { codeOf, refused, unavailable } from '../core/errors';

export const MASKS_TIMEOUT_MS = 5_000;

export const MASKS_SAYS = {
  off: 'This environment has no mask service',
  busy: 'The mask service is busy with other crops',
  starting: 'The mask service is still starting',
  failed: 'The mask service gave no answer',
  invalid: 'The crop could not be read as a JPEG of an allowed size',
} as const;

export type AskMasks = (request: AppearanceRequest) => Promise<Appearance>;

interface MasksService {
  url: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  failed?: (why: string) => void;
}

const whyOf = (error: unknown): string => {
  if (!(error instanceof Error)) return 'unknown';
  const code = codeOf(error.cause);
  return typeof code === 'string' ? `${error.name} ${code}` : error.name;
};

export function masksClient({
  url,
  fetch: send = fetch,
  timeoutMs = MASKS_TIMEOUT_MS,
  failed = () => {},
}: MasksService): AskMasks {
  let told: string | undefined;
  const fail = (why: string) => {
    if (told !== why) failed(why);
    told = why;
    return unavailable(MASKS_SAYS.failed);
  };
  return async (request) => {
    let response: Response;
    let answered: unknown;
    try {
      response = await send(`${url}/appearance`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(timeoutMs),
      });
      answered = await response.json();
    } catch (error) {
      throw fail(whyOf(error));
    }
    if (response.ok) {
      const appearance = Appearance.safeParse(answered);
      if (!appearance.success) throw fail('an answer that is no mask and vector');
      told = undefined;
      return appearance.data;
    }
    const problem = MasksProblem.safeParse(answered);
    const kind = problem.success ? problem.data.kind : 'failed';
    if (kind === 'failed') throw fail(`HTTP ${response.status}`);
    if (kind === 'invalid') throw refused('invalid', MASKS_SAYS.invalid);
    throw unavailable(MASKS_SAYS[kind]);
  };
}
