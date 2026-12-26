import { ListOpeningOverridesResponse } from '@my-home/shared';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openingOverridesApi, type OpeningOverridesApi } from '../api';
import { shellItems } from '../builder/drawList';
import { knownOverrides, useOpeningOverrides } from '../placements/useOpeningOverrides';
import { sceneSteps } from '../loading/sceneSteps';
import { firstOverrides, firstPlacements, keepFirstLoad } from '../placements/firstLoad';
import { mockHome, testPlacement } from '../test/fixtures';
import { batches } from './batches';
import { prepareScene, TURN_MS } from './prepare';
import { houseOf, keepPrepared, shellOf } from './prepared';

const overrides = knownOverrides([]);
const removed = testPlacement({
  id: 'removed',
  trash: { removedAt: '2026-01-02T00:00:00.000Z', purgeAt: '2026-12-31T10:00:00.000Z' },
});
const placements = { items: [testPlacement(), testPlacement({ id: 'second' }), removed] };
const runs = () => {
  const steps = sceneSteps();
  return { house: steps.house?.runs ?? 0, shell: steps.shell?.runs ?? 0 };
};
const options = { planColours: false, ended: () => false, pause: () => Promise.resolve() };

beforeEach(() => performance.clearMeasures());
afterEach(() => {
  keepPrepared(undefined);
  keepFirstLoad(undefined);
});

describe('the scene prepared before the viewer mounts', () => {
  it('builds the house once: the first render takes it and its shell, and builds neither', async () => {
    await prepareScene(mockHome, overrides, placements, options);
    const built = runs();
    expect(built.house).toBe(1);
    expect(built.shell).toBeGreaterThan(1);
    expect(sceneSteps().furniture?.runs).toBe(2);
    const scene = houseOf(mockHome, overrides.map);
    expect(houseOf(mockHome, overrides.map)).toBe(scene);
    const shell = shellOf(scene, false);
    expect(runs()).toEqual(built);
    expect(shell.map((b) => b.key)).toEqual(batches(shellItems(scene)).map((b) => b.key));
    expect(shell.reduce((n, b) => n + b.triangles, 0)).toBe(
      batches(shellItems(scene)).reduce((n, b) => n + b.triangles, 0),
    );
  });

  it('gives its shell away once, so a second mount owns its own geometry', async () => {
    await prepareScene(mockHome, overrides, placements, options);
    const scene = houseOf(mockHome, overrides.map);
    const first = shellOf(scene, false);
    const before = runs().shell;
    const second = shellOf(scene, false);
    expect(runs().shell).toBe(before + 1);
    expect(second[0]?.geometry).not.toBe(first[0]?.geometry);
  });

  it('builds anew for other overrides, another home or other plan colours', async () => {
    await prepareScene(mockHome, overrides, placements, options);
    const scene = houseOf(mockHome, overrides.map);
    const before = runs();
    expect(houseOf(mockHome, new Map())).not.toBe(scene);
    expect(houseOf(structuredClone(mockHome), overrides.map)).not.toBe(scene);
    expect(runs().house).toBe(before.house + 2);
    shellOf(scene, true);
    expect(runs().shell).toBe(before.shell + 1);
  });

  it('hands the overrides and, once, the placements to the hooks of that home', async () => {
    await prepareScene(mockHome, overrides, placements, options);
    expect(firstOverrides(mockHome.id)).toBe(overrides);
    expect(firstOverrides('another-home')).toBeUndefined();
    expect(firstPlacements('another-home')).toBeUndefined();
    await expect(firstPlacements(mockHome.id)).resolves.toBe(placements);
    expect(firstPlacements(mockHome.id)).toBeUndefined();
  });

  it('prepares nothing without the overrides, and the viewer builds as it renders', async () => {
    await prepareScene(mockHome, undefined, placements, options);
    expect(runs()).toEqual({ house: 0, shell: 0 });
    expect(firstOverrides(mockHome.id)).toBeUndefined();
    houseOf(mockHome, new Map());
    expect(runs().house).toBe(1);
  });

  it('gives the main thread back after a turn of work, and stops when the load has ended', async () => {
    let time = 0;
    const pause = vi.fn(() => Promise.resolve());
    const now = () => (time += TURN_MS);
    await prepareScene(mockHome, overrides, placements, { ...options, pause, now });
    const steps = sceneSteps();
    const turns = (steps.furniture?.runs ?? 0) + (steps.shell?.runs ?? 0);
    expect(pause).toHaveBeenCalledTimes(turns + 2);

    performance.clearMeasures();
    pause.mockClear();
    let ended = false;
    const stop = vi.fn(() => {
      ended = true;
      return Promise.resolve();
    });
    await prepareScene(mockHome, overrides, placements, {
      ...options,
      pause: stop,
      ended: () => ended,
    });
    expect(stop).toHaveBeenCalledOnce();
    expect(runs()).toEqual({ house: 0, shell: 0 });
  });

  it('works in one turn while a turn has time left', async () => {
    const pause = vi.fn(() => Promise.resolve());
    await prepareScene(mockHome, overrides, placements, { ...options, pause, now: () => 0 });
    expect(pause).toHaveBeenCalledTimes(2);
  });
});

describe('the opening overrides of a prepared home', () => {
  const api = (items: ListOpeningOverridesResponse['items']): OpeningOverridesApi => ({
    ...openingOverridesApi,
    list: vi.fn(() => Promise.resolve({ items })),
  });

  it('are there at the first render, and asked for again only when the tab comes back', async () => {
    await prepareScene(mockHome, overrides, placements, options);
    const client = api(
      ListOpeningOverridesResponse.parse({
        items: [
          {
            homeId: mockHome.id,
            useId: 'door-1',
            typeId: 'door.interior',
            params: { width: 0.9 },
            version: 1,
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      }).items,
    );
    const { result, rerender } = renderHook(
      ({ visible }) => useOpeningOverrides(mockHome.id, visible, client),
      { initialProps: { visible: 0 } },
    );
    expect(result.current).toBe(overrides.map);
    await act(() => Promise.resolve());
    expect(client.list).not.toHaveBeenCalled();
    rerender({ visible: 1 });
    await waitFor(() => expect(result.current.get('door-1')).toEqual({ width: 0.9 }));
    expect(client.list).toHaveBeenCalledOnce();
  });

  it('are asked for by a home that was not prepared', async () => {
    const client = api([]);
    renderHook(() => useOpeningOverrides(mockHome.id, 0, client));
    await waitFor(() => expect(client.list).toHaveBeenCalledOnce());
  });
});
