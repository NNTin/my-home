import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineTool } from '../src/mcp/registry';
import { TOOLS } from '../src/mcp/tools';
import { createTestApp } from './helpers';

const ORIGIN = 'https://home.test';
const OWNER = { 'x-authentik-username': 'the-owner' };

const brokenTool = defineTool({
  name: 'break_things',
  title: 'Broken',
  description: 'A tool of the tests that fails with what must stay inside.',
  scope: 'home:read',
  input: z.strictObject({ how: z.enum(['throws', 'answers-wrong']) }),
  output: z.strictObject({ fine: z.boolean() }),
  run: (_, { how }) => {
    if (how === 'throws') throw new Error('Failed query: select "secret" from "access"."tokens"');
    const wrong: unknown = { fine: 'not a boolean' };
    return wrong as { fine: boolean };
  },
});

describe('a tool that fails unexpectedly', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let key: string;
  const failures: { tool: string; error: unknown }[] = [];

  beforeAll(async () => {
    ctx = await createTestApp(
      { MCP_ENABLED: 'true', PUBLIC_ORIGIN: ORIGIN, ENVIRONMENT_NAME: 'staging' },
      {
        tools: [...TOOLS, brokenTool],
        toolFailed: (tool, error) => failures.push({ tool, error }),
      },
    );
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/access/keys',
      headers: OWNER,
      payload: { name: 'broken', scopes: ['home:read'], expiresIn: 'never' },
    });
    expect(created.statusCode, created.body).toBe(201);
    key = z.object({ key: z.string() }).parse(created.json()).key;
  });
  afterAll(() => ctx.app.close());

  it('is answered as "Internal error", and the log hears of it, not the client', async () => {
    for (const how of ['throws', 'answers-wrong']) {
      failures.length = 0;
      const response = await ctx.app.inject({
        method: 'POST',
        url: '/api/mcp',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        payload: {
          jsonrpc: '2.0',
          id: 5,
          method: 'tools/call',
          params: { name: 'break_things', arguments: { how } },
        },
      });
      expect(response.statusCode).toBe(200);
      const answered = z
        .object({ id: z.number(), error: z.object({ code: z.number(), message: z.string() }) })
        .parse(response.json());
      expect(answered.id).toBe(5);
      expect(answered.error.code).toBe(-32603);
      expect(answered.error.message).toMatch(/^(MCP error -32603: )?Internal error$/);
      expect(response.body).not.toMatch(/secret|Failed query|boolean|fine/);
      expect(failures).toHaveLength(1);
      expect(failures[0]?.tool).toBe('break_things');
      expect(failures[0]?.error).toBeInstanceOf(Error);
    }
  });
});
