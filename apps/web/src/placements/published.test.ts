import { afterEach, describe, expect, it, vi } from 'vitest';
import { placementsApi } from '../api';
import { publishedStates } from '../published/states';
import { fakeApi } from '../test/fakeApi';
import { testPlacement } from '../test/fixtures';
import { fakeTime } from '../test/time';
import { PlacementSync, type OpStore } from './sync';

fakeTime();

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-app-save');
});

const memory = (): OpStore => {
  let saved: ReturnType<OpStore['read']> = { ops: [], kept: [] };
  return {
    read: () => structuredClone(saved),
    write: (_, outbox) => void (saved = structuredClone(outbox)),
  };
};

const bed = testPlacement();

function setup() {
  fakeApi({ placements: [bed] });
  const seen: (string | undefined)[] = [];
  const sync = new PlacementSync({
    homeId: 'mock-home',
    api: placementsApi,
    ops: memory(),
    retryMs: 20,
    onChange: () => seen.push(publishedStates().save),
    onSynced: () => {},
  });
  return { sync, seen };
}

describe('the placement sync publishes its state', () => {
  it('saved once opened, saving while a write is out, saved when it is answered', async () => {
    const { sync, seen } = setup();
    const [item] = sync.open([bed]);
    expect(publishedStates().save).toBe('saved');
    sync.edit([{ ...item!, position: { x: -3, z: 2 } }]);
    expect(publishedStates().save).not.toBe('saved');
    await sync.flush();
    expect(seen).toContain('saving');
    expect(publishedStates().save).toBe('saved');
  });

  it('is cleared when the sync closes', () => {
    const { sync } = setup();
    sync.open([bed]);
    sync.close();
    expect(publishedStates().save).toBeUndefined();
  });

  it('is left to a newer sync when an older one closes', () => {
    const older = setup().sync;
    older.open([bed]);
    const newer = setup().sync;
    newer.open([bed]);
    older.close();
    expect(publishedStates().save).toBe('saved');
    newer.close();
    expect(publishedStates().save).toBeUndefined();
  });
});
