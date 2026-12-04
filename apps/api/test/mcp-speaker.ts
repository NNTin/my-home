import { expect } from 'vitest';
import { runRelease } from '../src/db/release';
import type { createTestApp } from './helpers';

export const OWNER = { 'x-authentik-username': 'the-owner' };

export interface CallResult {
  content: { type: string; text: string; data?: string; mimeType?: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  _meta?: { 'my-home/pictures'?: { mimeType: string; data: string }[] };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

export const release = (ctx: TestApp) =>
  runRelease(
    ctx.database,
    {
      resetPublic: false,
      allowDatabaseReset: false,
      homeFiles: undefined,
      purgeHomes: [],
      userdataTrashRetentionDays: 30,
    },
    { info: () => {}, warn: () => {} },
  );

export async function keyOf(ctx: TestApp) {
  const response = await ctx.app.inject({
    method: 'POST',
    url: '/api/access/keys',
    headers: OWNER,
    payload: { name: 'mcp app test', scopes: ['home:read'], expiresIn: 'never' },
  });
  expect(response.statusCode, response.body).toBe(201);
  return (response.json() as { key: string }).key;
}

export function speaker(ctx: () => TestApp, key: () => string) {
  let id = 0;
  const post = (body: unknown, token: string | null = key()) =>
    ctx().app.inject({
      method: 'POST',
      url: '/api/mcp',
      headers: {
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        'content-type': 'application/json',
      },
      payload: body as object,
    });
  const rpc = async (method: string, params: unknown = {}) => {
    const response = await post({ jsonrpc: '2.0', id: ++id, method, params });
    expect(response.statusCode, response.body).toBe(200);
    return response.json() as {
      result?: unknown;
      error?: { code: number; message: string; data?: unknown };
    };
  };
  const call = async (name: string, args: Record<string, unknown> = {}, meta?: unknown) => {
    const message = await rpc('tools/call', {
      name,
      arguments: args,
      ...(meta === undefined ? {} : { _meta: meta }),
    });
    expect(message.error, JSON.stringify(message.error)).toBeUndefined();
    return message.result as CallResult;
  };
  return { post, rpc, call };
}
