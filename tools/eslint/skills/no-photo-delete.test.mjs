import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-photo-delete');

describe('skills/no-photo-delete', () => {
  it('fails the first compass smoke, which deleted and purged the photo it took', () => {
    const before = `
      await api(\`/api/photos/\${photoId}\`, { method: 'DELETE' });
      await api(\`/api/photos/\${photoId}/purge\`, { method: 'POST' });`;
    const found = lint(before, 'compass-smoke.mjs');
    assert.equal(found.length, 2);
    assert.match(
      found.join('\n'),
      /the only removal is Api\.remove in my-home-environments\/src\/client\/api\.ts/,
    );
  });

  it('fails every other way to delete a photo or a photo request, or to empty the trash', () => {
    for (const code of [
      'fetch(url, { method: "DELETE" });',
      'await page.request.delete(`/api/photos/${id}`);',
      "await api.send('DELETE', `/api/photos/${id}`);",
      "await api.send('DELETE', `/api/photo-requests/${id}`);",
      "await api.json('/api/homes/home/trash/empty', { method: 'POST' });",
      "const route = '/api/photos/' + id + '/purge';",
    ])
      assert.equal(lint(code).length, 1, code);
  });

  it('passes the removal of placements and notes, the guarded remove, and what only looks like a delete', () => {
    for (const code of [
      "await api.send('DELETE', `/api/homes/${home}/placements/${id}?version=${version}`);",
      "await api.send('DELETE', `/api/notes/${id}`);",
      "class Api { remove(path: string) { if (REMOVABLE.test(path)) return this.send('DELETE', path); throw new Error(path); } }",
      "const removed = method === 'DELETE';",
      "for (const method of ['GET', 'DELETE'] as const) probe(method);",
      'pending.delete(request);',
    ])
      assert.deepEqual(lint(code), [], code);
  });
});
