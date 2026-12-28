import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { statusOf } from '../catalog/status-of';
import { HomeSeed } from './home-seed';
import {
  CLUSTER_SERVICES,
  derivedServices,
  ENVIRONMENTS,
  isPublished,
  PROBED_SERVICES,
  probedService,
  PUBLISHED_SERVICES,
  SERVICE_STATUS,
  SERVICES,
  serviceOfStatus,
  serviceStatus,
  worstState,
} from './service-status';
import { placementStatus } from './status-ids';

const seed = HomeSeed.parse(
  JSON.parse(
    readFileSync(new URL('../../../../data/homes/home.seed.json', import.meta.url), 'utf8'),
  ),
);
const placed = new Map(
  seed.placements
    .flatMap((placement) => placementStatus(placement))
    .map(({ id, kind }) => [id, kind]),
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
    const kind = (service: string, staleAfterMs?: number) =>
      service === 'ci' ? 'node' : service === 'backups' ? 'box' : staleAfterMs ? 'unit' : 'screen';
    for (const { service, statusIds, staleAfterMs } of SERVICE_STATUS)
      for (const id of statusIds) expect(placed.get(id), id).toBe(kind(service, staleAfterMs));
    expect(new Set(mapped).size).toBe(mapped.length);
  });

  it('lists every service once, each with a label; a probed one with the 45 s window', () => {
    expect(SERVICE_STATUS.map(({ service }) => service)).toEqual([...SERVICES]);
    for (const { label, statusIds } of SERVICE_STATUS) {
      expect(label).toMatch(/^[A-Z][A-Za-z ]+$/);
      expect(statusIds.length).toBeGreaterThan(0);
    }
    for (const service of PROBED_SERVICES)
      expect(probedService(service)?.staleAfterMs, service).toBe(45_000);
    const derived = SERVICE_STATUS.filter(({ staleAfterMs }) => staleAfterMs === undefined);
    expect(derived.map(({ service }) => service)).toEqual(['overview', ...ENVIRONMENTS]);
  });

  it('puts api and web in the first rack, render and masks in the second, the database also on the array', () => {
    const where = (id: string) => serviceOfStatus(id)?.service;
    expect(where('first-floor-server-rack-1/unit-2')).toBe('database');
    expect(where('first-floor-storage-array-1/enclosure-1')).toBe('database');
    expect(where('first-floor-server-rack-1/unit-4')).toBe('api');
    expect(where('first-floor-server-rack-1/unit-6')).toBe('web');
    expect(where('first-floor-server-rack-2/unit-2')).toBe('render');
    expect(where('first-floor-server-rack-2/unit-4')).toBe('masks');
    expect(where('first-floor-screen-wall-2/screen-1-1')).toBe('overview');
    expect(where('first-floor-screen-wall-1/screen-1-2')).toBe('staging');
  });

  it('shows the database on the bottom server of the first rack', () => {
    const rack = seed.placements.find(({ id }) => id === 'first-floor-server-rack-1');
    if (!rack) throw new Error('no first rack in the seed');
    const [bottom] = placementStatus(rack);
    expect(bottom?.id).toBe('first-floor-server-rack-1/unit-2');
  });

  it("derives the overview and the environment's own screen, nothing else", () => {
    for (const environment of ENVIRONMENTS)
      expect(derivedServices(environment).map(({ service }) => service)).toEqual([
        'overview',
        environment,
      ]);
  });

  it('takes the worst state: down, degraded, unknown, then ok', () => {
    expect(worstState([])).toBeUndefined();
    expect(worstState(['ok', 'ok'])).toBe('ok');
    expect(worstState(['ok', 'unknown'])).toBe('unknown');
    expect(worstState(['unknown', 'degraded', 'ok'])).toBe('degraded');
    expect(worstState(['degraded', 'down', 'unknown'])).toBe('down');
  });

  it('puts every CI node of the automation board in order, stale after 7 days', () => {
    const board = seed.placements.find(({ id }) => id === 'first-floor-automation-board-1');
    if (!board) throw new Error('no automation board in the seed');
    expect(serviceStatus('ci')?.statusIds).toEqual(placementStatus(board).map(({ id }) => id));
    expect(serviceStatus('ci')?.staleAfterMs).toBe(7 * 24 * 3600_000);
  });

  it('lights every box of the backup shelf, stale after 26 h', () => {
    const shelf = seed.placements.find(({ id }) => id === 'first-floor-backup-shelf-1');
    if (!shelf) throw new Error('no backup shelf in the seed');
    expect(serviceStatus('backups')?.statusIds).toEqual(placementStatus(shelf).map(({ id }) => id));
    expect(serviceStatus('backups')?.staleAfterMs).toBe(26 * 3600_000);
  });

  it('leaves CI to a status publisher, the backups to the api in the cluster, the components to the probes', () => {
    expect(PUBLISHED_SERVICES).toEqual(['ci']);
    expect(SERVICES.filter(isPublished)).toEqual(['ci']);
    expect(CLUSTER_SERVICES).toEqual(['backups']);
    expect(PROBED_SERVICES.some((service) => isPublished(service))).toBe(false);
  });
});
