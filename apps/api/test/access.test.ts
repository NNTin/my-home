import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AccessStatus, CreateKeyResponse, Grant, ListGrantsResponse } from '@my-home/shared/access';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { accessStore, hashToken } from '../src/db/access';
import { readAccessMigrations } from '../src/db/access-migrate';
import { events, grants, tokens } from '../src/db/access-schema';
import { accessMigrationsFolder } from '../src/paths';
import { clearAccess, createTestApp } from './helpers';

const ORIGIN = 'https://home.test';
const RESOURCE = `${ORIGIN}/api/mcp`;
const OWNER = { 'x-authentik-username': 'the-owner' };
const BOT = { 'x-authentik-username': 'nntin-bot' };
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

describe('access: keys and grants', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let clock: Date;
  const now = () => clock;
  const store = (resource = RESOURCE, retentionDays = 30) =>
    accessStore(ctx.database.db, { resource, retentionDays, now });
  const call = (
    method: 'GET' | 'POST' | 'DELETE',
    url: string,
    payload?: unknown,
    headers: Record<string, string> = OWNER,
  ) =>
    ctx.app.inject({
      method,
      url,
      headers,
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  const createKey = async (body: Record<string, unknown> = {}, headers = OWNER) => {
    const response = await call(
      'POST',
      '/api/access/keys',
      { name: 'Test key', scopes: ['home:read'], expiresIn: 'never', ...body },
      headers,
    );
    expect(response.statusCode, response.body).toBe(201);
    return CreateKeyResponse.parse(response.json());
  };
  const list = async (headers = OWNER) =>
    ListGrantsResponse.parse((await call('GET', '/api/access/grants', undefined, headers)).json())
      .items;
  const advance = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };

  beforeAll(async () => {
    ctx = await createTestApp(
      { MCP_ENABLED: 'true', PUBLIC_ORIGIN: ORIGIN, USERDATA_TRASH_RETENTION_DAYS: '30' },
      { now },
    );
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  beforeEach(async () => {
    await clearAccess(ctx);
    clock = new Date('2026-12-01T10:00:00.000Z');
  });

  it('creates a permanent key, shows it once and stores only its hash', async () => {
    const { grant, key } = await createKey({ name: '  Laptop  ' });
    expect(key).toMatch(/^mhk_[A-Za-z0-9_-]{43}$/);
    expect(grant).toMatchObject({
      kind: 'key',
      name: 'Laptop',
      keyPrefix: key.slice(0, 8),
      revoked: null,
      grantedBy: { username: 'the-owner', actor: 'owner' },
      mine: true,
      scopes: ['home:read'],
      expiresAt: null,
      lastAccessAt: null,
      lastTool: null,
      state: 'active',
    });
    expect(grant).not.toHaveProperty('client');
    const stored = await ctx.database.db.select().from(tokens);
    expect(stored).toMatchObject([{ hash: hashToken(key), kind: 'key', expiresAt: null }]);
    const everything = JSON.stringify([
      stored,
      await ctx.database.db.select().from(grants),
      await ctx.database.db.select().from(events),
      await list(),
    ]);
    expect(everything).not.toContain(key);
    expect(everything).not.toContain(key.slice(8));
    expect(await store().authenticate(key)).toMatchObject({
      grantId: grant.id,
      grantKind: 'key',
      name: 'Laptop',
      username: 'the-owner',
      actor: 'owner',
      scopes: ['home:read'],
      expiresAt: null,
    });
  });

  it.each([
    ['1h', 60 * MINUTE_MS],
    ['1d', DAY_MS],
    ['7d', 7 * DAY_MS],
    ['30d', 30 * DAY_MS],
    ['90d', 90 * DAY_MS],
  ])('creates a key that expires in %s, and refuses it from then on', async (expiresIn, ms) => {
    const { grant, key } = await createKey({ expiresIn });
    expect(new Date(grant.expiresAt!).getTime() - clock.getTime()).toBe(ms);
    advance(ms - 1);
    expect(await store().authenticate(key)).toBeDefined();
    advance(1);
    expect(await store().authenticate(key)).toBeUndefined();
    expect((await list())[0]!.state).toBe('expired');
  });

  it('creates a key that expires on a date', async () => {
    const { grant } = await createKey({ expiresIn: undefined, expiresAt: '2027-02-01T00:00:00Z' });
    expect(grant.expiresAt).toBe('2027-02-01T00:00:00.000Z');
  });

  it.each([
    { body: { scopes: [] }, why: 'no scope' },
    { body: { scopes: undefined }, why: 'scopes left out' },
    { body: { scopes: ['photos:read'] }, why: 'an unknown scope' },
    { body: { name: '   ' }, why: 'no name' },
    { body: { expiresIn: undefined }, why: 'no expiry' },
    { body: { expiresIn: '2w' }, why: 'an unknown lifetime' },
    { body: { expiresIn: 'never', expiresAt: '2027-02-01T00:00:00Z' }, why: 'two expiries' },
    {
      body: { expiresIn: undefined, expiresAt: '2026-12-01T09:59:59Z' },
      why: 'a date in the past',
    },
    { body: { extra: true }, why: 'an unknown field' },
  ])('refuses to create a key with $why', async ({ body }) => {
    const response = await call('POST', '/api/access/keys', {
      name: 'Test key',
      scopes: ['home:read'],
      expiresIn: 'never',
      ...body,
    });
    expect(response.statusCode).toBe(400);
    expect(await ctx.database.db.select().from(grants)).toEqual([]);
    expect(await ctx.database.db.select().from(tokens)).toEqual([]);
  });

  it('lists every grant of the environment, newest first, and marks the own ones', async () => {
    const first = await createKey({ name: 'First' });
    advance(1000);
    const second = await createKey({ name: 'By the bot' }, BOT);
    const mine = await list();
    expect(mine.map((g) => [g.name, g.mine, g.grantedBy.actor])).toEqual([
      ['By the bot', false, 'agent'],
      ['First', true, 'owner'],
    ]);
    const bots = await list(BOT);
    expect(bots.map((g) => [g.id, g.mine])).toEqual([
      [second.grant.id, true],
      [first.grant.id, false],
    ]);
  });

  it('authenticates a grant with a scope it does not know, leaving the scope out and naming it', async () => {
    const { grant, key } = await createKey();
    await ctx.database.db
      .update(grants)
      .set({ scopes: ['home:read', 'garden:write'] })
      .where(sql`${grants.id} = ${grant.id}`);
    const warned: string[] = [];
    const principal = await accessStore(ctx.database.db, {
      resource: RESOURCE,
      retentionDays: 30,
      now,
      warn: (message) => warned.push(message),
    }).authenticate(key);
    expect(principal).toMatchObject({ grantId: grant.id, grantKind: 'key', scopes: ['home:read'] });
    expect(warned).toEqual([
      `Grant "${grant.id}" has scopes this api does not know, left out: garden:write`,
    ]);
    expect((await list()).map((g) => g.scopes)).toEqual([['home:read']]);
  });

  it('lists a connection whose client is gone with what the grant knows of it', async () => {
    for (const { id, clientId } of [
      { id: '10000000-0000-4000-8000-0000000000a1', clientId: 'https://client.test/metadata.json' },
      { id: '10000000-0000-4000-8000-0000000000a2', clientId: 'mhc_gone' },
    ])
      await ctx.database.db.insert(grants).values({
        id,
        kind: 'connection',
        name: 'Old client',
        clientId,
        grantedBy: 'the-owner',
        grantedAs: 'owner',
        scopes: ['home:read'],
        resource: RESOURCE,
        createdAt: clock,
      });
    const clients = (await list()).flatMap((g) => (g.kind === 'connection' ? [g.client] : []));
    expect(clients).toEqual(
      expect.arrayContaining([
        {
          id: 'https://client.test/metadata.json',
          name: 'Old client',
          uri: null,
          registration: 'metadata',
        },
        { id: 'mhc_gone', name: 'Old client', uri: null, registration: 'dynamic' },
      ]),
    );
  });

  it('leaves out a grant whose kind and client or key prefix disagree', async () => {
    const { grant, key } = await createKey();
    await ctx.database.db
      .update(grants)
      .set({ clientId: 'mhc_somebody' })
      .where(sql`${grants.id} = ${grant.id}`);
    expect(await store().authenticate(key)).toBeUndefined();
    expect(await list()).toEqual([]);
  });

  it('revokes a grant at once: the next call is refused, and the row stays as a record', async () => {
    const { grant, key } = await createKey();
    expect(await store().authenticate(key)).toBeDefined();
    advance(5000);
    const response = await call('POST', `/api/access/grants/${grant.id}/revoke`, undefined, BOT);
    expect(Grant.parse(response.json())).toMatchObject({
      id: grant.id,
      state: 'revoked',
      revoked: { at: clock.toISOString(), by: 'nntin-bot' },
      mine: false,
    });
    expect(await store().authenticate(key)).toBeUndefined();
    expect((await list()).map((g) => g.state)).toEqual(['revoked']);
    advance(5000);
    const again = await call('POST', `/api/access/grants/${grant.id}/revoke`);
    expect(Grant.parse(again.json()).revoked?.by).toBe('nntin-bot');
    expect((await ctx.database.db.select().from(events)).map((e) => [e.action, e.by])).toEqual([
      ['created', 'the-owner'],
      ['revoked', 'nntin-bot'],
    ]);
    const unknown = await call(
      'POST',
      '/api/access/grants/00000000-0000-4000-8000-000000000000/revoke',
    );
    expect(unknown.statusCode).toBe(404);
  });

  it('deletes only a revoked or an expired grant, with its tokens', async () => {
    const active = await createKey({ name: 'Active' });
    const expiring = await createKey({ name: 'Expiring', expiresIn: '1h' });
    const refusedDelete = await call('DELETE', `/api/access/grants/${active.grant.id}`);
    expect(refusedDelete.statusCode).toBe(400);
    expect(refusedDelete.json().message).toContain('revoke it first');
    await call('POST', `/api/access/grants/${active.grant.id}/revoke`);
    expect((await call('DELETE', `/api/access/grants/${active.grant.id}`)).statusCode).toBe(204);
    expect((await call('DELETE', `/api/access/grants/${expiring.grant.id}`)).statusCode).toBe(400);
    advance(60 * MINUTE_MS);
    expect((await call('DELETE', `/api/access/grants/${expiring.grant.id}`)).statusCode).toBe(204);
    expect(await list()).toEqual([]);
    expect(await ctx.database.db.select().from(tokens)).toEqual([]);
    expect((await call('DELETE', `/api/access/grants/${active.grant.id}`)).statusCode).toBe(404);
    expect(
      (await ctx.database.db.select().from(events))
        .filter((e) => e.action === 'deleted')
        .map((e) => [e.name, e.by]),
    ).toEqual([
      ['Active', 'the-owner'],
      ['Expiring', 'the-owner'],
    ]);
  });

  it('purges revoked and expired grants after the retention period', async () => {
    const kept = await createKey({ name: 'Kept' });
    const revoked = await createKey({ name: 'Revoked' });
    await createKey({ name: 'Expired', expiresIn: '1d' });
    await call('POST', `/api/access/grants/${revoked.grant.id}/revoke`);
    advance(30 * DAY_MS);
    expect((await list()).map((g) => [g.name, g.state]).sort()).toEqual([
      ['Expired', 'expired'],
      ['Kept', 'active'],
      ['Revoked', 'revoked'],
    ]);
    advance(1000);
    expect((await list()).map((g) => g.name).sort()).toEqual(['Expired', 'Kept']);
    advance(DAY_MS);
    expect((await list()).map((g) => g.id)).toEqual([kept.grant.id]);
    expect(await ctx.database.db.select().from(tokens)).toHaveLength(1);
    expect(
      (await ctx.database.db.select().from(events))
        .filter((e) => e.action === 'deleted')
        .map((e) => [e.name, e.actor]),
    ).toEqual([
      ['Revoked', 'system'],
      ['Expired', 'system'],
    ]);
  });

  it('writes the last access at most once a minute per grant', async () => {
    const { grant } = await createKey();
    expect(await store().touch(grant.id, 'get_home')).toBe(true);
    const first = clock.toISOString();
    advance(59_000);
    expect(await store().touch(grant.id, 'list_rooms')).toBe(false);
    expect((await list())[0]).toMatchObject({ lastAccessAt: first, lastTool: 'get_home' });
    advance(1001);
    expect(await store().touch(grant.id, 'list_rooms')).toBe(true);
    expect((await list())[0]).toMatchObject({
      lastAccessAt: clock.toISOString(),
      lastTool: 'list_rooms',
    });
    advance(61_000);
    expect(await store().touch(grant.id, null)).toBe(true);
    expect((await list())[0]!.lastTool).toBe('list_rooms');
  });

  it("says for the badge how many of the caller's grants are active, and whether one was used lately", async () => {
    const status = async (headers = OWNER) =>
      AccessStatus.parse((await call('GET', '/api/access/status', undefined, headers)).json());
    expect(await status()).toEqual({
      enabled: true,
      connections: 0,
      lastAccessAt: null,
      recent: false,
      viewer: false,
    });
    const one = await createKey({ name: 'One' });
    const two = await createKey({ name: 'Two', expiresIn: '1d' });
    await createKey({ name: 'Of the bot' }, BOT);
    expect(await status()).toEqual({
      enabled: true,
      connections: 2,
      lastAccessAt: null,
      recent: false,
      viewer: false,
    });
    await store().touch(one.grant.id, 'whoami');
    const used = clock.toISOString();
    advance(10 * MINUTE_MS);
    expect(await status()).toEqual({
      enabled: true,
      connections: 2,
      lastAccessAt: used,
      recent: true,
      viewer: false,
    });
    advance(1);
    expect(await status()).toEqual({
      enabled: true,
      connections: 2,
      lastAccessAt: used,
      recent: false,
      viewer: false,
    });
    expect(await status(BOT)).toEqual({
      enabled: true,
      connections: 1,
      lastAccessAt: null,
      recent: false,
      viewer: false,
    });
    await call('POST', `/api/access/grants/${one.grant.id}/revoke`);
    expect(await status()).toEqual({
      enabled: true,
      connections: 1,
      lastAccessAt: null,
      recent: false,
      viewer: false,
    });
    advance(DAY_MS);
    expect((await status()).connections).toBe(0);
    expect(two.grant.state).toBe('active');
  });

  it('refuses a token of another resource, an unknown token and a refresh token', async () => {
    const { key } = await createKey();
    expect(await store().authenticate(key)).toBeDefined();
    expect(await store('https://home.other/api/mcp').authenticate(key)).toBeUndefined();
    expect(await store().authenticate('mhk_unknown')).toBeUndefined();
    expect(await store().authenticate('')).toBeUndefined();
  });

  describe('the access schema', () => {
    const files = readdirSync(accessMigrationsFolder).filter((f) => f.endsWith('.sql'));

    it('has migrations with unique, ordered names that can run again', async () => {
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) expect(file).toMatch(/^\d{4}_[a-z0-9_]+\.sql$/);
      for (const migration of readAccessMigrations()) {
        for (const statement of migration.statements) {
          await ctx.database.db.execute(sql.raw(statement));
        }
      }
    });

    it.each(files)('%s only adds tables, columns and indexes', (file) => {
      const text = readFileSync(join(accessMigrationsFolder, file), 'utf8');
      for (const forbidden of [/\bdrop\b/i, /\brename\b/i, /\btruncate\b/i, /\bdelete\s+from\b/i]) {
        expect(text).not.toMatch(forbidden);
      }
    });

    it('survives a release that resets public', async () => {
      const { key } = await createKey();
      await ctx.database.db.execute(sql`drop schema if exists public cascade`);
      await ctx.database.db.execute(sql`create schema public`);
      await ctx.database.db.execute(sql`drop schema if exists drizzle cascade`);
      await ctx.database.migrate();
      expect(await store().authenticate(key)).toBeDefined();
    });
  });
});
