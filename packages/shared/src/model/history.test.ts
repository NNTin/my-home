import { describe, expect, it } from 'vitest';
import { HistoryEntry, KnownHistoryEntry } from './history';

const AT = '2026-12-01T10:00:00.000Z';
const bed = {
  name: 'Bed',
  params: {},
  levelId: 'souterrain',
  roomId: 'souterrain-bedroom',
  position: { x: -3, z: 2.5 },
  rotationY: 0,
  mounting: 'floor' as const,
  elevation: 0,
  removed: false,
};
const entry = (fields: Record<string, unknown>) => ({
  id: '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e41',
  homeId: 'mock-home',
  useId: 'souterrain-bed-1',
  useKind: 'placement',
  action: 'update',
  actor: 'owner',
  actorSource: 'identity',
  actorName: 'the-owner',
  at: AT,
  before: bed,
  after: { ...bed, rotationY: 1 },
  changes: [],
  undoesId: null,
  undoneById: null,
  canUndo: true,
  ...fields,
});

describe('a history entry', () => {
  it('keeps the shape it has on the wire, per kind of use', () => {
    for (const fields of [
      {},
      {
        useKind: 'opening',
        useId: 'souterrain-living-window',
        before: { params: {} },
        after: { params: { sashes: 2 } },
      },
      {
        useKind: 'home',
        useId: 'mock-home',
        before: { params: {}, magneticDeclination: null },
        after: { params: {}, magneticDeclination: { value: 3, source: 'measured' } },
      },
    ]) {
      const wire = entry(fields);
      expect(HistoryEntry.parse(wire)).toEqual(wire);
    }
  });

  it('refuses a create or an import that has a before', () => {
    for (const action of ['create', 'import']) {
      expect(KnownHistoryEntry.safeParse(entry({ action })).success).toBe(false);
      expect(HistoryEntry.safeParse(entry({ action })).success).toBe(false);
      expect(HistoryEntry.safeParse(entry({ action, before: null })).success).toBe(true);
    }
  });

  it('refuses a remove that leaves the use in place', () => {
    expect(HistoryEntry.safeParse(entry({ action: 'remove' })).success).toBe(false);
    const removed = entry({ action: 'remove', after: { ...bed, removed: true } });
    expect(HistoryEntry.safeParse(removed).success).toBe(true);
    expect(HistoryEntry.safeParse(entry({ action: 'remove', after: null })).success).toBe(true);
  });

  it('refuses a state of another kind of use', () => {
    const home = entry({ useKind: 'home', after: { params: {} } });
    expect(HistoryEntry.safeParse(home).success).toBe(false);
  });

  it('shows one this version cannot read, and never as undoable', () => {
    const unreadable = entry({
      useKind: 'future',
      action: 'teleport',
      before: null,
      after: null,
      canUndo: false,
      unreadable: true,
    });
    expect(HistoryEntry.parse(unreadable)).toEqual(unreadable);
    expect(HistoryEntry.safeParse({ ...unreadable, canUndo: true }).success).toBe(false);
  });
});
