import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { statusOf } from '../catalog/status-of';
import { HomeSeed } from './home-seed';
import { SERVICE_STATUS, SERVICES, serviceOfStatus } from './service-status';
import { placementStatus } from './status-ids';

const seed = HomeSeed.parse(
  JSON.parse(
    readFileSync(new URL('../../../../data/homes/home.seed.json', import.meta.url), 'utf8'),
  ),
);
const placed = new Set(
  seed.placements.flatMap((placement) => placementStatus(placement)).map(({ id }) => id),
);
const mapped = SERVICE_STATUS.flatMap(({ statusIds }) => statusIds);

describe('the service status mapping', () => {
  it('maps every status id to a status element of a seed placement, none twice', () => {
    for (const id of mapped) {
      const placementId = id.split('/')[0];
      const placement = seed.placements.find((p) => p.id === placementId);
      expect(placement, id).toBeDefined();
      expect(statusOf[placement?.typeId ?? ''], id).toBeDefined();
      expect(placed.has(id), id).toBe(true);
    }
    expect(new Set(mapped).size).toBe(mapped.length);
  });

  it('lists every service once, each with a label and a window', () => {
    expect(SERVICE_STATUS.map(({ service }) => service)).toEqual([...SERVICES]);
    for (const { label, staleAfterMs, statusIds } of SERVICE_STATUS) {
      expect(label).toMatch(/^[A-Z][A-Za-z ]+$/);
      expect(staleAfterMs).toBeGreaterThan(0);
      expect(statusIds.length).toBeGreaterThan(0);
    }
  });

  it('shows the database on the bottom server of the first rack, stale after 45 s', () => {
    expect(serviceOfStatus('first-floor-server-rack-1/unit-2')).toMatchObject({
      service: 'database',
      staleAfterMs: 45_000,
    });
    const rack = seed.placements.find(({ id }) => id === 'first-floor-server-rack-1');
    if (!rack) throw new Error('no first rack in the seed');
    const [bottom] = placementStatus(rack);
    expect(bottom?.id).toBe('first-floor-server-rack-1/unit-2');
  });
});
