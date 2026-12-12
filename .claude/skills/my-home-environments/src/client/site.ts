import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { Site } from '../environment';
import { CheckError } from '../exit';
import { describeIssues, ghRun } from './gh';

export const AUTH_HOST = 'auth.nntin.xyz';

export type Failure =
  | { readonly kind: 'refused'; readonly message: string }
  | { readonly kind: 'unavailable'; readonly message: string }
  | { readonly kind: 'unreachable'; readonly message: string }
  | { readonly kind: 'sso'; readonly message: string };

export interface SiteToken {
  readonly kind: 'token';
  readonly token: string;
  readonly expiresAt: number;
}

export interface SiteResponse {
  readonly kind: 'response';
  readonly status: number;
  readonly location: string | null;
  readonly bytes: Buffer;
  readonly body: string;
}

export type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface SiteRequest {
  readonly method?: Method;
  readonly headers?: Record<string, string>;
  readonly body?: string | FormData;
}

async function bodyOf(response: Response): Promise<{ bytes: Buffer; body: string }> {
  const bytes = Buffer.from(await response.arrayBuffer());
  return { bytes, body: bytes.toString('utf8') };
}

export function isFailure<T extends { readonly kind: string }>(
  result: T | Failure,
): result is Failure {
  return (
    result.kind === 'refused' ||
    result.kind === 'unavailable' ||
    result.kind === 'unreachable' ||
    result.kind === 'sso'
  );
}

export function blamesEnvironment(failure: Failure): boolean {
  return failure.kind === 'unreachable' || failure.kind === 'sso';
}

export function isLoginRedirect(status: number, location: string | null): boolean {
  return (
    [301, 302, 303, 307].includes(status) && (location ?? '').startsWith(`https://${AUTH_HOST}`)
  );
}

export interface Settings {
  readonly botLogin: string;
  readonly refreshSeconds: number;
  readonly maxWaitSeconds: number;
  readonly cacheDir: string;
  readonly requestSeconds: number;
}

function seconds(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(parsed) ? parsed : fallback;
}

export function settingsOf(env: NodeJS.ProcessEnv): Settings {
  const runtime = env.XDG_RUNTIME_DIR || path.join(env.HOME || homedir(), '.cache');
  return {
    botLogin: env.MY_HOME_BOT_LOGIN || 'nntin-bot',
    refreshSeconds: seconds(env.SITE_TOKEN_REFRESH_SECONDS, 300),
    maxWaitSeconds: seconds(env.SITE_AUTH_MAX_WAIT_SECONDS, 90),
    cacheDir: env.SITE_AUTH_CACHE_DIR || path.join(runtime, 'my-home-agent-auth'),
    requestSeconds: seconds(env.SITE_CURL_MAX_TIME, 60),
  };
}

export interface ClientDeps {
  readonly fetch: typeof fetch;
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly warn: (message: string) => void;
  readonly githubToken: () => Promise<string | null>;
  readonly settings: Settings;
}

export async function githubTokenOf(env: NodeJS.ProcessEnv): Promise<string | null> {
  const fromEnv = env.GH_TOKEN || env.GITHUB_TOKEN;
  if (fromEnv) return fromEnv;
  const result = await ghRun(['auth', 'token']);
  const token = result.ok ? result.stdout.trim() : '';
  return token || null;
}

export function processDeps(env: NodeJS.ProcessEnv = process.env): ClientDeps {
  return {
    fetch: globalThis.fetch,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    warn: (message) => process.stderr.write(`${message}\n`),
    githubToken: () => githubTokenOf(env),
    settings: settingsOf(env),
  };
}

const CachedToken = z.object({
  access_token: z.string().min(1),
  expires_at: z.number(),
  host: z.string().nullable().optional(),
});

const ExchangeAnswer = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().optional(),
  host: z.string().nullable().optional(),
});

const ExchangeError = z.object({
  error: z.string().optional(),
  retry_after_seconds: z.number().optional(),
});

const GithubUser = z.object({ login: z.string() });

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function causeOf(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as Error & { cause?: unknown }).cause;
    return cause instanceof Error ? `${error.message}: ${cause.message}` : error.message;
  }
  return String(error);
}

async function writePrivate(dir: string, name: string, text: string): Promise<void> {
  const tmp = path.join(dir, `.${name}.${randomBytes(6).toString('hex')}`);
  await writeFile(tmp, text, { mode: 0o600 });
  await rename(tmp, path.join(dir, name));
}

export class SiteClient {
  readonly site: Site;
  private readonly deps: ClientDeps;
  private current: SiteToken | null = null;

  constructor(site: Site, deps: ClientDeps) {
    this.site = site;
    this.deps = deps;
  }

