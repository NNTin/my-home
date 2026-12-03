import { Photo, PhotoPoseHistoryResponse, UndoPhotoPoseResponse } from '@my-home/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedHomes } from '../src/db/seed';
import { testSeedFiles } from './fixtures';
import { clearMedia, createTestApp, testImage, uploadPayload } from './helpers';

const id = '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e11';
const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const pose = { position: { x: -3, y: 1.5, z: 2.5 }, yaw: 0.5, pitch: -0.1, fovH: 1.2 };
const xr = {
  sessionId: '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e12',
  alignmentId: '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e13',
  referenceSpace: 'local-floor',
  homeFromXr: identity,
  xrFromCamera: identity,
  viewQuaternion: [0, 0, 0, 1],
  projectionMatrix: identity,
  frameTimeMs: 1234.5,
  performanceTimeOriginMs: 1_796_000_000_000,
  sensorExposureTimestampNs: null,
  emulatedPosition: false,
  cameraWidthPx: 1920,
  cameraHeightPx: 1080,
  imageFromCameraPixels: [1, 0, 0, 0, 1, 0, 0, 0, 1],
};
const capture = (overrides: object = {}) => ({
  version: 1,
  source: 'webxr-camera',
  captureId: id,
  takenAt: '2026-12-03T10:00:00.000Z',
  imageWidthPx: 1920,
  imageHeightPx: 1080,
  poseSource: 'xr-frame',
  homeRevision: 'ab'.repeat(32),
  xr,
  ...overrides,
});
const native = { source: 'android-camerax', poseSource: 'manual', xr: undefined };

