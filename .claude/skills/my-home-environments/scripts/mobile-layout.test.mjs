import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pieceWrite } from './mobile-layout.mjs';

const url = (path) => new URL(`https://home.test/api/homes/home${path}`);
const body = { typeId: 'furniture.chair', levelId: 'souterrain', position: { x: 1, z: 2 } };

test('a piece is created and moved per write, each a new version', () => {
  const rows = new Map();
  const created = pieceWrite(rows, 'POST', url('/placements'), body);
  assert.equal(created?.status, 201);
  const { id } = created.body;
  assert.equal(rows.get(id)?.version, 1);

  const moved = pieceWrite(rows, 'PATCH', url(`/placements/${id}`), {
    version: 1,
    position: { x: 3, z: 4 },
  });
  assert.deepEqual(
    [moved?.status, moved?.body.version, moved?.body.position],
    [200, 2, { x: 3, z: 4 }],
  );
  const again = pieceWrite(rows, 'POST', url(`/placements/${id}/restore`), null);
  assert.equal(again?.status, 409, 'a piece not in the trash is not restored');
});

test('an outdated version is refused as a conflict and changes nothing', () => {
  const rows = new Map();
  const { id } = pieceWrite(rows, 'POST', url('/placements'), body).body;
  const stale = pieceWrite(rows, 'PATCH', url(`/placements/${id}`), {
    version: 7,
    rotationY: 1,
  });
  assert.equal(stale?.status, 409);
  assert.equal(stale?.body.kind, 'conflict');
  assert.equal(rows.get(id)?.rotationY, 0);
});

test('it leaves reads and other paths to the site', () => {
  const rows = new Map();
  assert.equal(pieceWrite(rows, 'GET', url('/placements'), null), null);
  assert.equal(pieceWrite(rows, 'PATCH', url('/placements/unknown'), { version: 1 }), null);
  assert.equal(pieceWrite(rows, 'POST', url('/notes'), body), null);
});