  private get settings(): Settings {
    return this.deps.settings;
  }

  private get cacheFile(): string {
    return path.join(this.settings.cacheDir, `${this.site.host}.json`);
  }

  private async ensureCacheDir(): Promise<void> {
    try {
      await mkdir(this.settings.cacheDir, { recursive: true, mode: 0o700 });
      await chmod(this.settings.cacheDir, 0o700);
    } catch (error) {
      throw new CheckError(`cannot create ${this.settings.cacheDir}: ${causeOf(error)}`);
    }
  }

  private async cached(minSeconds: number): Promise<SiteToken | null> {
    const text = await readFile(this.cacheFile, 'utf8').catch(() => null);
    const parsed = text === null ? null : CachedToken.safeParse(parseJson(text));
    if (!parsed?.success) return null;
    const nowSeconds = Math.floor(this.deps.now() / 1000);
    if (parsed.data.expires_at - minSeconds <= nowSeconds) return null;
    return { kind: 'token', token: parsed.data.access_token, expiresAt: parsed.data.expires_at };
  }

  private async checkBotLogin(githubToken: string): Promise<Failure | null> {
    const { botLogin, cacheDir } = this.settings;
    const digest = createHash('sha256').update(githubToken).digest('hex').slice(0, 32);
    const marker = path.join(cacheDir, `github-login-${digest}`);
    if ((await readFile(marker, 'utf8').catch(() => null)) === botLogin) return null;
    let response: Response;
    try {
      response = await this.deps.fetch('https://api.github.com/user', {
        headers: { authorization: `Bearer ${githubToken}` },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      return {
        kind: 'unavailable',
        message: `could not check the GitHub token's account on api.github.com: ${causeOf(error)}`,
      };
    }
    if (response.status === 401) {
      return {
        kind: 'refused',
        message: `GitHub rejected the token (401): it is invalid or expired; get a valid ${botLogin} token`,
      };
    }
    if (response.status !== 200) {
      return {
        kind: 'unavailable',
        message: `could not check the GitHub token's account on api.github.com (HTTP ${response.status})`,
      };
    }
    const user = GithubUser.safeParse(parseJson(await response.text()));
    const login = user.success ? user.data.login : '';
    if (login !== botLogin) {
      return {
        kind: 'refused',
        message: `the GitHub token belongs to '${login || 'unknown'}', not ${botLogin}; use the ${botLogin} token`,
      };
    }
    await writePrivate(cacheDir, path.basename(marker), login);
    return null;
  }

  private async forgetLogins(): Promise<void> {
    const names = await readdir(this.settings.cacheDir).catch(() => [] as string[]);
    await Promise.all(
      names
        .filter((name) => name.startsWith('github-login-'))
        .map((name) => rm(path.join(this.settings.cacheDir, name), { force: true })),
    );
  }

  private async exchange(): Promise<SiteToken | Failure> {
    const { botLogin, maxWaitSeconds } = this.settings;
    const host = this.site.host;
    const githubToken = await this.deps.githubToken();
    if (!githubToken) {
      return {
        kind: 'refused',
        message: `no GitHub token: set GH_TOKEN or log gh in as ${botLogin}`,
      };
    }
    await this.ensureCacheDir();
    const login = await this.checkBotLogin(githubToken);
    if (login) return login;
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        response = await this.deps.fetch(`${this.site.base}/agent-auth/token`, {
          method: 'POST',
          headers: { authorization: `Bearer ${githubToken}` },
          redirect: 'manual',
          signal: AbortSignal.timeout(30_000),
        });
      } catch (error) {
        return {
          kind: 'unreachable',
          message: `token exchange on ${host} failed: network error (${causeOf(error)})`,
        };
      }
      const text = await response.text();
      if (response.status === 200) {
        const answer = ExchangeAnswer.safeParse(parseJson(text));
        if (!answer.success) {
          return {
            kind: 'unreachable',
            message: `token exchange on ${host} returned an unexpected response`,
          };
        }
        const expiresAt = Math.floor(this.deps.now() / 1000) + (answer.data.expires_in ?? 3600);
        await writePrivate(
          this.settings.cacheDir,
          path.basename(this.cacheFile),
          JSON.stringify({
            access_token: answer.data.access_token,
            expires_at: expiresAt,
            host: answer.data.host ?? null,
          }),
        );
        return { kind: 'token', token: answer.data.access_token, expiresAt };
      }
      const parsed = ExchangeError.safeParse(parseJson(text));
      const error = parsed.success ? (parsed.data.error ?? '') : '';
      const status = response.status;
      if (status === 401 && error === 'missing_token') {
        return {
          kind: 'refused',
          message: `exchange on ${host}: 401 missing_token (no GitHub token was sent)`,
        };
      }
      if (status === 401) {
        await this.forgetLogins();
        return {
          kind: 'refused',
          message: `exchange on ${host}: 401 ${error || 'invalid_token'}: the GitHub token is invalid, expired or not ${botLogin}'s. Get a valid ${botLogin} token; do not retry in a loop.`,
        };
      }
      if (status === 400) {
        return {
          kind: 'refused',
          message: `exchange on ${host}: 400 ${error || 'bad_request'}: call /agent-auth/token on the site host itself`,
        };
      }
      if (status === 429) {
        const wait = parsed.success ? (parsed.data.retry_after_seconds ?? 60) : 60;
        if (attempt === 1 && wait <= maxWaitSeconds) {
          this.deps.warn(
            `exchange on ${host}: 429 ${error || 'rate_limited'}, waiting ${wait}s as asked`,
          );
          await this.deps.sleep(wait * 1000);
          continue;
        }
        return {
          kind: 'unavailable',
          message: `exchange on ${host}: 429 ${error || 'rate_limited'}: retry after ${wait}s and reuse the cached site token`,
        };
      }
      if (status === 502) {
        return {
          kind: 'unreachable',
          message: `exchange on ${host}: 502 ${error || 'bad_gateway'}: GitHub or authentik is unreachable; retry later and raise an environment issue if it persists`,
        };
      }
      return {
        kind: 'unreachable',
        message: `exchange on ${host}: unexpected HTTP ${status} ${error}`.trimEnd(),
      };
    }
  }

