import type { Bearing, HomeId, ParamValues, PlacementMounting, UseState } from '@my-home/shared';
import {
  bigint,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { isNotNull, isNull } from 'drizzle-orm';

export const USERDATA_SCHEMA = 'userdata';
export const userdata = pgSchema(USERDATA_SCHEMA);

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const placementCommands = userdata.table(
  'placement_commands',
  {
    principalId: text('principal_id').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    result: jsonb('result'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.principalId, t.key] })],
);

export const placements = userdata.table(
  'placements',
  {
    homeId: text('home_id').$type<HomeId>().notNull(),
    id: text('id').notNull(),
    typeId: text('type_id').notNull(),
    name: text('name').notNull(),
    levelId: text('level_id').notNull(),
    roomId: text('room_id'),
    x: doublePrecision('x').notNull(),
    z: doublePrecision('z').notNull(),
    rotationY: doublePrecision('rotation_y').notNull(),
    mounting: text('mounting').$type<PlacementMounting>().notNull().default('floor'),
    elevation: doublePrecision('elevation').notNull().default(0),
    params: jsonb('params').$type<ParamValues>().notNull().default({}),
    version: integer('version').notNull().default(1),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    removedAt: timestamptz('removed_at'),
  },
  (t) => [
    primaryKey({ columns: [t.homeId, t.id] }),
    index('placements_home_active_idx').on(t.homeId).where(isNull(t.removedAt)),
    index('placements_type_idx').on(t.typeId),
  ],
);
export type PlacementRow = typeof placements.$inferSelect;

export const openingOverrides = userdata.table(
  'opening_overrides',
  {
    homeId: text('home_id').$type<HomeId>().notNull(),
    useId: text('use_id').notNull(),
    typeId: text('type_id').notNull(),
    params: jsonb('params').$type<ParamValues>().notNull().default({}),
    version: integer('version').notNull().default(1),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.homeId, t.useId] })],
);
export type OpeningOverrideRow = typeof openingOverrides.$inferSelect;

export const history = userdata.table(
  'history',
  {
    id: text('id').primaryKey(),
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity(),
    homeId: text('home_id').$type<HomeId>().notNull(),
    useId: text('use_id').notNull(),
    useKind: text('use_kind').notNull(),
    action: text('action').notNull(),
    actor: text('actor').notNull(),
    actorSource: text('actor_source').notNull(),
    actorName: text('actor_name'),
    at: timestamptz('at').notNull().defaultNow(),
    before: jsonb('before').$type<UseState | null>(),
    after: jsonb('after').$type<UseState | null>(),
    undoesId: text('undoes_id'),
  },
  (t) => [
    index('history_use_idx').on(t.homeId, t.useId, t.seq.desc()),
    uniqueIndex('history_undoes_idx').on(t.undoesId).where(isNotNull(t.undoesId)),
  ],
);
export type HistoryRow = typeof history.$inferSelect;

export const issuedIds = userdata.table(
  'issued_ids',
  {
    homeId: text('home_id').$type<HomeId>().notNull(),
    id: text('id').notNull(),
    issuedAt: timestamptz('issued_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.homeId, t.id] })],
);

export const notes = userdata.table(
  'notes',
  {
    id: text('id').primaryKey(),
    homeId: text('home_id').$type<HomeId>(),
    subjectKind: text('subject_kind').notNull(),
    subjectId: text('subject_id').notNull(),
    body: text('body').notNull(),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    deletedAt: timestamptz('deleted_at'),
  },
  (t) => [index('notes_subject_idx').on(t.subjectKind, t.subjectId).where(isNull(t.deletedAt))],
);
export type NoteRow = typeof notes.$inferSelect;

export const homeSettings = userdata.table('home_settings', {
  homeId: text('home_id').$type<HomeId>().primaryKey(),
  magneticDeclination: jsonb('magnetic_declination').$type<Bearing | null>(),
  version: integer('version').notNull().default(1),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});
export type HomeSettingsRow = typeof homeSettings.$inferSelect;

export const imports = userdata.table(
  'imports',
  {
    homeId: text('home_id').$type<HomeId>().notNull(),
    source: text('source').notNull(),
    at: timestamptz('at').notNull().defaultNow(),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [primaryKey({ columns: [t.homeId, t.source] })],
);
export type ImportRow = typeof imports.$inferSelect;
