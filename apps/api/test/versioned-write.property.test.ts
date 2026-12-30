import * as fc from 'fast-check';
import { Conflict, ListHistoryResponse, ListPlacementsResponse, Placement } from '@my-home/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { propertyConfig, propertyTimeout } from '../../../packages/shared/test-fixtures/property';
import { seedHomes } from '../src/db/seed';
import { placementCommands } from '../src/db/userdata-schema';
import { testSeedFiles } from './fixtures';
import { clearUserdata, createTestApp } from './helpers';

const base = '/api/homes/mock-home/placements';
const owner = { 'x-authentik-username': 'the-owner' };
const KEYS = ['5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e11', '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e12'];

interface State {
  rotationY: number;
  removed: boolean;
}

interface Row extends State {
  id: string;
  version: number;
  states: State[];
}

interface Model {
  rows: Row[];
  receipts: Map<string, { body: number; response: unknown }>;
}

type App = Awaited<ReturnType<typeof createTestApp>>;

interface Real {
  app: App['app'];
}

type Answer = Awaited<ReturnType<App['app']['inject']>>;

const bodyOf = (variant: number, reordered: boolean) =>
  reordered
    ? {
        rotationY: variant,
        position: { z: 2.5, x: -3 },
        levelId: 'souterrain',
        typeId: 'furniture.bed',
      }
    : {
        typeId: 'furniture.bed',
        levelId: 'souterrain',
        position: { x: -3, z: 2.5 },
        rotationY: variant,
      };

const pick = (m: Readonly<Model>, at: number) => m.rows[at % m.rows.length];

function refusedWith(answer: Answer, row: Row, conflicts: string[]) {
  expect(answer.statusCode, answer.body).toBe(409);
  expect(Conflict.parse(answer.json())).toMatchObject({ currentVersion: row.version, conflicts });
}

function accepted(answer: Answer, row: Row, next: State) {
  expect(answer.statusCode, answer.body).toBe(200);
  row.version += 1;
  Object.assign(row, next);
  row.states.push({ ...next });
  expect(Placement.parse(answer.json())).toMatchObject({
    version: row.version,
    rotationY: next.rotationY,
  });
}

class Create implements fc.AsyncCommand<Model, Real> {
  constructor(
    readonly key: string | undefined,
    readonly variant: number,
    readonly reordered: boolean,
  ) {}
  check = () => true;
  async run(m: Model, r: Real) {
    const headers = this.key ? { ...owner, 'idempotency-key': this.key } : owner;
    const answer = await r.app.inject({
      method: 'POST',
      url: base,
      headers,
      payload: bodyOf(this.variant, this.reordered),
    });
    const held = this.key === undefined ? undefined : m.receipts.get(this.key);
    if (held && held.body !== this.variant) {
      expect(answer.statusCode, answer.body).toBe(409);
      expect(Conflict.parse(answer.json()).conflicts).toEqual(['command']);
      return;
    }
    if (held) {
      expect(answer.statusCode, answer.body).toBe(200);
      expect(answer.json()).toEqual(held.response);
      return;
    }
    expect(answer.statusCode, answer.body).toBe(201);
    const placed = Placement.parse(answer.json());
    expect(placed.version).toBe(1);
    const state = { rotationY: this.variant, removed: false };
    m.rows.push({ id: placed.id, version: 1, ...state, states: [{ ...state }] });
    if (this.key) m.receipts.set(this.key, { body: this.variant, response: answer.json() });
  }
  toString = () =>
    `create ${this.key?.slice(-2) ?? 'unkeyed'} ${this.variant}${this.reordered ? ' reordered' : ''}`;
}

class Update implements fc.AsyncCommand<Model, Real> {
  constructor(
    readonly at: number,
    readonly offset: number,
    readonly rotationY: number,
  ) {}
  check = (m: Readonly<Model>) => m.rows.length > 0;
  async run(m: Model, r: Real) {
    const row = pick(m, this.at);
    if (!row) return;
    const version = row.version + this.offset;
    const answer = await r.app.inject({
      method: 'PATCH',
      url: `${base}/${row.id}`,
      headers: owner,
      payload: { version, rotationY: this.rotationY },
    });
    if (version < 1) expect(answer.statusCode, answer.body).toBe(400);
    else if (row.removed) refusedWith(answer, row, ['removed']);
    else if (this.offset !== 0) refusedWith(answer, row, ['version']);
    else if (this.rotationY === row.rotationY) {
      expect(answer.statusCode, answer.body).toBe(200);
      expect(Placement.parse(answer.json()).version).toBe(row.version);
    } else accepted(answer, row, { rotationY: this.rotationY, removed: false });
  }
  toString = () =>
    `update #${this.at} at ${this.offset >= 0 ? '+' : ''}${this.offset} to ${this.rotationY}`;
}

