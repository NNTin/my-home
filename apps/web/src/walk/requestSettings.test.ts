import { afterEach, describe, expect, it } from 'vitest';
import { readRequestsShown, WALK_REQUESTS_KEY, writeRequestsShown } from './requestSettings';

describe('the photo requests switch', () => {
  afterEach(() => localStorage.clear());

  it('is on until it is turned off, and is kept', () => {
    expect(readRequestsShown()).toBe(true);
    writeRequestsShown(false);
    expect(readRequestsShown()).toBe(false);
  });

  it('is on when the kept value cannot be read', () => {
    localStorage.setItem(WALK_REQUESTS_KEY, 'off');
    expect(readRequestsShown()).toBe(true);
  });
});