describe("a photo's roll, projection and provenance", () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(async () => {
    await clearMedia(ctx);
    await seedHomes(ctx.database.db, { files: testSeedFiles });
  });
  afterAll(() => ctx.app.close());

  const upload = async (meta: object) => {
    const body = await uploadPayload({ levelId: 'souterrain', pose, ...meta }, await testImage());
    return ctx.app.inject({
      method: 'POST',
      url: '/api/homes/mock-home/photos',
      payload: body.payload,
      headers: body.headers,
    });
  };
  const patch = (body: object) =>
    ctx.app.inject({ method: 'PATCH', url: `/api/photos/${id}`, payload: body });
  const photo = async () =>
    Photo.parse((await ctx.app.inject({ method: 'GET', url: `/api/photos/${id}` })).json());
  const history = async () =>
    PhotoPoseHistoryResponse.parse(
      (await ctx.app.inject({ method: 'GET', url: `/api/photos/${id}/pose-history` })).json(),
    ).items;

  it('has no roll, the symmetric projection and no provenance unless it was given them', async () => {
    const res = await upload({ id });
    expect(res.statusCode, res.body).toBe(201);
    expect(Photo.parse(res.json())).toMatchObject({
      poseRoll: 0,
      poseProjectionMode: 'symmetric',
      capture: null,
    });
  });

  it('keeps the roll and the provenance of an XR frame, and uses its captured projection', async () => {
    const res = await upload({ id, poseRoll: 0.25, capture: capture() });
    expect(res.statusCode, res.body).toBe(201);
    const stored = await photo();
    expect(stored.poseRoll).toBe(0.25);
    expect(stored.poseProjectionMode).toBe('capture');
    expect(stored.capture).toMatchObject({ source: 'webxr-camera', captureId: id, xr });
    expect(stored.pose).toEqual(pose);
  });

  it('keeps the provenance of a native still, which has no XR evidence', async () => {
    const res = await upload({ id, capture: capture(native) });
    expect(res.statusCode, res.body).toBe(201);
    expect((await photo()).poseProjectionMode).toBe('symmetric');
  });

  it('refuses provenance that contradicts itself or the upload', async () => {
    for (const [name, meta] of Object.entries({
      'a native still with XR evidence': { id, capture: capture({ source: 'android-camerax' }) },
      'an XR frame without evidence': { id, capture: capture({ xr: undefined }) },
      'a manual pose with XR evidence': { id, capture: capture({ poseSource: 'manual' }) },
      'another capture id': { id, capture: capture({ captureId: xr.sessionId }) },
      'a captured projection without evidence': {
        id,
        poseProjectionMode: 'capture',
        capture: capture(native),
      },
      'a captured projection without provenance': { id, poseProjectionMode: 'capture' },
      'an emulated position': { id, capture: capture({ xr: { ...xr, emulatedPosition: true } }) },
      'a matrix of the wrong length': {
        id,
        capture: capture({ xr: { ...xr, projectionMatrix: [1, 0, 0] } }),
      },
      'a quaternion that is no rotation': {
        id,
        capture: capture({ xr: { ...xr, viewQuaternion: [1, 1, 1, 1] } }),
      },
      'a sensor timestamp it cannot have': {
        id,
        capture: capture({ xr: { ...xr, sensorExposureTimestampNs: '123' } }),
      },
      'a roll beyond a half turn': { id, poseRoll: 4 },
    })) {
      expect((await upload(meta)).statusCode, name).toBe(400);
    }
  });

  it('records a roll-only correction in the pose history, and undoes it', async () => {
    await upload({ id });
    expect((await patch({ poseRoll: 0.3, poseReason: 'horizon' })).statusCode).toBe(200);
    expect((await photo()).poseRoll).toBe(0.3);
    const [change] = await history();
    expect(change).toMatchObject({ rollBefore: 0, rollAfter: 0.3, before: pose, after: pose });
    const undone = await ctx.app.inject({
      method: 'POST',
      url: `/api/photos/${id}/pose-history/${change!.id}/undo`,
    });
    expect(undone.statusCode, undone.body).toBe(200);
    expect(UndoPhotoPoseResponse.parse(undone.json()).photo.poseRoll).toBe(0);
    expect(await history()).toHaveLength(2);
  });

  it('switches to the symmetric projection on a manual field-of-view correction, and back on request', async () => {
    await upload({ id, capture: capture() });
    await patch({ pose: { ...pose, fovH: 1.0 } });
    expect((await photo()).poseProjectionMode).toBe('symmetric');
    const [change] = await history();
    expect(change).toMatchObject({ projectionBefore: 'capture', projectionAfter: 'symmetric' });
    expect((await patch({ poseProjectionMode: 'capture' })).statusCode).toBe(200);
    expect((await photo()).poseProjectionMode).toBe('capture');
    expect((await photo()).capture).toMatchObject({ xr });
  });

  it('refuses the captured projection for a photo that has none', async () => {
    await upload({ id });
    expect((await patch({ poseProjectionMode: 'capture' })).statusCode).toBe(400);
    expect(await history()).toHaveLength(0);
  });

  it('keeps the roll when it undoes a change an older api wrote', async () => {
    await upload({ id, poseRoll: 0.2 });
    await patch({ pose: { ...pose, yaw: 1 } });
    const [change] = await history();
    await ctx.database.db.execute(
      sql`update media.photo_pose_changes set roll_before = null, roll_after = null,
          projection_before = null, projection_after = null where id = ${change!.id}`,
    );
    await ctx.database.db.execute(sql`update media.photos set pose_roll = 0.4 where id = ${id}`);
    expect((await history())[0]).toMatchObject({
      rollBefore: null,
      rollAfter: null,
      canUndo: true,
    });
    const undone = await ctx.app.inject({
      method: 'POST',
      url: `/api/photos/${id}/pose-history/${change!.id}/undo`,
    });
    expect(undone.statusCode, undone.body).toBe(200);
    const after = await photo();
    expect(after.pose.yaw).toBe(pose.yaw);
    expect(after.poseRoll).toBe(0.4);
  });

  it('answers a row written by an older api with the defaults', async () => {
    await upload({ id, poseRoll: 0.2, capture: capture() });
    await ctx.database.db.execute(
      sql`update media.photos set pose_roll = default, pose_projection_mode = default, capture = null where id = ${id}`,
    );
    expect(await photo()).toMatchObject({
      poseRoll: 0,
      poseProjectionMode: 'symmetric',
      capture: null,
    });
  });
});
