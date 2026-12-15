import {
  HistoryEntry,
  LevelId,
  ListHistoryResponse,
  Placement,
  Refused,
  RoomId,
  UndoResponse,
} from '@my-home/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { homeStore } from '../src/db/homes';
import { readHomeFile, seedHomes } from '../src/db/seed';
import { mockHomeFile, testSeedFiles } from './fixtures';
import { clearUserdata, createTestApp, injector } from './helpers';

const home = '/api/homes/mock-home';
const url = `${home}/placements`;
const bed = {
  typeId: 'furniture.bed',
  levelId: LevelId.parse('souterrain'),
  position: { x: -3, z: 2.5 },
};

describe('a placement body and the room, mounting and trash of a placement', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;
  beforeAll(async () => {
    ctx = await createTestApp();
    inject = injector(ctx);
  });
  beforeEach(async () => {
    await clearUserdata(ctx);
    await seedHomes(ctx.database.db, { files: testSeedFiles, replace: true });
  });
  afterAll(() => ctx.app.close());

  const place = async () => Placement.parse((await inject('POST', url, bed)).json());

  it('refuses a roomId: the room is always derived from the position', async () => {
    for (const roomId of ['souterrain-kitchen', 'souterrain-bedroom']) {
      const answer = await inject('POST', url, { ...bed, roomId });
      expect(answer.statusCode, answer.body).toBe(400);
      expect(Refused.parse(answer.json())).toMatchObject({ reason: 'invalid' });
    }
    const placed = await place();
    expect(placed.roomId).toBe('souterrain-bedroom');
    const moved = await inject('PATCH', `${url}/${placed.id}`, {
      version: 1,
      roomId: RoomId.parse('souterrain-kitchen'),
    });
    expect(moved.statusCode).toBe(400);
  });

  it('refuses an elevation under the ceiling when the body is parsed', async () => {
    const lamp = { ...bed, typeId: 'fixture.downlight', mounting: 'ceiling' };
    const answer = await inject('POST', url, { ...lamp, elevation: 1 });
    expect(answer.statusCode, answer.body).toBe(400);
    expect(Refused.parse(answer.json())).toMatchObject({ reason: 'invalid' });
    expect((await inject('POST', url, { ...lamp, elevation: 0 })).statusCode).toBe(201);
    expect((await inject('POST', url, lamp)).statusCode).toBe(201);
  });

  it('gives an undo the room the current layout derives from the restored position', async () => {
    const placed = await place();
    expect(
      (await inject('PATCH', `${url}/${placed.id}`, { version: 1, rotationY: 1 })).statusCode,
    ).toBe(200);
    const model = await readHomeFile(mockHomeFile);
    await homeStore(ctx.database.db).upsert({
      ...model,
      rooms: model.rooms.map((r) =>
        r.id === 'souterrain-bedroom' ? { ...r, id: RoomId.parse('souterrain-sleeping') } : r,
      ),
    });
    const [turn] = ListHistoryResponse.parse(
      (await inject('GET', `${home}/uses/${placed.id}/history`)).json(),
    ).items;
    const answer = await inject('POST', `${home}/uses/${placed.id}/history/${turn?.id}/undo`);
    expect(answer.statusCode, answer.body).toBe(200);
    const undone = UndoResponse.parse(answer.json());
    expect(undone.use.roomIds).toEqual(['souterrain-sleeping']);
    const entry: HistoryEntry = undone.entry;
    expect(
      'unreadable' in entry || entry.useKind !== 'placement' ? null : entry.after?.roomId,
    ).toBe('souterrain-sleeping');
  });

  it('shows the trash as one pair, and none once restored', async () => {
    const placed = await place();
    const removed = Placement.parse(
      (await inject('DELETE', `${url}/${placed.id}?version=1`)).json(),
    );
    expect(removed.trash?.removedAt).toEqual(expect.any(String));
    expect(removed).not.toHaveProperty('removedAt');
    const restored = Placement.parse((await inject('POST', `${url}/${placed.id}/restore`)).json());
    expect(restored.trash).toBeNull();
  });
});
