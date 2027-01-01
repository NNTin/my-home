import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { serverLine } from './server-line.mjs';

const answer = { status: 500, type: 'fetch', path: '/api/homes/home/opening-overrides/w1' };

describe('the line for an answer of 500 or more', () => {
  it('names the server when the server answered', () => {
    assert.equal(
      serverLine('desktop', answer, false),
      'server  desktop: 500 fetch /api/homes/home/opening-overrides/w1',
    );
  });

  it('says the check answered it in the browser when it did, so a fake is not taken for a server error', () => {
    assert.equal(
      serverLine('desktop', answer, true),
      'faked   desktop: 500 fetch /api/homes/home/opening-overrides/w1, answered in the browser by the check, not by the server',
    );
  });
});
