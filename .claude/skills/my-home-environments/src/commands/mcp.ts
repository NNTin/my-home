import { existsSync, readFileSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import type { z } from 'zod';
import { parseAnswer } from '../client/api';
import { KeyStore, type McpAnswer, type McpMethod, mcpRequest } from '../client/mcp';
import { type ClientDeps, isLoginRedirect, processDeps } from '../client/site';
import { parseEnvironment, type Site } from '../environment';
import { CheckError, type Command, type Io, UsageError } from '../exit';
import {
  CallAnswer,
  contractOf,
  contractSaid,
  type Goldens,
  ListAnswer,
  notAllowed,
  RpcAnswer,
  type Said,
  sayLine,
  Tools,
  unauthorized,
} from '../mcp/decide';
import { type Connect, connector } from './context';
import { REPO } from './smoke';

const USAGE = `mcp.sh <staging|production> tools
mcp.sh <staging|production> call <tool> [json arguments]
mcp.sh <staging|production> key
mcp.sh <staging|production> revoke
mcp.sh <staging|production> check [--golden FILE]

Talks to a my-home environment's MCP endpoint (POST /api/mcp, docs/mcp.md) as an agent.
It signs in at the edge like site-curl.sh, creates an access key of one hour named "mcp.sh" with the scope
home:read (POST /api/access/keys), caches it beside the site token (0600) and sends it as the bearer token of
/api/mcp, which is a public path of the edge. The keys show in the app's AI access tab and expire by themselves.
  tools    prints the tools the key may call (tools/list), as JSON
  call     calls one tool and prints its answer (structuredContent) as JSON; a tool error (an unknown id,
           an invalid argument) goes to stderr with exit 22
  key      prints the key, creating one if the cached one is gone or about to expire
  revoke   revokes the cached key and, once the api has confirmed, forgets it
  check    the staging check: the edge lets /api/mcp through for every method (401 or 405, never the
           login's 302), the preflight answers, initialize, tools/list equals the contract golden
           (apps/api/test/__golden__/mcp-tools.json of this checkout, or FILE), get_home answers, and the
           key is revoked and then refused. Where the MCP App is on, tools/list equals that golden and
           mcp-app-tools.json beside it, and resources/read, show_home and get_viewer_scene answer; with
           MCP_APP=required a tool list without the app fails, and with MCP_RENDER=required one without the 3D
           pictures of the render service (the golden mcp-render-tools.json beside it). The key is revoked also when a step fails or the check
           ends early; its revoked row stays in the AI access list until the api purges it. Prints one line per check (ok, FAIL, skip). While the edge
           still asks for a login on /api/mcp it prints skip and exits 0; with MCP_EDGE=required that fails.
Exit 0 done, 1 a check failed or an error, 2 usage, 7 the edge asks for a login on /api/mcp, 22 a tool error.`;

export interface McpDeps {
  readonly client: ClientDeps;
  readonly connect: Connect;
  readonly env: NodeJS.ProcessEnv;
}

export function processMcpDeps(): McpDeps {
  const client = processDeps();
  return { client, connect: connector(() => client), env: process.env };
}

class LoginAsked extends Error {}

class Session {
  private id = 0;
  readonly keys: KeyStore;
  private readonly site: Site;
  private readonly deps: McpDeps;

  constructor(site: Site, deps: McpDeps) {
    this.site = site;
    this.deps = deps;
    this.keys = new KeyStore(deps.connect(site), deps.client.settings, deps.client.now);
  }

  request(method: McpMethod, key: string | null, body: string | null = null): Promise<McpAnswer> {
    return mcpRequest(
      this.deps.client.fetch,
      this.site.base,
      this.deps.client.settings.requestSeconds,
      method,
      key,
      body,
      this.deps.env.SITE_EDGE_LOCATION,
    );
  }

  asksForLogin(answer: McpAnswer): boolean {
    return isLoginRedirect(answer.status, answer.header('location') || null);
  }

  async rpc<T>(method: string, params: unknown, schema: z.ZodType<T>): Promise<T> {
    this.id += 1;
    const body = JSON.stringify({ jsonrpc: '2.0', id: this.id, method, params });
    let answer = await this.request('POST', await this.keys.key(), body);
    if (this.asksForLogin(answer)) throw new LoginAsked();
    if (answer.status === 401) answer = await this.request('POST', await this.keys.key(true), body);
    if (answer.status !== 200) {
      throw new CheckError(
        `POST /api/mcp on ${this.site.host}: HTTP ${answer.status} ${answer.body.slice(0, 300)}`,
      );
    }
    const parsed = parseAnswer(method, answer.body, RpcAnswer).value;
    if (parsed.error) throw new CheckError(`${method}: ${parsed.error.message}`);
    if (parsed.result === undefined) throw new CheckError(`${method}: the answer has no result`);
    return parseAnswer(method, JSON.stringify(parsed.result), schema).value;
  }
}

function readJson(file: string): Record<string, unknown>[] | null {
  if (!existsSync(file)) return null;
  return parseAnswer(file, readFileSync(file, 'utf8'), Tools).value;
}

async function check(
  session: Session,
  site: Site,
  golden: string,
  deps: McpDeps,
  io: Io,
): Promise<boolean> {
  let failures = 0;
  const said = async (word: Said['word'], text: string) => {
    io.out(`${sayLine({ word, text })}\n`);
    if (deps.env.CHECK_NAMES && word !== 'skip')
      await appendFile(deps.env.CHECK_NAMES, `${word}\t${text}\n`);
    if (word === 'FAIL') failures++;
  };
  const step = async (text: string, passes: () => Promise<boolean>) => {
    let ok = false;
    try {
      ok = await passes();
    } catch (error) {
      if (error instanceof LoginAsked) throw error;
      if (!(error instanceof CheckError)) throw error;
    }
    await said(ok ? 'ok' : 'FAIL', text);
  };
  const goldens: Goldens = {
    base: readJson(golden) ?? [],
    app: readJson(path.join(path.dirname(golden), 'mcp-app-tools.json')),
    render: readJson(path.join(path.dirname(golden), 'mcp-render-tools.json')),
  };
  const first = await session.request(
    'POST',
    null,
    '{"jsonrpc":"2.0","id":1,"method":"tools/list"}',
  );
  if (session.asksForLogin(first)) {
    if (deps.env.MCP_EDGE === 'required') {
      await said(
        'FAIL',
        `the edge lets POST /api/mcp through (it asks for a login: HTTP ${first.status})`,
      );
      return false;
    }
    await said(
      'skip',
      `the edge still asks for a login on /api/mcp of ${site.host}: its exception is not in place (docs/mcp.md § Access)`,
    );
    io.out(
      '::warning::mcp on staging was skipped: the edge still asks for a login on /api/mcp (docs/mcp.md § Access)\n',
    );
    return true;
  }
  const authed = (answer: McpAnswer) =>
    unauthorized(answer.status, answer.header('www-authenticate'), site.base);
  await said(
    authed(first) ? 'ok' : 'FAIL',
    `POST /api/mcp without a token is 401 with the resource metadata${authed(first) ? '' : ` (HTTP ${first.status})`}`,
  );
  for (const method of ['GET', 'DELETE'] as const) {
    const answer = await session.request(method, null);
    await said(
      authed(answer) ? 'ok' : 'FAIL',
      `${method} /api/mcp without a token is 401, never the login${authed(answer) ? '' : ` (HTTP ${answer.status})`}`,
    );
  }
  const preflight = await session.request('OPTIONS', null);
  await said(
    preflight.status === 204 ? 'ok' : 'FAIL',
    `OPTIONS /api/mcp answers the preflight${preflight.status === 204 ? '' : ` (HTTP ${preflight.status})`}`,
  );

  const key = await session.keys.key(true);
  for (const method of ['GET', 'DELETE'] as const) {
    const answer = await session.request(method, key);
    const ok = notAllowed(answer.status, answer.header('allow'));
    await said(
      ok ? 'ok' : 'FAIL',
      `${method} /api/mcp with a key is 405 with Allow${ok ? '' : ` (HTTP ${answer.status})`}`,
    );
  }
  await step('initialize answers as my-home', async () => {
    const answer = await session.rpc(
      'initialize',
      {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'mcp.sh', version: '1' },
      },
      CallAnswer,
    );
    return (answer.serverInfo as { name?: unknown } | undefined)?.name === 'my-home';
  });
  let listed: Record<string, unknown>[] | null = null;
  try {
    listed = (await session.rpc('tools/list', {}, ListAnswer)).tools;
  } catch (error) {
    if (error instanceof LoginAsked || !(error instanceof CheckError)) throw error;
  }
  const contract = contractOf(listed, goldens);
  const verdict = contractSaid(contract, listed?.length ?? 0, {
    app: deps.env.MCP_APP === 'required',
    render: deps.env.MCP_RENDER === 'required',
  });
  await said(verdict.word, verdict.text);
  if (contract === 'render' || contract === 'app') {
    await step(
      'resources/read answers the viewer, with a policy that declares nothing',
      async () => {
        const read = await session.rpc(
          'resources/read',
          { uri: 'ui://my-home/viewer/v1.html' },
          CallAnswer,
        );
        const content = (read.contents as Record<string, unknown>[] | undefined)?.[0];
        const ui = (content?._meta as { ui?: { csp?: unknown } } | undefined)?.ui;
        return (
          content?.mimeType === 'text/html;profile=mcp-app' &&
          /<title>my-home viewer<\/title>/.test(String(content.text ?? '')) &&
          JSON.stringify(ui?.csp) === '{}'
        );
      },
    );
    await step('show_home answers the apartment and its rooms', async () => {
      const shown = await session.rpc(
        'tools/call',
        { name: 'show_home', arguments: {} },
        CallAnswer,
      );
      const content = shown.structuredContent as { rooms?: unknown[]; focus?: unknown } | undefined;
      return shown.isError !== true && (content?.rooms?.length ?? 0) > 0 && content?.focus === null;
    });
    await step('get_viewer_scene answers the scene of contract 1', async () => {
      const scene = await session.rpc(
        'tools/call',
        { name: 'get_viewer_scene', arguments: {} },
        CallAnswer,
      );
      const content = scene.structuredContent as
        { contract?: unknown; home?: { rooms?: unknown[] } } | undefined;
      return (
        scene.isError !== true && content?.contract === 1 && (content.home?.rooms?.length ?? 0) > 0
      );
    });
  }
  await step('get_home answers the home', async () => {
    const home = await session.rpc('tools/call', { name: 'get_home', arguments: {} }, CallAnswer);
    const content = home.structuredContent as
      { id?: unknown; counts?: { rooms?: number } } | undefined;
    return (
      home.isError !== true && typeof content?.id === 'string' && (content.counts?.rooms ?? 0) > 0
    );
  });
  const lastKey = (await session.keys.cached())?.key ?? '';
  const revoked = await session.keys.revoke();
  await said(revoked ? 'ok' : 'FAIL', 'the key is revoked');
  const refused = await session.request(
    'POST',
    lastKey,
    '{"jsonrpc":"2.0","id":9,"method":"tools/list"}',
  );
  await said(
    refused.status === 401 ? 'ok' : 'FAIL',
    `the revoked key is refused${refused.status === 401 ? '' : ` (HTTP ${refused.status})`}`,
  );
  return failures === 0;
}

