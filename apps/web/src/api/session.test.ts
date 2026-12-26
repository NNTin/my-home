import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchBehindSignOn, session } from './session';

type Answer = Pick<Response, 'type' | 'ok' | 'status'>;
const page: Answer = { type: 'basic', ok: true, status: 200 };
const signOn: Answer = { type: 'opaqueredirect', ok: false, status: 0 };

function answersInHand() {
  const waiting: ((answer: Answer) => void)[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Answer>((resolve) => waiting.push(resolve))),
  );
  return (index: number, answer: Answer) => waiting[index]?.(answer);
}

async function refused(asked: Promise<unknown>) {
  try {
    await asked;
    return false;
  } catch {
    return true;
  }
}

afterEach(() => vi.unstubAllGlobals());

describe('an answer that arrives after the page learned it is signed out', () => {
  it('does not sign the page in again when it was asked before', async () => {
    const answer = answersInHand();
    const texture = fetchBehindSignOn('/textures/oak.webp');
    const home = refused(fetchBehindSignOn('/api/homes'));
    answer(1, signOn);
    expect(await home).toBe(true);
    expect(session.signedOut).toBe(true);
    answer(0, page);
    await texture;
    expect(session.signedOut).toBe(true);
  });

  it('signs the page in again when it was asked afterwards', async () => {
    const answer = answersInHand();
    const home = refused(fetchBehindSignOn('/api/homes'));
    answer(0, signOn);
    expect(await home).toBe(true);
    const probe = session.checkAgain();
    answer(1, page);
    await probe;
    expect(session.signedOut).toBe(false);
  });

  it('still signs the page out when it says so, whenever it was asked', async () => {
    const answer = answersInHand();
    const first = refused(fetchBehindSignOn('/textures/oak.webp'));
    const second = fetchBehindSignOn('/textures/ash.webp');
    answer(1, page);
    await second;
    expect(session.signedOut).toBe(false);
    answer(0, signOn);
    expect(await first).toBe(true);
    expect(session.signedOut).toBe(true);
  });
});
