import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import {
  namedTextureIds,
  servedTextureIds,
  storeTextureVerdict,
  watchStoreTextures,
} from './store-textures.mjs';

const RUG = 'ai-444aaf47-8def-4b71-9a9b-d41d96525908';
const CURTAIN = 'ai-d3be6b82-6196-4ca2-8626-b77f922bf170';
const seed = {
  placements: [{ id: 'rug', finish: { id: 'wool', textureImageId: RUG, textureMetres: 1 } }],
  openingOverrides: [
    { id: 'w1', curtain: { textureImageId: CURTAIN } },
    { id: 'w2', curtain: { textureImageId: CURTAIN } },
  ],
};
const image = (id, kind = 'texture', deletedAt = null) => ({ id, kind, deletedAt });
const png = { status: 200, type: 'image/png' };

describe("the seed's textures from the image store", () => {
  it('are every textureImageId the answers name, once each', () => {
    assert.deepEqual([...namedTextureIds(seed)].sort(), [RUG, CURTAIN].sort());
    assert.deepEqual([...namedTextureIds({ items: [], textureImageId: 3 })], []);
  });

  it('count only what the store serves as a texture, as the viewer does', () => {
    const served = servedTextureIds([
      { items: [image(RUG), image('ai-cleanup', 'cleanup')] },
      { items: [image(CURTAIN, 'texture', '2026-12-31T00:00:00.000Z')] },
      undefined,
    ]);
    assert.deepEqual([...served], [RUG]);
  });

  it('pass when each arrived as an image', () => {
    const verdict = storeTextureVerdict({
      named: namedTextureIds(seed),
      served: new Set([RUG, CURTAIN]),
      answers: new Map([
        [RUG, png],
        [CURTAIN, { status: 200, type: 'image/webp' }],
      ]),
    });
    assert.deepEqual(verdict.failed, []);
    assert.equal(verdict.expected.length, 2);
  });

  it('fail on a texture the store lists but answers with an error, or the viewer never asks for', () => {
    const verdict = storeTextureVerdict({
      named: namedTextureIds(seed),
      served: new Set([RUG, CURTAIN]),
      answers: new Map([[RUG, { status: 410, type: 'application/json' }]]),
    });
    assert.deepEqual(verdict.failed, [RUG, CURTAIN].sort());
    assert.match(verdict.detail, new RegExp(`${RUG}: 410 application/json`));
    assert.match(verdict.detail, new RegExp(`${CURTAIN}: never asked for`));
  });

  it('fail on a texture answered 200 with something but an image', () => {
    const verdict = storeTextureVerdict({
      named: new Set([RUG]),
      served: new Set([RUG]),
      answers: new Map([[RUG, { status: 200, type: 'text/html' }]]),
    });
    assert.deepEqual(verdict.failed, [RUG]);
  });

  it('expect nothing where the store serves none of them, as on a preview', () => {
    const verdict = storeTextureVerdict({
      named: namedTextureIds(seed),
      served: new Set(),
      answers: new Map(),
    });
    assert.deepEqual(verdict.expected, []);
    assert.deepEqual(verdict.failed, []);
  });
});

describe('watching a page for them', () => {
  const answer = (url, body, type = 'application/json', status = 200) => ({
    url: () => `https://home-staging.example${url}`,
    status: () => status,
    headers: () => ({ 'content-type': type }),
    json: async () => body,
  });

  const pageOf = () => {
    const page = new EventEmitter();
    const waited = [];
    page.waitForResponse = (predicate, { timeout }) => {
      waited.push(timeout);
      return Promise.reject(new Error(`Timeout ${timeout}ms exceeded`));
    };
    return { page, waited };
  };

  it('reads the seed, the store list and each texture file from the answers', async () => {
    const { page, waited } = pageOf();
    const watch = watchStoreTextures(page);
    page.emit('response', answer('/api/homes/h/bootstrap', seed));
    page.emit(
      'response',
      answer('/api/homes/h/generated-images', { items: [image(RUG)], total: 1 }),
    );
    page.emit('response', answer(`/api/generated-images/${RUG}/texture`, undefined, 'image/png'));
    page.emit('response', answer('/finishes/oak/color-1024.webp', undefined, 'image/webp'));
    const verdict = await watch.settled(1000);
    assert.deepEqual(verdict.expected, [RUG]);
    assert.deepEqual(verdict.failed, []);
    assert.deepEqual(waited, []);
  });

  it('waits for a texture not yet asked for up to the timeout, then names it', async () => {
    const { page, waited } = pageOf();
    const watch = watchStoreTextures(page);
    page.emit('response', answer('/api/homes/h/bootstrap', seed));
    page.emit(
      'response',
      answer('/api/homes/h/generated-images', { items: [image(RUG)], total: 1 }),
    );
    const verdict = await watch.settled(150);
    assert.deepEqual(waited, [150]);
    assert.deepEqual(verdict.failed, [RUG]);
    assert.match(verdict.detail, /never asked for/);
  });
});