export function mcp(deps: () => McpDeps = processMcpDeps): Command {
  return {
    name: 'mcp.sh',
    usage: USAGE,
    async main(args, io) {
      const [envArg, command, ...rest] = args;
      if (!command) throw new UsageError('an environment and a command are needed');
      const site = parseEnvironment(envArg, ['staging', 'production', 'preview']);
      const run = deps();
      const session = new Session(site, run);
      try {
        switch (command) {
          case 'tools': {
            if (rest.length) throw new UsageError('tools takes nothing else');
            io.out(
              `${JSON.stringify((await session.rpc('tools/list', {}, ListAnswer)).tools, null, 2)}\n`,
            );
            return 'ok';
          }
          case 'call': {
            const [tool, argumentsText = '{}', ...extra] = rest;
            if (!tool || extra.length)
              throw new UsageError('call takes a tool and its JSON arguments');
            let parsed: unknown;
            try {
              parsed = JSON.parse(argumentsText);
            } catch {
              parsed = null;
            }
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
              throw new CheckError(`the arguments must be a JSON object: ${argumentsText}`);
            }
            const answer = await session.rpc(
              'tools/call',
              { name: tool, arguments: parsed },
              CallAnswer,
            );
            if (answer.isError === true) {
              io.err(`${answer.content?.[0]?.text ?? ''}\n`);
              return 'http';
            }
            io.out(`${JSON.stringify(answer.structuredContent ?? null, null, 2)}\n`);
            return 'ok';
          }
          case 'key': {
            if (rest.length) throw new UsageError('key takes nothing else');
            io.out(`${await session.keys.key()}\n`);
            return 'ok';
          }
          case 'revoke': {
            if (rest.length) throw new UsageError('revoke takes nothing else');
            if (!(await session.keys.revoke()))
              throw new CheckError(`the api did not confirm the revoke on ${site.host}`);
            return 'ok';
          }
          case 'check': {
            let golden = path.join(REPO, 'apps/api/test/__golden__/mcp-tools.json');
            if (rest[0] === '--golden') {
              if (rest.length !== 2 || !rest[1]) throw new UsageError('--golden takes a file');
              golden = rest[1];
            } else if (rest.length) {
              throw new UsageError(`unexpected '${rest[0]}'`);
            }
            if (!existsSync(golden)) throw new CheckError(`no contract golden at ${golden}`);
            let passed = false;
            try {
              passed = await check(session, site, golden, run, io);
            } finally {
              const cached = session.keys.made ? await session.keys.cached() : null;
              if (cached && !(await session.keys.revoke())) {
                io.err(
                  `mcp.sh: could not revoke the key of this check on ${site.host}: it expires within the hour\n`,
                );
              }
            }
            return passed ? 'ok' : 'error';
          }
          default:
            throw new UsageError(`unknown command '${command}'`);
        }
      } catch (error) {
        if (!(error instanceof LoginAsked)) throw error;
        io.err(
          `mcp.sh: the edge asks for a login on /api/mcp of ${site.host}: its exception is not in place (docs/mcp.md § Access)\n`,
        );
        return 'login';
      }
    },
  };
}
