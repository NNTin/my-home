import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Figure } from './figure';
import { useKeptWalk } from './useKeptWalk';
import { loadLocateStart, loadWalkSession } from './walkSession';

const start: Figure = { x: 1, y: 0, z: 2, yaw: 0, pitch: 0, levelId: 'souterrain' };
const walked: Figure = { ...start, x: 4, z: -3, yaw: 1.2 };

const kept = (figure: Figure, place: string) => ({
  homeId: 'mock-home',
  view: 'first' as const,
  mode: 'manual' as const,
  figure,
  figureRef: { current: figure },
  place,
  draft: undefined,
});

describe('useKeptWalk', () => {
  afterEach(() => sessionStorage.clear());

  it('keeps the figure as the locate start as it moves, without the page being hidden', () => {
    const { rerender, unmount } = renderHook((props) => useKeptWalk(props), {
      initialProps: kept(start, 'Kitchen · Souterrain'),
    });
    expect(loadLocateStart()).toMatchObject({ figure: start, place: 'Kitchen · Souterrain' });

    rerender(kept(walked, 'Living room · Souterrain'));
    expect(loadLocateStart()).toMatchObject({ figure: walked, place: 'Living room · Souterrain' });

    unmount();
    expect(loadWalkSession('mock-home')).toBeUndefined();
    expect(loadLocateStart()).toMatchObject({ figure: walked, place: 'Living room · Souterrain' });
  });
});
