import { BOOTSTRAP_PATH } from '@my-home/shared';

interface Early {
  readonly url: string;
  response?: Promise<Response> | undefined;
}

const started = (): Early | undefined =>
  typeof window === 'undefined' ? undefined : (window as { __myHomeEarly?: Early }).__myHomeEarly;

const asksForTheBootstrap = (url: string) =>
  url === BOOTSTRAP_PATH || url.startsWith(`${BOOTSTRAP_PATH}?`);

export async function startedEarly(url: string): Promise<Response | undefined> {
  const early = started();
  if (!early?.response || !asksForTheBootstrap(url)) return undefined;
  const { response } = early;
  early.response = undefined;
  if (early.url !== url) return undefined;
  try {
    return await response;
  } catch {
    return undefined;
  }
}
