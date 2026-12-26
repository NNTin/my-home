interface StartedHome {
  readonly url: string;
  readonly response: Promise<Response>;
}

interface Early {
  homes?: Promise<Response> | undefined;
  home?: Promise<StartedHome | undefined> | undefined;
}

const HOMES = '/api/homes';
const A_HOME = /^\/api\/homes\/[^/]+$/;

const started = (): Early | undefined =>
  typeof window === 'undefined' ? undefined : (window as { __myHomeEarly?: Early }).__myHomeEarly;

async function taken(url: string): Promise<Response | undefined> {
  const early = started();
  if (!early) return undefined;
  if (url === HOMES) {
    const { homes } = early;
    early.homes = undefined;
    return homes;
  }
  if (!A_HOME.test(url) || !early.home) return undefined;
  const { home } = early;
  early.home = undefined;
  const found = await home;
  return found?.url === url ? found.response : undefined;
}

export async function startedEarly(url: string): Promise<Response | undefined> {
  try {
    return await taken(url);
  } catch {
    return undefined;
  }
}
