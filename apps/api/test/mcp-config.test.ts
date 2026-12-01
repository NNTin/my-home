import { describe, expect, it } from 'vitest';
import { loadConfig, mcpResource } from '../src/core/config';
import { bearerToken, principalAllows } from '../src/core/principal';

describe('the MCP settings', () => {
  it('are on outside production and off in it, unless said', () => {
    expect(loadConfig({}).mcpEnabled).toBe(true);
    expect(loadConfig({ NODE_ENV: 'test' }).mcpEnabled).toBe(true);
    expect(loadConfig({ NODE_ENV: 'production' }).mcpEnabled).toBe(false);
    expect(loadConfig({ MCP_ENABLED: 'false' }).mcpEnabled).toBe(false);
    expect(
      loadConfig({
        NODE_ENV: 'production',
        MCP_ENABLED: 'true',
        PUBLIC_ORIGIN: 'https://home.test',
      }).mcpEnabled,
    ).toBe(true);
  });

  it('need the public origin in production, https or local, and keep only its origin', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', MCP_ENABLED: 'true' })).toThrow(
      /PUBLIC_ORIGIN is required/,
    );
    expect(() => loadConfig({ PUBLIC_ORIGIN: 'http://home.test' })).toThrow(/must be https/);
    expect(() => loadConfig({ PUBLIC_ORIGIN: 'not a url' })).toThrow(/Invalid environment/);
    expect(loadConfig({}).publicOrigin).toBe('http://localhost:5173');
    expect(loadConfig({ PUBLIC_ORIGIN: 'http://localhost:8080' }).publicOrigin).toBe(
      'http://localhost:8080',
    );
    const config = loadConfig({ PUBLIC_ORIGIN: 'https://home.test/some/path?x=1' });
    expect(config.publicOrigin).toBe('https://home.test');
    expect(mcpResource(config)).toBe('https://home.test/api/mcp');
    expect(loadConfig({ NODE_ENV: 'production' }).publicOrigin).toBe('http://localhost:5173');
  });

  it('name the environment', () => {
    expect(loadConfig({}).environmentName).toBe('development');
    expect(loadConfig({ ENVIRONMENT_NAME: 'staging' }).environmentName).toBe('staging');
    expect(loadConfig({ ENVIRONMENT_NAME: 'production' }).environmentName).toBe('production');
    expect(() => loadConfig({ ENVIRONMENT_NAME: 'somewhere' })).toThrow(/Invalid environment/);
  });
});

describe('a bearer token and a principal', () => {
  it('reads the token of an Authorization header, and nothing else', () => {
    expect(bearerToken('Bearer mhk_abc-DEF_123')).toBe('mhk_abc-DEF_123');
    expect(bearerToken('bearer   mha_x')).toBe('mha_x');
    expect(bearerToken(['Bearer mha_first', 'Bearer mha_second'])).toBe('mha_first');
    for (const header of [
      undefined,
      '',
      'Bearer',
      'Bearer ',
      'Basic dXNlcjpwYXNz',
      'mhk_abc',
      'Bearer a b',
    ]) {
      expect(bearerToken(header), String(header)).toBeUndefined();
    }
  });

  it('allows a tool that needs no scope, and one whose scope was granted', () => {
    expect(principalAllows({ scopes: [] }, null)).toBe(true);
    expect(principalAllows({ scopes: ['home:read'] }, 'home:read')).toBe(true);
    expect(principalAllows({ scopes: [] }, 'home:read')).toBe(false);
  });
});
