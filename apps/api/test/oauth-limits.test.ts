import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REGISTRATIONS, TOKEN_REQUESTS } from '../src/routes/oauth';
import { createTestApp } from './helpers';

const ORIGIN = 'https://home.test';
const REDIRECT = 'https://client.test/callback';

describe('the limits of the public OAuth paths', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    ctx = await createTestApp({
      MCP_ENABLED: 'true',
      PUBLIC_ORIGIN: ORIGIN,
      ENVIRONMENT_NAME: 'staging',
    });
  });
  afterAll(() => ctx.app.close());

  const post = (url: string, headers: Record<string, string>, payload: object) =>
    ctx.app.inject({ method: 'POST', url, headers, payload });

  it.each([
    '/api/oauth/token',
    '/api/oauth/register',
    '/.well-known/oauth-protected-resource',
    '/.well-known/oauth-protected-resource/api/mcp',
    '/.well-known/oauth-authorization-server',
  ])('%s refuses a body of more than 16 KB', async (url) => {
    const response = await post(url, {}, { padding: 'x'.repeat(17 * 1024) });
    expect(response.statusCode).toBe(413);
  });

  it('counts the registrations of the address Cloudflare saw, whatever X-Forwarded-For says', async () => {
    const register = (n: number) =>
      post(
        '/api/oauth/register',
        { 'cf-connecting-ip': '203.0.113.78', 'x-forwarded-for': `192.0.2.${n}` },
        { client_name: 'Spoofed', redirect_uris: [REDIRECT] },
      );
    for (let i = 0; i < REGISTRATIONS.perIp; i++) expect((await register(i)).statusCode).toBe(201);
    expect((await register(99)).statusCode).toBe(429);
  });

  it('limits the token requests of one address', async () => {
    const ask = () => post('/api/oauth/token', { 'cf-connecting-ip': '203.0.113.90' }, {});
    for (let i = 0; i < TOKEN_REQUESTS.perIp; i++) expect((await ask()).statusCode).toBe(400);
    const limited = await ask();
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ error: 'too_many_requests' });
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(
      (await post('/api/oauth/token', { 'cf-connecting-ip': '203.0.113.91' }, {})).statusCode,
    ).toBe(400);
  });
});
