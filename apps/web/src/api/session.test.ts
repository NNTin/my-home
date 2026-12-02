import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchBehindSignOn, resetSessionForTests, session } from './session';

type Answer = (response: Response) => void;

const signedIn = () => new Response('{}', { status: 200 });
async function refused(url: string): Promise<void> {
  try {
    await fetchBehindSignOn(url);
  } catch {
    return;
  }
}

const toTheSignOn = () => ({ type: 'opaqueredirect', ok: false, status: 0 }) as Response;

describe('the session, from answers that arrive out of order', () => {
  let answers: Answer[];

  beforeEach(() => {
    resetSessionForTests();
    answers = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => answers.push(resolve))),
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    resetSessionForTests();
  });

  it('stays signed out when a slow answer to an earlier request arrives after the probe’s', async () => {
    const texture = fetchBehindSignOn('/api/homes/home/generated-images/a/image');
    const probe = session.checkAgain();
    answers[1]!(toTheSignOn());
    await probe;
    expect(session.signedOut).toBe(true);
    answers[0]!(signedIn());
    await texture;
    expect(session.signedOut).toBe(true);
  });

  it('believes the later request when the answers arrive in order', async () => {
    const first = refused('/api/homes');
    answers[0]!(toTheSignOn());
    await first;
    expect(session.signedOut).toBe(true);
    const probe = session.checkAgain();
    answers[1]!(signedIn());
    await probe;
    expect(session.signedOut).toBe(false);
  });

  it('does not sign out on a redirect that an earlier request got late', async () => {
    const slow = refused('/api/homes');
    const probe = session.checkAgain();
    answers[1]!(signedIn());
    await probe;
    answers[0]!(toTheSignOn());
    await slow;
    expect(session.signedOut).toBe(false);
  });
});