class Remove implements fc.AsyncCommand<Model, Real> {
  constructor(
    readonly at: number,
    readonly offset: number,
  ) {}
  check = (m: Readonly<Model>) => m.rows.length > 0;
  async run(m: Model, r: Real) {
    const row = pick(m, this.at);
    if (!row) return;
    const version = row.version + this.offset;
    const answer = await r.app.inject({
      method: 'DELETE',
      url: `${base}/${row.id}?version=${version}`,
      headers: owner,
    });
    if (version < 1) expect(answer.statusCode, answer.body).toBe(400);
    else if (row.removed) refusedWith(answer, row, ['removed']);
    else if (this.offset !== 0) refusedWith(answer, row, ['version']);
    else accepted(answer, row, { rotationY: row.rotationY, removed: true });
  }
  toString = () => `remove #${this.at} at ${this.offset >= 0 ? '+' : ''}${this.offset}`;
}

class Restore implements fc.AsyncCommand<Model, Real> {
  constructor(readonly at: number) {}
  check = (m: Readonly<Model>) => m.rows.length > 0;
  async run(m: Model, r: Real) {
    const row = pick(m, this.at);
    if (!row) return;
    const answer = await r.app.inject({
      method: 'POST',
      url: `${base}/${row.id}/restore`,
      headers: owner,
    });
    if (!row.removed) refusedWith(answer, row, ['removed']);
    else accepted(answer, row, { rotationY: row.rotationY, removed: false });
  }
  toString = () => `restore #${this.at}`;
}

const at = fc.nat(3);
const offset = fc.constantFrom(-1, 0, 0, 1);
const commands = fc.commands(
  [
    fc
      .tuple(fc.option(fc.constantFrom(...KEYS), { nil: undefined }), fc.nat(1), fc.boolean())
      .map(([key, variant, reordered]) => new Create(key, variant, reordered)),
    fc.tuple(at, offset, fc.nat(2)).map(([a, o, r]) => new Update(a, o, r)),
    fc.tuple(at, offset, fc.nat(2)).map(([a, o, r]) => new Update(a, o, r)),
    fc.tuple(at, offset).map(([a, o]) => new Remove(a, o)),
    at.map((a) => new Restore(a)),
  ],
  { maxCommands: 20 },
);

describe('versioned writes and receipts, as a state machine over the placement routes', () => {
  let ctx: App;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(() => ctx.app.close());

  const historyOf = async (id: string) =>
    ListHistoryResponse.parse(
      (
        await ctx.app.inject({ method: 'GET', url: `/api/homes/mock-home/uses/${id}/history` })
      ).json(),
    ).items.reverse();

  it(
    'accepts a write only at the current version, adds one per change, records each in order and replays a key',
    async () => {
      await fc.assert(
        fc.asyncProperty(commands, async (cmds) => {
          await clearUserdata(ctx);
          await ctx.database.db.delete(placementCommands);
          await seedHomes(ctx.database.db, { files: testSeedFiles, replace: true });
          const model: Model = { rows: [], receipts: new Map() };
          await fc.asyncModelRun(() => ({ model, real: { app: ctx.app } }), cmds);

          const listed = ListPlacementsResponse.parse(
            (await ctx.app.inject({ method: 'GET', url: `${base}?include=removed` })).json(),
          ).items;
          expect(listed.map((p) => p.id).sort()).toEqual(model.rows.map((row) => row.id).sort());
          for (const row of model.rows) {
            const now = listed.find((p) => p.id === row.id);
            expect(now).toMatchObject({ version: row.version, rotationY: row.rotationY });
            expect(now?.trash !== null).toBe(row.removed);
            const entries = await historyOf(row.id);
            expect(
              entries.map((e) =>
                'unreadable' in e || e.useKind !== 'placement' || !e.after
                  ? null
                  : { rotationY: e.after.rotationY, removed: e.after.removed },
              ),
            ).toEqual(row.states);
            expect(entries.map((e) => e.before)).toEqual([
              null,
              ...entries.slice(0, -1).map((e) => e.after),
            ]);
          }
        }),
        propertyConfig('pglite'),
      );
    },
    propertyTimeout(15_000),
  );
});
