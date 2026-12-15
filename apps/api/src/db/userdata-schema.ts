import {
  Actor,
  ActorSource,
  Bearing,
  HistoryAction,
  HomeId,
  LevelId,
  ParamValues,
  PlacementId,
  PlacementMounting,
  RoomId,
  SubjectKind,
  TypeId,
  UseKind,
  StoredUseState,
} from '@my-home/shared';
import { PlacementCommandReceipt } from '@my-home/shared/android';
import {
  bigint,
  doublePrecision,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { columnsOf } from './columns';

export const USERDATA_SCHEMA = 'userdata';
export const userdata = pgSchema(USERDATA_SCHEMA);

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

const commandColumns = columnsOf('userdata.placement_commands');

export const placementCommands = userdata.table(
  'placement_commands',
  {
    principalId: text('principal_id').notNull(),
    key: text('key').notNull(),
    requestHash: text('request_hash').notNull(),
    result: commandColumns.jsonbOf('result', PlacementCommandReceipt),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.principalId, t.key] })],
);

const placementColumns = columnsOf('userdata.placements');

export const placements = userdata.table(
  'placements',
  {
    homeId: placementColumns.textOf('home_id', HomeId).notNull(),
    id: placementColumns.textOf('id', PlacementId).notNull(),
    typeId: placementColumns.textOf('type_id', TypeId).notNull(),
    name: text('name').notNull(),
    levelId: placementColumns.textOf('level_id', LevelId).notNull(),
    roomId: placementColumns.textOf('room_id', RoomId),
    x: doublePrecision('x').notNull(),
    z: doublePrecision('z').notNull(),
    rotationY: doublePrecision('rotation_y').notNull(),
    mounting: placementColumns.textOf('mounting', PlacementMounting).notNull().default('floor'),
    elevation: doublePrecision('elevation').notNull().default(0),
    params: placementColumns.jsonbOf('params', ParamValues).notNull().default({}),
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

const overrideColumns = columnsOf('userdata.opening_overrides');

export const openingOverrides = userdata.table(
  'opening_overrides',
  {
    homeId: overrideColumns.textOf('home_id', HomeId).notNull(),
    useId: text('use_id').notNull(),
    typeId: overrideColumns.textOf('type_id', TypeId).notNull(),
    params: overrideColumns.jsonbOf('params', ParamValues).notNull().default({}),
    version: integer('version').notNull().default(1),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.homeId, t.useId] })],
);
export type OpeningOverrideRow = typeof openingOverrides.$inferSelect;

const historyColumns = columnsOf('userdata.history');

export const history = userdata.table(
  'history',
  {
    id: text('id').primaryKey(),
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity(),
    homeId: historyColumns.textOf('home_id', HomeId).notNull(),
    useId: text('use_id').notNull(),
    useKind: historyColumns.textOf('use_kind', UseKind).notNull(),
    action: historyColumns.textOf('action', HistoryAction).notNull(),
    actor: historyColumns.textOf('actor', Actor).notNull(),
    actorSource: historyColumns.textOf('actor_source', ActorSource).notNull(),
    actorName: text('actor_name'),
    at: timestamptz('at').notNull().defaultNow(),
    before: historyColumns.jsonbOf('before', StoredUseState),
    after: historyColumns.jsonbOf('after', StoredUseState),
    undoesId: text('undoes_id'),
  },
  (t) => [
    index('history_use_idx').on(t.homeId, t.useId, t.seq.desc()),
    uniqueIndex('history_undoes_idx').on(t.undoesId).where(isNotNull(t.undoesId)),
  ],
);
export type HistoryRow = typeof history.$inferSelect;

const issuedColumns = columnsOf('userdata.issued_ids');

export const issuedIds = userdata.table(
  'issued_ids',
  {
    homeId: issuedColumns.textOf('home_id', HomeId).notNull(),
    id: text('id').notNull(),
    issuedAt: timestamptz('issued_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.homeId, t.id] })],
);

const noteColumns = columnsOf('userdata.notes');

export const notes = userdata.table(
  'notes',
  {
    id: text('id').primaryKey(),
    homeId: noteColumns.textOf('home_id', HomeId),
    subjectKind: noteColumns.textOf('subject_kind', SubjectKind).notNull(),
    subjectId: text('subject_id').notNull(),
    body: text('body').notNull(),
    createdBy: noteColumns.textOf('created_by', Actor).notNull(),
    updatedBy: noteColumns.textOf('updated_by', Actor).notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    updatedAt: timestamptz('updated_at').notNull().defaultNow(),
    deletedAt: timestamptz('deleted_at'),
  },
  (t) => [index('notes_subject_idx').on(t.subjectKind, t.subjectId).where(isNull(t.deletedAt))],
);
export type NoteRow = typeof notes.$inferSelect;

const settingsColumns = columnsOf('userdata.home_settings');

export const homeSettings = userdata.table('home_settings', {
  homeId: settingsColumns.textOf('home_id', HomeId).primaryKey(),
  magneticDeclination: settingsColumns.jsonbOf('magnetic_declination', Bearing),
  version: integer('version').notNull().default(1),
  updatedAt: timestamptz('updated_at').notNull().defaultNow(),
});
export type HomeSettingsRow = typeof homeSettings.$inferSelect;

const importColumns = columnsOf('userdata.imports');

export const imports = userdata.table(
  'imports',
  {
    homeId: importColumns.textOf('home_id', HomeId).notNull(),
    source: text('source').notNull(),
    at: timestamptz('at').notNull().defaultNow(),
    detail: importColumns
      .jsonbOf('detail', z.record(z.string(), z.unknown()))
      .notNull()
      .default({}),
  },
  (t) => [primaryKey({ columns: [t.homeId, t.source] })],
);
export type ImportRow = typeof imports.$inferSelect;
