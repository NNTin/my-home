import { AndroidContext, contextToSign } from '@my-home/shared/android';
import { generateKeyPairSync, verify } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/core/config';
import { seedHomes } from '../src/db/seed';
import { testSeedFiles } from './fixtures';
import { createTestApp, injector } from './helpers';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const nonce = '0123456789abcdef0123456789abcdef';
const owner = { 'x-authentik-username': 'the-owner' };
const at = new Date('2026-12-03T10:00:00.000Z');

describe('GET /api/android/context, with a signing key', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;
  beforeAll(async () => {
    ctx = await createTestApp(
      {
        ENVIRONMENT_NAME: 'staging',
        ANDROID_CONTEXT_KEY_ID: 'staging-1',
        ANDROID_CONTEXT_SIGNING_KEY: pem,
      },
      { now: () => at },
    );
    inject = injector(ctx);
    await seedHomes(ctx.database.db, { files: testSeedFiles });
  });
  afterAll(() => ctx.app.close());

  const context = async (query: string, headers: Record<string, string> = owner) =>
    inject('GET', `/api/android/context?${query}`, undefined, headers);

  it('signs the principal the edge named, for the nonce the app issued', async () => {
    const res = await context(`nonce=${nonce}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = AndroidContext.parse(res.json());
    expect(body).toMatchObject({
      environment: 'staging',
      principalId: 'the-owner',
      nonce,
      lifetimeSeconds: 300,
      issuedAt: at.toISOString(),
      keyId: 'staging-1',
      homeId: null,
      homeRevision: null,
      capabilities: { signedContext: 1 },
    });
    const signature = Buffer.from(body.signature!, 'base64');
    expect(verify(null, Buffer.from(contextToSign(body)), publicKey, signature)).toBe(true);
    const forged = { ...body, principalId: 'someone-else' };
    expect(verify(null, Buffer.from(contextToSign(forged)), publicKey, signature)).toBe(false);
  });

  it('states the revision of the selected home, the same for the same model', async () => {
    const first = AndroidContext.parse((await context(`nonce=${nonce}&homeId=mock-home`)).json());
    const second = AndroidContext.parse((await context(`nonce=${nonce}&homeId=mock-home`)).json());
    expect(first.homeId).toBe('mock-home');
    expect(first.homeRevision).toMatch(/^[0-9a-f]{64}$/);
    expect(second.homeRevision).toBe(first.homeRevision);
    expect((await context(`nonce=${nonce}&homeId=no-such-home`)).statusCode).toBe(404);
  });

  it('refuses a request without an identity, a declared actor and an agent', async () => {
    const refusedHeaders: Record<string, string>[] = [
      {},
      { 'x-my-home-actor': 'owner' },
      { 'x-authentik-username': 'nntin-bot' },
      { 'x-authentik-uid': 'abc' },
    ];
    for (const headers of refusedHeaders) {
      const res = await context(`nonce=${nonce}`, headers);
      expect(res.statusCode, JSON.stringify(headers)).toBe(403);
      expect(res.json()).toMatchObject({ kind: 'refused', reason: 'forbidden' });
    }
  });

  it('refuses a missing or malformed nonce and an unknown query key', async () => {
    for (const query of ['', 'nonce=abc', `nonce=${nonce.toUpperCase()}`, `nonce=${nonce}&as=x`])
      expect((await context(query)).statusCode, query).toBe(400);
  });

  it('never takes the principal from a header the configuration did not choose', async () => {
    const res = await context(`nonce=${nonce}`, { ...owner, 'x-authentik-uid': 'forged-uid' });
    expect(AndroidContext.parse(res.json()).principalId).toBe('the-owner');
  });
});

describe('GET /api/android/context, configured for the uid header', () => {
  it('names the uid, and refuses a request that carries only a username', async () => {
    const ctx = await createTestApp({ ANDROID_PRINCIPAL_HEADER: 'uid' });
    const inject = injector(ctx);
    const url = `/api/android/context?nonce=${nonce}`;
    const both = await inject('GET', url, undefined, { ...owner, 'x-authentik-uid': 'uid-7' });
    expect(AndroidContext.parse(both.json()).principalId).toBe('uid-7');
    expect((await inject('GET', url, undefined, owner)).statusCode).toBe(403);
    await ctx.app.close();
  });
});

describe('GET /api/android/context, without a signing key', () => {
  it('answers unsigned and without the capability, never with an error', async () => {
    const ctx = await createTestApp();
    const res = await injector(ctx)('GET', `/api/android/context?nonce=${nonce}`, undefined, owner);
    expect(res.statusCode).toBe(200);
    const body = AndroidContext.parse(res.json());
    expect(body.keyId).toBeUndefined();
    expect(body.signature).toBeUndefined();
    expect(body.capabilities).toEqual({
      captureIdempotency: 1,
      photoCaptureMetadata: 1,
      photoRollProjection: 1,
      placementCommandIdempotency: 1,
    });
    await ctx.app.close();
  });
});

describe('the signing key of the configuration', () => {
  const env = { NODE_ENV: 'test' };

  it('is set together with its id, and is an Ed25519 key', () => {
    expect(loadConfig(env).androidContextKey).toBeUndefined();
    expect(() => loadConfig({ ...env, ANDROID_CONTEXT_KEY_ID: 'k' })).toThrow(/set together/);
    expect(() => loadConfig({ ...env, ANDROID_CONTEXT_SIGNING_KEY: pem })).toThrow(/set together/);
    expect(() =>
      loadConfig({ ...env, ANDROID_CONTEXT_KEY_ID: 'k', ANDROID_CONTEXT_SIGNING_KEY: 'nonsense' }),
    ).toThrow(/no private key/);
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString();
    expect(() =>
      loadConfig({ ...env, ANDROID_CONTEXT_KEY_ID: 'k', ANDROID_CONTEXT_SIGNING_KEY: rsa }),
    ).toThrow(/Ed25519/);
    expect(
      loadConfig({ ...env, ANDROID_CONTEXT_KEY_ID: 'k', ANDROID_CONTEXT_SIGNING_KEY: pem })
        .androidContextKey?.keyId,
    ).toBe('k');
  });
});
