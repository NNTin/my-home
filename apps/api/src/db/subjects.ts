import type { HomeId, LevelId, RoomId } from '@my-home/shared';
import {
  subjectTypeName,
  HomeModel,
  modelUses,
  type Subject,
  type SubjectRef,
} from '@my-home/shared';
import { eq, sql } from 'drizzle-orm';
import type { Db } from './types';
import { homes } from './schema';
import { placements } from './userdata-schema';

export interface SubjectUse {
  name: string;
  levelId: LevelId | null;
  roomIds: RoomId[];
  removed: boolean;
}

export function subjectResolver(db: Pick<Db, 'select'>) {
  const cache = new Map<string, Promise<Map<string, SubjectUse>>>();

  const load = async (homeId: HomeId) => {
    const byId = new Map<string, SubjectUse>();
    const [row] = await db
      .select({ model: sql<unknown>`${homes.model}` })
      .from(homes)
      .where(eq(homes.id, homeId));
    const parsed = HomeModel.safeParse(row?.model);
    if (parsed.success) {
      for (const use of modelUses(parsed.data)) {
        byId.set(use.id, {
          name: use.name,
          levelId: use.levelId,
          roomIds: use.roomIds,
          removed: false,
        });
      }
    }
    const placed = await db.select().from(placements).where(eq(placements.homeId, homeId));
    for (const p of placed) {
      if (byId.has(p.id)) continue;
      byId.set(p.id, {
        name: p.name,
        levelId: p.levelId,
        roomIds: p.roomId === null ? [] : [p.roomId],
        removed: p.removedAt !== null,
      });
    }
    return byId;
  };
  const usesOf = (homeId: HomeId) => {
    let uses = cache.get(homeId);
    if (!uses) {
      uses = load(homeId);
      cache.set(homeId, uses);
    }
    return uses;
  };

  return {
    use: async (homeId: HomeId, id: string) => (await usesOf(homeId)).get(id),

    async refs(homeId: HomeId | null, subjects: Subject[]): Promise<SubjectRef[]> {
      const uses =
        homeId !== null && subjects.some((s) => s.kind === 'use')
          ? await usesOf(homeId)
          : new Map<string, SubjectUse>();
      return subjects.map((s) => {
        if (s.kind === 'type') {
          const name = subjectTypeName(s.id);
          return { ...s, name: name ?? null, status: name ? 'current' : 'missing' };
        }
        const use = uses.get(s.id);
        return {
          ...s,
          name: use?.name ?? null,
          status: use && !use.removed ? 'current' : 'missing',
        };
      });
    },
  };
}
export type SubjectResolver = ReturnType<typeof subjectResolver>;
