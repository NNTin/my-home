import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { coveredBy, isPaper, rawLines } from './signed-out-look.mjs';

const box = (name, top, bottom, left = 0, right = 390) => ({ name, top, bottom, left, right });

describe('what a signed-out page says', () => {
  it('has no raw line of a failed request', () => {
    assert.deepEqual(
      rawLines(
        [
          'my-home',
          'API error: GET /api/homes failed: the sign-in has expired: sign in again',
          'GET /api/homes/home/layout failed: Layout proposals require an owner session',
          'see https://example.test/api/x?key=1',
          'Upload failed: 413',
        ].join('\n'),
      ).length,
      4,
    );
  });

  it('may say a sentence in plain words, and offer "Details"', () => {
    assert.deepEqual(
      rawLines(
        [
          'Your sign-in has expired. Sign in again to continue.',
          'Sign in again',
          'The number of uses is not available right now.',
          'The uses could not be loaded. Your sign-in has expired.',
          'Details',
          'The photo was not uploaded. The photo stays here: try again.',
        ].join('\n'),
      ),
      [],
    );
  });

  it('names a raw line once', () => {
    assert.deepEqual(rawLines(' API error: x \nAPI error: x'), ['API error: x']);
  });
});

describe('the signed-out notice and a page’s header', () => {
  it('lies over what it overlaps', () => {
    const notice = box('notice', 12, 60, 40, 350);
    assert.deepEqual(
      coveredBy(notice, [box('h1', 20, 48), box('input.search', 56, 100), box('main', 60, 800)]),
      ['h1', 'input.search'],
    );
  });

  it('covers nothing that starts where it ends, or stands beside it', () => {
    const notice = box('notice', 0, 52);
    assert.deepEqual(coveredBy(notice, [box('div.page-header', 52, 110), box('h1', 64, 92)]), []);
    assert.deepEqual(coveredBy(box('notice', 0, 52, 0, 200), [box('h1', 10, 40, 200, 390)]), []);
  });

  it('covers nothing when it is not there', () => {
    assert.deepEqual(coveredBy(null, [box('h1', 0, 40)]), []);
  });
});

describe('a signed-out page’s background', () => {
  it('is paper, or see-through over paper', () => {
    assert.equal(isPaper('rgb(255, 255, 255)'), true);
    assert.equal(isPaper('rgba(0, 0, 0, 0)'), true);
    assert.equal(isPaper('rgb(250 248 255)'), true);
  });

  it('is not the dark backdrop, nor something unreadable', () => {
    assert.equal(isPaper('rgb(29, 33, 41)'), false);
    assert.equal(isPaper('rgba(29, 33, 41, 0.9)'), false);
    assert.equal(isPaper('transparentish'), false);
  });
});
