import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CreateKeyResponse } from '@my-home/shared/access';
import { z } from 'zod';
import { CheckError } from '../exit';
import type { Api } from './api';
import type { Settings } from './site';

export type McpMethod = 'GET' | 'POST' | 'DELETE' | 'OPTIONS';

export interface McpAnswer {
  readonly status: number;
  readonly header: (name: string) => string;
  readonly body: string;
}

export function causeOf(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  while (current instanceof Error && parts.length < 4) {
    const code = (current as NodeJS.ErrnoException).code;
    parts.push(code ? `${current.message} (${code})` : current.message);
    current = (current as Error & { cause?: unknown }).cause;
  }
  if (current instanceof AggregateError) {
    parts.push(
      ...current.errors.map((inner: unknown) =>
        inner instanceof Error ? inner.message : String(inner),
      ),
    );
  }
  return parts.join(': ') || String(error);
}

export async function mcpRequest(
  fetch: typeof globalThis.fetch,
  base: string,
  seconds: number,
  method: McpMethod,
  key: string | null,
  body: string | null,
  location = '',
): Promise<McpAnswer> {
  const headers: Record<string, string> = {};
  if (key) headers.authorization = `Bearer ${key}`;
  if (body !== null) {
    headers['content-type'] = 'application/json';
    headers.accept = 'application/json, text/event-stream';
  }
  let response: Response;
  try {
    response = await fetch(`${base}/api/mcp`, {
      method,
      headers,
      ...(body !== null && body !== undefined && { body }),
      redirect: 'manual',
      signal: AbortSignal.timeout(seconds * 1000),
    });
  } catch (error) {
    throw new CheckError(
      `request to ${new URL(base).host} failed (network error): ${causeOf(error)}\nthis machine's Cloudflare location: ${location || 'not known'}\nwhen the cause is GitHub's or Cloudflare's (their status pages, the runner's region, this location): name it; one that recurs still gets a fix in CI, since a re-run never closes it`,
    );
  }
  const text = await response.text();
  return {
    status: response.status,
    header: (name) => response.headers.get(name) ?? '',
    body: text,
  };
}

const CachedKey = z.object({
  key: z.string().startsWith('mhk_'),
  id: z.string(),
  expires_at: z.number(),
});
export type CachedKey = z.infer<typeof CachedKey>;

export class KeyStore {
  private readonly file: string;
  private readonly api: Api;
  private readonly settings: Settings;
  private readonly now: () => number;
  made = false;

  constructor(api: Api, settings: Settings, now: () => number) {
    this.api = api;
    this.settings = settings;
    this.now = now;
    this.file = path.join(settings.cacheDir, `${api.client.site.host}.mcp-key.json`);
  }

  async cached(): Promise<CachedKey | null> {
    const text = await readFile(this.file, 'utf8').catch(() => null);
    if (text === null) return null;
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return null;
    }
    const parsed = CachedKey.safeParse(value);
    return parsed.success ? parsed.data : null;
  }

  async key(force = false): Promise<string> {
    if (!force) {
      const cached = await this.cached();
      if (cached && cached.expires_at - this.settings.refreshSeconds > this.now() / 1000)
        return cached.key;
    }
    let made;
    try {
      made = await this.api.json(CreateKeyResponse, 'POST', '/api/access/keys', {
        json: { name: 'mcp.sh', scopes: ['home:read'], expiresIn: '1h' },
      });
    } catch (error) {
      throw new CheckError(
        `could not create an access key on ${this.api.client.site.host} (is MCP on there? production's is off until the owner says): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!made.value.key.startsWith('mhk_')) {
      throw new CheckError(
        `creating an access key on ${this.api.client.site.host} returned an unexpected response`,
      );
    }
    await mkdir(this.settings.cacheDir, { recursive: true, mode: 0o700 });
    await chmod(this.settings.cacheDir, 0o700);
    const tmp = path.join(this.settings.cacheDir, `.mcp-key.${randomBytes(6).toString('hex')}`);
    const entry: CachedKey = {
      key: made.value.key,
      id: made.value.grant.id,
      expires_at: Math.floor(this.now() / 1000) + 3600,
    };
    await writeFile(tmp, JSON.stringify(entry), { mode: 0o600 });
    await rename(tmp, this.file);
    this.made = true;
    return entry.key;
  }

  async revoke(): Promise<boolean> {
    const cached = await this.cached();
    if (cached) {
      try {
        await this.api.send('POST', `/api/access/grants/${cached.id}/revoke`);
      } catch {
        return false;
      }
    }
    await rm(this.file, { force: true });
    return true;
  }
}
