import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HomeModel, LevelId, PhotoId, RoomId } from './home-model';
import {
  aimOf,
  CreatePhotoMeta,
  CreatePhotoRequestBody,
  PHOTO_REQUEST_MOVES,
  PhotoRequest,
  requestMove,
  ListPhotosQuery,
  resolvePhotoRoom,
  roomAt,
  UpdatePhotoBody,
} from './photos';
import { PhotoPose, poseDirection } from './photo-pose';

const mockHome = HomeModel.parse(
  JSON.parse(
    readFileSync(new URL('../../test-fixtures/mock-home.json', import.meta.url), 'utf8'),
  ) as unknown,
);

describe('pose', () => {
  const direction = (yaw: number, pitch = 0) => {
    const d = poseDirection({ yaw, pitch });
    return [d.x, d.y, d.z].map((v) => Math.round(v * 1000) / 1000 + 0);
  };

  it('yaw 0 looks along -z and turns counter-clockwise seen from above', () => {
    expect(direction(0)).toEqual([0, 0, -1]);
    expect(direction(Math.PI / 2)).toEqual([-1, 0, 0]);
    expect(direction(Math.PI)).toEqual([0, 0, 1]);
    expect(direction(-Math.PI / 2)).toEqual([1, 0, 0]);
  });

  it('positive pitch looks up, and the direction stays a unit vector', () => {
    expect(direction(0, Math.PI / 2)).toEqual([0, 1, 0]);
    expect(direction(0, -Math.PI / 2)).toEqual([0, -1, 0]);
    expect(direction(0, Math.PI / 6)).toEqual([0, 0.5, -0.866]);
    const d = poseDirection({ yaw: 1.1, pitch: -0.4 });
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1);
  });

  it('limits the pitch to straight up or down and the field of view to under 180°', () => {
    const pose = { position: { x: 0, y: 1.6, z: 0 }, yaw: 7, pitch: 0 };
    expect(PhotoPose.safeParse(pose).success).toBe(true);
    expect(PhotoPose.safeParse({ ...pose, fovH: 1.2 }).success).toBe(true);
    for (const bad of [
      { pitch: 1.6 },
      { pitch: -1.6 },
      { fovH: 0 },
      { fovH: Math.PI },
      { yaw: NaN },
    ]) {
      expect(PhotoPose.safeParse({ ...pose, ...bad }).success).toBe(false);
    }
  });
});

describe('room resolution with soft references', () => {
  const bedroom = { id: RoomId.parse('souterrain-bedroom'), name: 'Bedroom' };
  const photo = {
    levelId: LevelId.parse('souterrain'),
    position: { x: -3, z: 2.5 },
    capturedRoomId: bedroom.id,
    capturedRoomName: bedroom.name,
  };

  it('finds the room at a plan point on a level', () => {
    expect(roomAt(mockHome, 'souterrain', { x: -3, z: 2.5 })).toEqual(bedroom);
    expect(roomAt(mockHome, 'souterrain', { x: 3, z: -2 })?.id).toBe('souterrain-kitchen');
    expect(roomAt(mockHome, 'souterrain', { x: 40, z: 40 })).toBeNull();
    expect(roomAt(mockHome, 'no-such-level', { x: -3, z: 2.5 })).toBeNull();
    expect(roomAt(mockHome, null, { x: -3, z: 2.5 })).toBeNull();
  });

  it('resolves a photo against the model it was taken in', () => {
    expect(resolvePhotoRoom(mockHome, photo)).toEqual({
      room: bedroom,
      capturedRoomStatus: 'current',
      levelInModel: true,
    });
  });

  it('reports a renamed room, and a removed one as missing, without failing', () => {
    const renamed = structuredClone(mockHome);
    renamed.rooms.find((r) => r.id === bedroom.id)!.name = 'Guest room';
    expect(resolvePhotoRoom(renamed, photo)).toMatchObject({
      room: { id: bedroom.id, name: 'Guest room' },
      capturedRoomStatus: 'renamed',
    });

    const removed = structuredClone(mockHome);
    removed.rooms = removed.rooms.filter((r) => r.id !== bedroom.id);
    expect(resolvePhotoRoom(removed, photo)).toEqual({
      room: null,
      capturedRoomStatus: 'missing',
      levelInModel: true,
    });
  });

  it('handles photos outdoors, on unknown levels and without a model', () => {
    const outdoors = { ...photo, levelId: null, capturedRoomId: null, capturedRoomName: null };
    expect(resolvePhotoRoom(mockHome, outdoors)).toEqual({
      room: null,
      capturedRoomStatus: 'none',
      levelInModel: false,
    });
    expect(
      resolvePhotoRoom(mockHome, { ...photo, levelId: LevelId.parse('cellar') }),
    ).toMatchObject({
      room: null,
      capturedRoomStatus: 'current',
      levelInModel: false,
    });
    expect(resolvePhotoRoom(undefined, photo)).toEqual({
      room: null,
      capturedRoomStatus: 'missing',
      levelInModel: false,
    });
  });
});

