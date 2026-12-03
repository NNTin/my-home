import { ANDROID_RELEASE_PATH, AndroidReleaseAnswer, type AndroidRelease } from '@my-home/shared';
import { nativePort } from './port';
import type { Scope } from '../scope/scope';

export type ReleaseRead = AndroidRelease | 'unavailable' | 'unreadable';

export async function readAndroidRelease(signal: AbortSignal): Promise<ReleaseRead> {
  let response: Response;
  try {
    response = await fetch(ANDROID_RELEASE_PATH, { redirect: 'manual', cache: 'no-store', signal });
  } catch {
    return 'unreadable';
  }
  if (!(response.headers.get('content-type') ?? '').includes('json')) {
    return response.ok ? 'unavailable' : 'unreadable';
  }
  if (!response.ok) return 'unreadable';
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return 'unreadable';
  }
  const answer = AndroidReleaseAnswer.safeParse(body);
  if (!answer.success) return 'unreadable';
  return 'status' in answer.data ? 'unavailable' : answer.data;
}

export interface InstalledApp {
  versionCode: number;
  versionName: string;
}

const installedOf = (text: string, id: string): InstalledApp | undefined => {
  let answer: {
    id?: unknown;
    ok?: unknown;
    result?: { versionCode?: unknown; versionName?: unknown };
  };
  try {
    answer = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (answer?.id !== id || answer.ok !== true) return undefined;
  const { versionCode, versionName } = answer.result ?? {};
  return typeof versionCode === 'number' && typeof versionName === 'string'
    ? { versionCode, versionName }
    : undefined;
};

export function readInstalledApp(scope: Scope, mostMs = 3000): Promise<InstalledApp | undefined> {
  return new Promise((resolve) => {
    if (nativePort.state() === 'absent') return resolve(undefined);
    const id = crypto.randomUUID();
    const done = (found: InstalledApp | undefined) => {
      stop();
      give();
      resolve(found);
    };
    const stop = nativePort.onText((text) => {
      const found = installedOf(text, id);
      if (found) done(found);
    });
    const give = scope.after(mostMs, () => done(undefined));
    scope.onEnd(stop);
    const sent = nativePort.post(
      JSON.stringify({
        protocol: 1,
        id,
        pageInstanceId: crypto.randomUUID(),
        method: 'app.info',
        params: {},
      }),
    );
    if (!sent) done(undefined);
  });
}