  async token(
    options: { force?: boolean; minSeconds?: number } = {},
  ): Promise<SiteToken | Failure> {
    const minSeconds = Math.max(options.minSeconds ?? 0, this.settings.refreshSeconds);
    if (!options.force) {
      if (this.current && this.current.expiresAt - minSeconds > this.deps.now() / 1000) {
        return this.current;
      }
      const cached = await this.cached(minSeconds);
      if (cached) {
        this.current = cached;
        return cached;
      }
    }
    const fresh = await this.exchange();
    if (!isFailure(fresh)) this.current = fresh;
    return fresh;
  }

  async withToken<R extends { readonly kind: string }>(
    send: (token: string) => Promise<R | Failure>,
    redirected: (result: R) => boolean,
  ): Promise<R | Failure> {
    const first = await this.token();
    if (isFailure(first)) return first;
    const answer = await send(first.token);
    if (isFailure(answer) || !redirected(answer)) return answer;
    const fresh = await this.token({ force: true });
    if (isFailure(fresh)) return fresh;
    const again = await send(fresh.token);
    if (!isFailure(again) && redirected(again)) {
      return {
        kind: 'sso',
        message: `${this.site.host} still redirects to ${AUTH_HOST} with a fresh site token`,
      };
    }
    return again;
  }

  async request(pathname: string, init: SiteRequest = {}): Promise<SiteResponse | Failure> {
    const url = `${this.site.base}${pathname.startsWith('/') ? '' : '/'}${pathname}`;
    return this.withToken(
      async (token): Promise<SiteResponse | Failure> => {
        try {
          const response = await this.deps.fetch(url, {
            method: init.method ?? 'GET',
            headers: { ...init.headers, authorization: `Bearer ${token}` },
            ...(init.body !== undefined && { body: init.body }),
            redirect: 'manual',
            signal: AbortSignal.timeout(this.settings.requestSeconds * 1000),
          });
          return {
            kind: 'response',
            status: response.status,
            location: response.headers.get('location'),
            ...(await bodyOf(response)),
          };
        } catch (error) {
          return {
            kind: 'unreachable',
            message: `request to ${this.site.host} failed: ${causeOf(error)}`,
          };
        }
      },
      (answer) => isLoginRedirect(answer.status, answer.location),
    );
  }

  async get(pathname: string): Promise<SiteResponse | Failure> {
    return this.request(pathname);
  }

  async getPublic(pathname: string): Promise<SiteResponse | Failure> {
    try {
      const response = await this.deps.fetch(`${this.site.base}${pathname}`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
      });
      return {
        kind: 'response',
        status: response.status,
        location: response.headers.get('location'),
        ...(await bodyOf(response)),
      };
    } catch (error) {
      return { kind: 'unreachable', message: `${causeOf(error)}` };
    }
  }
}

export type Parsed<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

export function parseResponse<T>(response: SiteResponse, schema: z.ZodType<T>): Parsed<T> {
  const value = parseJson(response.body);
  if (value === undefined) return { ok: false, message: 'not JSON' };
  const parsed = schema.safeParse(value);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, message: `unexpected shape: ${describeIssues(parsed.error)}` };
}