describe('photo request and query schemas', () => {
  it('normalises tags and fills defaults in upload metadata', () => {
    const meta = CreatePhotoMeta.parse({
      pose: { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 },
      tags: [' Wall ', 'wall', 'Window'],
    });
    expect(meta).toMatchObject({ note: '', tags: ['wall', 'window'] });
    expect(CreatePhotoMeta.safeParse({ ...meta, id: 'not-a-uuid' }).success).toBe(false);
    expect(UpdatePhotoBody.parse({})).toEqual({});
    expect(UpdatePhotoBody.safeParse({ id: 'x' }).success).toBe(false);
  });

  it('parses "near" as x,z,radius', () => {
    expect(ListPhotosQuery.parse({ near: '4.5,-6,2' })).toMatchObject({
      near: { x: 4.5, z: -6, radius: 2 },
      limit: 100,
      offset: 0,
    });
    for (const near of ['4.5,-6', '1,2,-3', 'a,b,c', '1, 2, 3']) {
      expect(ListPhotosQuery.safeParse({ near }).success).toBe(false);
    }
  });

  it('needs a room or a position for a request', () => {
    const base = { reason: 'Which side is the door on?', requester: 'agent' };
    expect(CreatePhotoRequestBody.safeParse(base).success).toBe(false);
    expect(
      CreatePhotoRequestBody.safeParse({ ...base, roomId: RoomId.parse('kitchen') }).success,
    ).toBe(true);
    expect(CreatePhotoRequestBody.safeParse({ ...base, position: { x: 1, z: 2 } }).success).toBe(
      true,
    );
  });

  it('takes a yaw or a pitch only from a position', () => {
    const base = { reason: 'Which side is the door on?', roomId: RoomId.parse('kitchen') };
    expect(CreatePhotoRequestBody.safeParse({ ...base, yaw: 1 }).success).toBe(false);
    expect(CreatePhotoRequestBody.safeParse({ ...base, pitch: 0 }).success).toBe(false);
    expect(
      CreatePhotoRequestBody.safeParse({ ...base, position: { x: 1, z: 2 }, yaw: 1 }).success,
    ).toBe(true);
  });
});

describe('the states of a photo request', () => {
  const request = (status: 'open' | 'fulfilled' | 'cancelled', photoIds: string[] = []) => ({
    status,
    photoIds: photoIds.map((id) => PhotoId.parse(id)),
    deletedAt: null,
  });

  it('moves open to fulfilled or cancelled, cancelled to open, and fulfilled to open only without a photo', () => {
    expect(PHOTO_REQUEST_MOVES).toEqual({
      open: ['fulfilled', 'cancelled'],
      cancelled: ['open'],
      fulfilled: ['open'],
    });
    expect(requestMove(request('open'), 'fulfilled')).toBeNull();
    expect(requestMove(request('open'), 'cancelled')).toBeNull();
    expect(requestMove(request('cancelled'), 'open')).toBeNull();
    expect(requestMove(request('fulfilled'), 'open')).toBeNull();
    expect(requestMove(request('fulfilled', ['photo']), 'open')).toContain('stays fulfilled');
    expect(requestMove(request('open', ['photo']), 'fulfilled')).toBeNull();
    expect(requestMove(request('open', ['photo']), 'cancelled')).toBeNull();
    expect(requestMove(request('cancelled', ['photo']), 'open')).toBeNull();
    expect(requestMove(request('cancelled'), 'fulfilled')).toContain('cannot become fulfilled');
    expect(requestMove(request('fulfilled'), 'cancelled')).toContain('cannot become cancelled');
    expect(requestMove(request('open'), 'open')).toContain('cannot become open');
  });

  it('moves nothing while the request is in the trash', () => {
    for (const to of ['open', 'fulfilled', 'cancelled'] as const)
      expect(
        requestMove({ ...request('open'), deletedAt: '2026-03-02T00:00:00.000Z' }, to),
      ).toContain('in the trash');
  });

  it('closes a fulfilled or cancelled request at closedAt, and leaves an open one unclosed', () => {
    const fields = {
      id: 'r',
      homeId: 'mock-home',
      levelId: null,
      roomId: null,
      roomName: null,
      position: null,
      yaw: null,
      pitch: null,
      reason: 'Why?',
      requester: 'agent',
      photoIds: [],
      createdAt: '2026-03-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z',
      deletedAt: null,
      purgeAt: null,
    };
    const closedAt = '2026-03-02T00:00:00.000Z';
    expect(PhotoRequest.safeParse({ ...fields, status: 'open', closedAt: null }).success).toBe(
      true,
    );
    expect(PhotoRequest.safeParse({ ...fields, status: 'open', closedAt }).success).toBe(false);
    expect(PhotoRequest.safeParse({ ...fields, status: 'fulfilled', closedAt }).success).toBe(true);
    expect(PhotoRequest.safeParse({ ...fields, status: 'cancelled', closedAt: null }).success).toBe(
      false,
    );
  });

  it('groups the aim from a position, with the yaw and pitch it has', () => {
    expect(aimOf({ position: null, yaw: 1, pitch: 0 })).toBeNull();
    expect(aimOf({ position: { x: 1, z: 2 }, yaw: null, pitch: null })).toEqual({
      position: { x: 1, z: 2 },
    });
    expect(aimOf({ position: { x: 1, z: 2 }, yaw: 1, pitch: 0 })).toEqual({
      position: { x: 1, z: 2 },
      yaw: 1,
      pitch: 0,
    });
  });
});
