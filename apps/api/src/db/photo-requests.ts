import {
  aimOf,
  type HomeId,
  type PhotoId,
  PhotoRequest,
  type PhotoRequestId,
  PhotoRequestStatus,
  requestMove,
  subjectOf,
} from '@my-home/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { conflict, refused } from '../core/errors';
import { atomically, lockRows } from '../write';
import type { Tx } from './history';
import { photoRequests, photos, type PhotoRequestRow } from './media-schema';
import { subjectResolver } from './subjects';
import type { Db } from './types';

interface Deps {
  purgeAt(deletedAt: Date | null): string | null;
  linkRequestSubject(
    tx: Tx,
    photoId: PhotoId,
    requestId: PhotoRequestId,
    homeId: HomeId,
  ): Promise<void>;
}

const iso = (date: Date | null) => (date ? date.toISOString() : null);

export function photoRequestStates(db: Db, deps: Deps) {
  const photoIdsByRequest = async (
    requests: Pick<PhotoRequestRow, 'id' | 'homeId'>[],
    source: Db | Tx = db,
  ) => {
    const byRequest = new Map<string, PhotoId[]>();
    if (requests.length === 0) return byRequest;
    const homeOf = new Map(requests.map((r) => [r.id, r.homeId]));
    const rows = await source
      .select({ id: photos.id, requestId: photos.requestId, homeId: photos.homeId })
      .from(photos)
      .where(and(inArray(photos.requestId, [...homeOf.keys()]), isNull(photos.deletedAt)))
      .orderBy(asc(photos.takenAt), asc(photos.id));
    for (const { id, requestId, homeId } of rows) {
      if (requestId === null || homeOf.get(requestId) !== homeId) continue;
      byRequest.set(requestId, [...(byRequest.get(requestId) ?? []), id]);
    }
    return byRequest;
  };

  const toRequests = async (rows: PhotoRequestRow[]): Promise<PhotoRequest[]> => {
    const linked = await photoIdsByRequest(rows);
    const resolver = subjectResolver(db);
    const subjects = await Promise.all(
      rows.map(async (row) =>
        row.subjectKind && row.subjectId
          ? ((await resolver.refs(row.homeId, [subjectOf(row.subjectKind, row.subjectId)]))[0] ??
            null)
          : null,
      ),
    );
    return rows.map((row, i) => {
      const status = PhotoRequestStatus.parse(row.status);
      const position = row.x !== null && row.z !== null ? { x: row.x, z: row.z } : null;
      return PhotoRequest.parse({
        id: row.id,
        homeId: row.homeId,
        levelId: row.levelId,
        roomId: row.roomId,
        roomName: row.roomName,
        position,
        yaw: row.yaw,
        pitch: row.pitch,
        aim: aimOf({ position, yaw: row.yaw, pitch: row.pitch }),
        reason: row.reason,
        requester: row.requester,
        subject: subjects[i],
        status,
        photoIds: linked.get(row.id) ?? [],
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        closedAt: status === 'open' ? null : iso(row.closedAt ?? row.updatedAt),
        deletedAt: iso(row.deletedAt),
        purgeAt: deps.purgeAt(row.deletedAt),
      });
    });
  };

  const refuseMove = async (tx: Tx, row: PhotoRequestRow, to: PhotoRequestStatus) => {
    const why = requestMove(
      {
        status: PhotoRequestStatus.parse(row.status),
        deletedAt: iso(row.deletedAt),
        photoIds: (await photoIdsByRequest([row], tx)).get(row.id) ?? [],
      },
      to,
    );
    if (why) throw conflict(`Photo request "${row.id}": ${why}`, { conflicts: ['status'] });
  };

  const setStatus = async (tx: Tx, id: PhotoRequestId, status: PhotoRequestStatus) => {
    const now = new Date();
    const [row] = await tx
      .update(photoRequests)
      .set({ status, closedAt: status === 'open' ? null : now, updatedAt: now })
      .where(eq(photoRequests.id, id))
      .returning();
    return row;
  };

  const lockRequest = async (tx: Tx, id: PhotoRequestId) =>
    (await lockRows(tx, photoRequests, eq(photoRequests.id, id)))[0];

  const shown = async (row: PhotoRequestRow | undefined) =>
    row ? (await toRequests([row]))[0] : undefined;

  return {
    toRequests,

    async move(id: PhotoRequestId, to: PhotoRequestStatus): Promise<PhotoRequest | undefined> {
      const row = await atomically(db, async (tx) => {
        const current = await lockRequest(tx, id);
        if (!current) return undefined;
        await refuseMove(tx, current, to);
        return setStatus(tx, id, to);
      });
      return shown(row);
    },

    async fulfil(id: PhotoRequestId, photoId: PhotoId): Promise<PhotoRequest | undefined> {
      const row = await atomically(db, async (tx) => {
        const [photo] = await lockRows(tx, photos, eq(photos.id, photoId));
        const current = await lockRequest(tx, id);
        if (!current) return undefined;
        await refuseMove(tx, current, 'fulfilled');
        if (photo?.homeId !== current.homeId)
          throw refused('invalid', `Photo "${photoId}" is not a photo of this request's home`);
        if (photo.deletedAt)
          throw refused('invalid', `Photo "${photoId}" is in the trash: restore it first`);
        await tx
          .update(photos)
          .set({ requestId: id, updatedAt: new Date() })
          .where(eq(photos.id, photoId));
        await deps.linkRequestSubject(tx, photoId, id, current.homeId);
        return setStatus(tx, id, 'fulfilled');
      });
      return shown(row);
    },
  };
}
