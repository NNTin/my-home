import { describe, expect, it } from 'vitest';
import {
  AUTHORIZE_ERRORS,
  AuthorizeError,
  ConsentBody,
  CreateKeyBody,
  expiryDate,
  Grant,
  isMetadataClientId,
  redirectBack,
  redirectUriProblem,
  sameRedirectUri,
} from './api';

const NOW = new Date('2026-12-01T10:00:00.000Z');

describe('the access api shapes', () => {
  it('turn a lifetime into a date, and never into one for "never"', () => {
    expect(expiryDate({ expiresIn: 'never' }, NOW)).toBeNull();
    expect(expiryDate({ expiresIn: '1h' }, NOW)?.toISOString()).toBe('2026-12-01T11:00:00.000Z');
    expect(expiryDate({ expiresIn: '30d' }, NOW)?.toISOString()).toBe('2026-12-31T10:00:00.000Z');
    expect(expiryDate({ expiresAt: '2027-01-02T03:04:05+01:00' }, NOW)?.toISOString()).toBe(
      '2027-01-02T02:04:05.000Z',
    );
  });

  it('take one expiry for a key, and at least one scope', () => {
    const key = { name: 'Key', scopes: ['home:read'] };
    expect(CreateKeyBody.safeParse({ ...key, expiresIn: '1h' }).success).toBe(true);
    expect(CreateKeyBody.safeParse({ ...key, expiresAt: '2027-01-01T00:00:00Z' }).success).toBe(
      true,
    );
    expect(CreateKeyBody.safeParse(key).success).toBe(false);
    expect(
      CreateKeyBody.safeParse({ ...key, expiresIn: '1h', expiresAt: '2027-01-01T00:00:00Z' })
        .success,
    ).toBe(false);
    expect(CreateKeyBody.safeParse({ ...key, scopes: [], expiresIn: '1h' }).success).toBe(false);
  });

  it('take a connection lifetime of the consent page only, and nothing but the request for a denial', () => {
    const allow = { requestId: 'r', decision: 'allow', scopes: ['home:read'] };
    for (const expiresIn of ['never', '7d', '30d', '90d']) {
      expect(ConsentBody.safeParse({ ...allow, expiresIn }).success, expiresIn).toBe(true);
    }
    for (const expiresIn of ['1h', '1d']) {
      expect(ConsentBody.safeParse({ ...allow, expiresIn }).success, expiresIn).toBe(false);
    }
    expect(ConsentBody.safeParse({ requestId: 'r', decision: 'deny' }).success).toBe(true);
    expect(ConsentBody.safeParse({ requestId: 'r', decision: 'deny', scopes: [] }).success).toBe(
      false,
    );
    expect(ConsentBody.safeParse({ requestId: 'r', decision: 'maybe' }).success).toBe(false);
  });

  it('accept an https redirect address, or a loopback one over http', () => {
    for (const uri of [
      'https://client.test/callback',
      'https://client.test:8443/cb?x=1',
      'http://localhost/callback',
      'http://localhost:53124/callback',
      'http://127.0.0.1:8976/oauth/callback',
    ]) {
      expect(redirectUriProblem(uri), uri).toBeUndefined();
    }
    for (const uri of [
      'http://client.test/callback',
      'http://localhost.evil.test/callback',
      'http://10.0.0.1/callback',
      'http://[::1]/callback',
      'custom://callback',
      'https://client.test/callback#f',
      'https://user:secret@client.test/cb',
      'https://client.test/cb?state=mine',
      'http://localhost/cb?code=1',
      '/callback',
      '',
    ]) {
      expect(redirectUriProblem(uri), uri).toBeDefined();
    }
  });

  it('say why a redirect address is refused', () => {
    expect(redirectUriProblem('nonsense')).toBe('is not an address');
    expect(redirectUriProblem('https://client.test/cb#')).toBe('must not have a fragment');
    for (const uri of ['https://user@client.test/cb', 'https://:secret@client.test/cb'])
      expect(redirectUriProblem(uri), uri).toBe('must not carry a user name or password');
    expect(redirectUriProblem('https://client.test/cb?a=1&iss=x')).toBe(
      'must not carry "iss" in its query: the answer adds it',
    );
    expect(redirectUriProblem('ws://localhost/cb')).toBe(
      'must be https, or http://localhost or http://127.0.0.1 with any port',
    );
  });

  it('send the answer back with its parameters after the query the address already has', () => {
    expect(redirectBack('https://client.test/cb', {})).toBe('https://client.test/cb');
    expect(redirectBack('https://client.test/cb', { code: 'c', state: null })).toBe(
      'https://client.test/cb?code=c',
    );
    expect(redirectBack('https://client.test/cb?', { code: 'c' })).toBe(
      'https://client.test/cb?code=c',
    );
    expect(redirectBack('https://client.test/cb?a=b+c&', { state: 's&t' })).toBe(
      'https://client.test/cb?a=b+c&state=s%26t',
    );
    expect(redirectBack('https://client.test/cb?flag', { error: 'access_denied', iss: 'x' })).toBe(
      'https://client.test/cb?flag&iss=x&error=access_denied',
    );
  });

  it('take a grant as a connection with its client, or a key with its prefix', () => {
    const fields = {
      id: '10000000-0000-4000-8000-000000000001',
      name: 'Claude',
      grantedBy: { username: 'the-owner', actor: 'owner' },
      mine: true,
      scopes: ['home:read'],
      createdAt: '2026-12-01T10:00:00.000Z',
      expiresAt: null,
      lastAccessAt: null,
      lastTool: null,
      state: 'active',
      revoked: null,
    };
    const client = { id: 'mhc_1', name: 'Claude', uri: null, registration: 'dynamic' };
    const key = { ...fields, kind: 'key', keyPrefix: 'mhk_AbCd' };
    expect(Grant.safeParse({ ...fields, kind: 'connection', client }).success).toBe(true);
    expect(Grant.safeParse(key).success).toBe(true);
    expect(Grant.safeParse({ ...key, client }).success).toBe(false);
    expect(Grant.safeParse({ ...fields, kind: 'connection' }).success).toBe(false);
    expect(Grant.safeParse({ ...fields, kind: 'connection', client: null }).success).toBe(false);
    const revoked = { at: '2026-12-02T10:00:00.000Z', by: 'the-owner' };
    expect(Grant.safeParse({ ...key, state: 'revoked', revoked }).success).toBe(true);
    expect(Grant.safeParse({ ...key, state: 'revoked' }).success).toBe(false);
    expect(Grant.safeParse({ ...key, revoked }).success).toBe(false);
  });

  it('compare a redirect address exactly, but a loopback one on any port', () => {
    expect(sameRedirectUri('https://client.test/cb', 'https://client.test/cb')).toBe(true);
    expect(sameRedirectUri('https://client.test/cb', 'https://client.test/cb/')).toBe(false);
    expect(sameRedirectUri('https://client.test/cb', 'https://client.test:444/cb')).toBe(false);
    expect(sameRedirectUri('https://client.test/cb', 'https://client.test/cb?x=1')).toBe(false);
    expect(sameRedirectUri('http://127.0.0.1:1/cb', 'http://127.0.0.1:60000/cb')).toBe(true);
    expect(sameRedirectUri('http://localhost/cb', 'http://localhost:60000/cb')).toBe(true);
    expect(sameRedirectUri('http://127.0.0.1:1/cb', 'http://localhost:60000/cb')).toBe(false);
    expect(sameRedirectUri('http://127.0.0.1:1/cb', 'http://127.0.0.1:60000/other')).toBe(false);
    expect(sameRedirectUri('http://127.0.0.1:1/cb', 'https://127.0.0.1:60000/cb')).toBe(false);
    expect(sameRedirectUri('http://127.0.0.1:1/cb', 'nonsense')).toBe(false);
    expect(sameRedirectUri('http://client.test/cb', 'http://client.test/cb')).toBe(false);
    expect(sameRedirectUri('https://localhost/cb', 'https://localhost:9/cb')).toBe(false);
    expect(sameRedirectUri('http://localhost:1', 'http://localhost:2')).toBe(true);
    expect(sameRedirectUri('http://localhost:1?a=1', 'http://localhost?a=1')).toBe(true);
  });

  it('know a metadata-document client by its https address', () => {
    expect(isMetadataClientId('https://client.test/client.json')).toBe(true);
    expect(isMetadataClientId('http://client.test/client.json')).toBe(false);
    expect(isMetadataClientId('mhc_abc')).toBe(false);
  });

  it('have a sentence for every reason an authorization request is refused', () => {
    expect(AuthorizeError.options).toEqual(Object.keys(AUTHORIZE_ERRORS));
    for (const sentence of Object.values(AUTHORIZE_ERRORS)) expect(sentence).toMatch(/\.$/);
  });
});
