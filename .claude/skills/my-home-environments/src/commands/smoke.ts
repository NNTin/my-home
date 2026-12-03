import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CreateKeyResponse } from '@my-home/shared/access';
import { last, parseOptions } from '../args';
import { ensurePlaywright } from '../browser/playwright';
import { stamp } from '../browser/screenshot';
import { type Api } from '../client/api';
import { heavy } from '../client/tool';
import { parseEnvironment, type Site } from '../environment';
import { CheckError, type Command, UsageError } from '../exit';
import { greyPng } from '../smokes/png';
import { isBrowserSmoke, type Smoke, SMOKES, type SmokeName } from '../smokes/table';
import { type Connect, connector } from './context';
import { type BrowserDeps, processBrowserDeps, SCRIPTS } from './screenshot';
import { siteTokenEnv } from './with-site-token';

export const REPO = path.resolve(SCRIPTS, '../../../..');

export function shardOf(value: string | undefined): string {
  if (value === undefined) return '';
  if (!/^[0-9]+\/[0-9]+$/.test(value)) throw new UsageError('--shard must be I/N, e.g. 2/4');
  return value;
}

export function outOf(
  smoke: Smoke,
  site: Site,
  given: string | undefined,
  env: NodeJS.ProcessEnv,
  now: Date,
): string | null {
  if (!smoke.out) return null;
  const out = path.resolve(
    given ??
      path.join(
        env.TMPDIR || '/tmp',
        `my-home-${site.env}-${smoke.out.suffix}-${stamp(now)}${smoke.out.extension}`,
      ),
  );
  if (smoke.out.checked && !out.endsWith(smoke.out.extension)) {
    throw new UsageError(`--out must end in ${smoke.out.extension}`);
  }
  if (smoke.outsideRepo && (out === REPO || out.startsWith(`${REPO}/`))) {
    throw new UsageError(
      "--out is inside the repository: the file holds the home's geometry, write it elsewhere",
    );
  }
  return out;
}

async function accessKey(api: Api, name: string): Promise<{ key: string; grant: string }> {
  let made;
  try {
    made = await api.json(CreateKeyResponse, 'POST', '/api/access/keys', {
      json: { name, scopes: ['home:read'], expiresIn: '1h' },
    });
  } catch (error) {
    throw new CheckError(
      `could not create an access key on ${api.client.site.host} (is MCP on there?): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!made.value.key.startsWith('mhk_')) {
    throw new CheckError(
      `creating an access key on ${api.client.site.host} returned an unexpected response`,
    );
  }
  return { key: made.value.key, grant: made.value.grant.id };
}

export interface SmokeDeps extends BrowserDeps {
  readonly connect: Connect;
}

export function processSmokeDeps(): SmokeDeps {
  const browser = processBrowserDeps();
  return { ...browser, connect: connector(browser.client) };
}

export function smoke(name: SmokeName, deps: () => SmokeDeps = processSmokeDeps): Command {
  const declared = SMOKES[name];
  return {
    name: `${name}.sh`,
    usage: declared.usage,
    async main(args) {
      const run = deps();
      const [envArg, ...rest] = args;
      const site = parseEnvironment(envArg, declared.environments, run.env);
      const options = parseOptions(rest, {
        ...(declared.out ? { out: 'value' } : {}),
        ...(declared.home ? { home: 'value' } : {}),
        ...(declared.shard ? { shard: 'value' } : {}),
        ...(declared.room ? { room: 'value' } : {}),
      });
      if (options.positionals.length)
        throw new UsageError(`unexpected '${options.positionals[0]}'`);
      const shard = shardOf(last(options, 'shard'));
      const out = outOf(declared, site, last(options, 'out'), run.env, run.now());
      const home = last(options, 'home');

      let env: NodeJS.ProcessEnv = { ...run.env };
      if (isBrowserSmoke(declared)) env.MY_HOME_PLAYWRIGHT_DIR = await ensurePlaywright(run);
      if (declared.shard) env.SMOKE_SHARD = shard;
      if (declared.minTtlSeconds)
        env.SITE_TOKEN_MIN_TTL = env.SITE_TOKEN_MIN_TTL || String(declared.minTtlSeconds);

      const work = declared.photo ? await mkdtemp(path.join(tmpdir(), 'compass-smoke-')) : null;
      const api = declared.key ? run.connect(site) : null;
      let grant: string | null = null;
      try {
        const programArgs: string[] = [];
        if (out) programArgs.push(out);
        if (home) programArgs.push(home);
        if (declared.room) programArgs.push(last(options, 'room') ?? '');
        if (work) {
          const photo = path.join(work, 'photo.png');
          await writeFile(photo, greyPng(320, 240));
          programArgs.push(photo);
        }
        if (api) {
          const made = await accessKey(api, `${name}.sh`);
          grant = made.grant;
          env = { ...env, MCP_KEY: made.key, SITE_BASE: site.base };
        } else {
          env = await siteTokenEnv(site, run.client(), env);
        }
        const program =
          name === 'mcp-app-host' && env.MCP_APP_HOST_PROGRAM
            ? env.MCP_APP_HOST_PROGRAM
            : path.join(SCRIPTS, declared.program);
        const command = isBrowserSmoke(declared)
          ? heavy(['node', program, ...programArgs], env)
          : ['node', program, ...programArgs];
        const [first = 'node', ...restArgs] = command;
        return { code: await run.spawn(first, restArgs, env) };
      } finally {
        if (api && grant) {
          await api.send('POST', `/api/access/grants/${grant}/revoke`).catch(() => {
            run.warn(
              `${name}.sh: could not revoke the key of this ${name === 'mcp-app-host' ? 'script' : 'check'} on ${site.host}: it expires within the hour`,
            );
          });
        }
        if (work) await rm(work, { recursive: true, force: true });
      }
    },
  };
}
