import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { STORED_VARIABLE, storedAnswer, withoutStore } from './stored-content.mjs';

const at = (path) => `https://home-staging.example/${path}`;

describe("a visual-diff shot without the environment's stored content", () => {
  it('is asked for by SCREENSHOT_STORED=none alone', () => {
    assert.equal(withoutStore({ [STORED_VARIABLE]: 'none' }), true);
    assert.equal(withoutStore({}), false);
    assert.equal(withoutStore({ [STORED_VARIABLE]: 'all' }), false);
  });

  it('lists no generated image, as the preview does, which stores none: the viewer asks for no store texture', () => {
    const answer = storedAnswer('GET', at('api/homes/home-1/generated-images?limit=100&offset=0'));
    assert.equal(answer?.status, 200);
    assert.deepEqual(JSON.parse(answer?.body ?? ''), { items: [], total: 0 });
  });

  it('answers each file of a generated image with 404, so a surface keeps its finish', () => {
    for (const file of ['texture', 'image', 'thumbnail']) {
      const answer = storedAnswer(
        'GET',
        at(`api/generated-images/ai-444aaf47-8def-4b71-9a9b-d41d96525908/${file}`),
      );
      assert.equal(answer?.status, 404, file);
      assert.equal(answer?.contentType, 'application/json', file);
    }
    assert.equal(storedAnswer('HEAD', at('api/generated-images/ai-1/texture'))?.status, 404);
  });

  it('lists no photo request, so a walk shows no request camera', () => {
    const answer = storedAnswer('GET', at('api/homes/home-1/photo-requests?status=all'));
    assert.equal(answer?.status, 200);
    assert.deepEqual(JSON.parse(answer?.body ?? ''), { items: [] });
  });

  it('leaves every other request to the environment: the house, its pieces, committed textures and writes', () => {
    for (const path of [
      'api/homes/home-1',
      'api/generated-images?source=photo:1',
      'api/generated-images/ai-1',
      'api/photo-requests/r-1',
      'api/photos/p-1/image',
      'finishes/oak/color-1024.webp',
      'assets/artwork/living-room-print.webp',
    ])
      assert.equal(storedAnswer('GET', at(path)), undefined, path);
    assert.equal(storedAnswer('POST', at('api/generated-images/ai-1/image')), undefined);
    assert.equal(storedAnswer('POST', at('api/homes/home-1/generated-images')), undefined);
  });
});
