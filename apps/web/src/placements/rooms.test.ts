import { describe, expect, it } from 'vitest';
import { buildHome } from '../builder/buildHome';
import { defaultVisibility } from '../builder/visibility';
import { mockHome } from '../test/fixtures';
import { focusVisibility, frameFor } from './focus';
import { focusOnRoom, openingSides, roomFloorAt, roomFocus, roomToAddTo } from './rooms';
import { setViewCentre } from './viewCentre';

const scene = buildHome(mockHome);

describe('rooms in the viewer', () => {
  it('finds the room whose floor a click lands on, of the rooms shown', () => {
    const v = defaultVisibility(scene);
    const room = scene.roomFloors.find((r) => r.levelId === 'souterrain')!;
    expect(roomFloorAt(scene, v, [room.labelAt[0], room.y, room.labelAt[2]])?.id).toBe(room.id);
    expect(roomFloorAt(scene, v, [500, room.y, 500])).toBeUndefined();
    expect(roomFloorAt(scene, v, [room.labelAt[0], room.y + 1, room.labelAt[2]])).toBeUndefined();
    const hidden = { ...v, hiddenLevels: ['souterrain'] };
    expect(roomFloorAt(scene, hidden, [room.labelAt[0], room.y, room.labelAt[2]])).toBeUndefined();
  });

  it('frames a room around its floor', () => {
    const room = scene.roomFloors[0]!;
    const focus = roomFocus(room);
    expect(focus.center[1]).toBeGreaterThan(room.y);
    expect(focus.radius).toBeGreaterThanOrEqual(1.5);
  });

  it('focuses a room: its level and apartment shown, the camera on its floor', () => {
    const room = scene.roomFloors.find((r) => r.levelId === 'souterrain')!;
    const hidden = {
      ...defaultVisibility(scene),
      hiddenLevels: ['souterrain'],
      hiddenApartments: room.apartmentId ? [room.apartmentId, 'another'] : ['another'],
    };
    const focused = focusOnRoom(scene, room);
    expect(focused.frame).toEqual(frameFor(scene, { ...roomFocus(room), exterior: false }));
    expect(focused.frame.center).toEqual(roomFocus(room).center);
    const shown = focused.show(hidden);
    expect(shown).toEqual(
      focusVisibility(scene, hidden, {
        levelId: room.levelId,
        ...(room.apartmentId && { apartmentId: room.apartmentId }),
      }),
    );
    expect(shown.hiddenLevels).not.toContain('souterrain');
    expect(shown.hiddenApartments).toEqual(['another']);
  });

  it('names the spaces an opening links', () => {
    const door = scene.openings.find((o) => o.id === 'souterrain-living-door')!;
    const sides = openingSides(scene, door);
    expect(sides).toHaveLength(2);
    expect(sides).toContain('Living room');
  });

  it('adds furniture to the room asked for, else the selected one, else the one in view', () => {
    const floors = scene.roomFloors.filter((r) => r.levelId === 'souterrain');
    const [first, second, third] = floors;
    if (!first || !second || !third) throw new Error('the level needs three rooms');
    const rooms = floors.map(({ roomId }) => ({ id: roomId }));
    const over = (room: typeof first): [number, number, number] => [
      room.labelAt[0],
      room.y,
      room.labelAt[2],
    ];
    const pick = (asked: (string | undefined)[], centre?: [number, number, number]) =>
      roomToAddTo(scene, 'souterrain', rooms, asked, centre);
    expect(pick([second.roomId, third.id], over(first))).toBe(second.roomId);
    expect(pick([undefined, third.id], over(second))).toBe(third.roomId);
    expect(pick(['elsewhere', undefined], over(second))).toBe(second.roomId);
    expect(pick([], [500, 0, 500])).toBe(first.roomId);
    expect(roomToAddTo(scene, 'upper', rooms, [], over(second))).toBe(first.roomId);
    expect(roomToAddTo(scene, 'souterrain', [], [second.roomId], over(second))).toBeUndefined();
    setViewCentre(over(third));
    expect(roomToAddTo(scene, 'souterrain', rooms, [])).toBe(third.roomId);
    setViewCentre(undefined);
    expect(roomToAddTo(scene, 'souterrain', rooms, [])).toBe(first.roomId);
  });
});
