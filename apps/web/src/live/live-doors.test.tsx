import type { DoorSwing } from '@my-home/shared';
import type { LiveDoor } from '@my-home/shared/live';
import { render } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { applyLiveMessage } from '../live-feed/feed';
import { doorText, LiveDoorList, MapDoors } from './live-doors';

const door = (openingId: string, angle: number): LiveDoor => ({
  openingId,
  angle,
  confidence: 0.8,
  observedAt: '2026-12-16T10:00:00.000Z',
});

afterEach(() => {
  act(() => applyLiveMessage({ type: 'snapshot', entities: [] }));
});

describe('a live door on the map and in words', () => {
  it('says how far it is open and when it was seen', () => {
    const now = Date.parse('2026-12-16T10:05:00.000Z');
    expect(doorText(door('a', 0.4), now)).toBe('Closed, seen 5 min ago');
    expect(doorText(door('a', 29.6), now)).toBe('Open 30°, seen 5 min ago');
  });

  it('draws its leaf on the floor plan at the live angle, on its own level only', () => {
    const swing: DoorSwing = {
      openingId: 'door-a',
      levelId: 'souterrain',
      pivot: [1, 2],
      closed: [1, 0],
      opened: [0, 1],
      width: 0.8,
      thickness: 0.12,
      bottom: 0,
      top: 2,
    };
    act(() =>
      applyLiveMessage({
        type: 'snapshot',
        entities: [],
        doors: [door('door-a', 90), door('door-b', 30)],
      }),
    );
    const { container, rerender } = render(
      <svg>
        <MapDoors levelId="souterrain" swings={[swing]} metre={0.1} />
      </svg>,
    );
    const [line, ...more] = [...container.querySelectorAll('line')];
    expect(more).toEqual([]);
    expect([line?.getAttribute('x2'), line?.getAttribute('y2')].map(Number)).toEqual([
      expect.closeTo(1),
      expect.closeTo(2.8),
    ]);
    rerender(
      <svg>
        <MapDoors levelId="ground" swings={[swing]} metre={0.1} />
      </svg>,
    );
    expect(container.querySelectorAll('line')).toHaveLength(0);
  });

  it('lists the doors for assistive technology', () => {
    act(() => applyLiveMessage({ type: 'snapshot', entities: [], doors: [door('door-a', 60)] }));
    const { getByTestId } = render(<LiveDoorList />);
    expect(getByTestId('live-doors').querySelector('li')?.dataset).toMatchObject({
      opening: 'door-a',
      angle: '60.0',
    });
  });
});
