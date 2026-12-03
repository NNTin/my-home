import { describe, expect, it } from 'vitest';
import { parseEnvironment } from '../environment';
import { CheckError } from '../exit';
import { fakeSite } from '../fixtures';
import { everyPage, uri } from './api';

describe('Api.remove', () => {
  const api = () => fakeSite(() => ({})).connect(parseEnvironment('staging', ['staging']));

  it.each([
    '/api/photos/aaa',
    '/api/photos/aaa/purge',
    '/api/photo-requests/r1',
    '/api/homes/home/trash/empty',
    '/api/generated-images/ai-1',
    '/api/homes/home/placements/../photos/aaa',
  ])('refuses %s: no photo, request or trash route can be deleted', async (path) => {
    await expect(api().remove(path)).rejects.toThrow(CheckError);
  });

  it.each(['/api/homes/home/placements/souterrain-bed-1?version=3', '/api/notes/n1'])(
    'deletes %s',
    async (path) => {
      expect((await api().remove(path)).status).toBe(200);
    },
  );
});

describe('uri', () => {
  it('encodes as jq @uri did', () => {
    expect(uri("4.5,-6,2 a:b/c!'()*~_.")).toBe('4.5%2C-6%2C2%20a%3Ab%2Fc%21%27%28%29%2A~_.');
  });
});

describe('everyPage', () => {
  it('stops at the total, and after one page when there is none', async () => {
    const offsets: number[] = [];
    const all = await everyPage(async (offset) => {
      offsets.push(offset);
      return { items: [offset], total: 600 };
    });
    expect([all, offsets]).toEqual([
      [0, 500],
      [0, 500],
    ]);
    expect(await everyPage(async () => ({ items: [], total: 0 }))).toEqual([]);
  });
});
