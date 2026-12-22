import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '../api';
import { attempt, SaveFailed, savedOrThrow } from './attempt';

const failed = (status: number) => new ApiRequestError(`failed: ${status}`, status, undefined);

describe('attempt', () => {
  it('returns what was saved, or the failure by its kind', async () => {
    expect(await attempt(async () => 3)).toEqual({ saved: 3 });
    expect(
      await attempt(async () => {
        throw failed(409);
      }),
    ).toEqual({ failure: { kind: 'conflict', message: 'failed: 409', conflicts: [] } });
    expect(
      await attempt(async () => {
        throw new Error('no network');
      }),
    ).toEqual({ failure: { kind: 'offline', message: 'no network' } });
  });

  it('throws the failure for a caller that hands it on', async () => {
    expect(savedOrThrow(await attempt(async () => 3))).toBe(3);
    const outcome = await attempt(async () => {
      throw failed(404);
    });
    expect(() => savedOrThrow(outcome)).toThrow(SaveFailed);
    expect(() => savedOrThrow(outcome)).toThrow('failed: 404');
    const thrown = (() => {
      try {
        return savedOrThrow(outcome);
      } catch (err) {
        return err;
      }
    })();
    expect(thrown).toMatchObject({
      name: 'SaveFailed',
      failure: { kind: 'gone', message: 'failed: 404' },
    });
    expect(String(thrown)).toBe('SaveFailed: failed: 404');
  });
});
