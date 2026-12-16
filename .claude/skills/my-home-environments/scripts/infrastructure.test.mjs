import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { quietLease } from './infrastructure.mjs';

const PATH = '/api/homes/home/live/leases';
const RELEASE = 'DELETE';

describe('quietLease', () => {
  it('answers a walk sharing its position without writing to the environment', () => {
    const made = quietLease('POST', PATH, { entities: [{ category: 'person', source: 'walk' }] });
    assert.equal(made.status, 201);
    const lease = JSON.parse(made.body);
    assert.match(lease.leaseId, /^[A-Za-z0-9_-]{8,64}$/);
    assert.equal(lease.entityIds.length, 1);
    assert.ok(lease.secret.length >= 16);
    const written = quietLease('PUT', `${PATH}/${lease.leaseId}`, { seq: 3, poses: [] });
    assert.deepEqual(JSON.parse(written.body), { outcome: 'accepted', accepted: true, seq: 3 });
    assert.equal(quietLease(RELEASE, `${PATH}/${lease.leaseId}`, null).status, 204);
  });

  it('leaves every other request alone', () => {
    assert.equal(quietLease('GET', PATH, null), null);
    assert.equal(quietLease('POST', '/api/homes/home/photos', {}), null);
    assert.equal(quietLease('PUT', '/api/homes/home/live/doors/door-a', { angle: 3 }), null);
  });
});
