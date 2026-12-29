#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import http from 'node:http';
import { pathToFileURL } from 'node:url';

const USAGE = `Stands in for the sign-on in front of my-home, for the temporary cluster of a pull request's checks
(docs/deployment.md § The preview of develop). It keeps the edge's contract, so the checks run as on staging:
- POST /agent-auth/token with a GitHub token of an agent account answers a site token (GitHub is asked whose it is);
- a request with that site token goes to the app as that account (x-authentik-username) with its groups
  (x-authentik-groups, joined by |), without the token;
- the public paths go to the app untouched, each by its exact path, as on the real edge (docs/security.md);
- every other request without a site token is redirected to the sign-on, and never reaches the app.
It keeps no cookie: a site token is the only sign-in.
It logs each request to the app that took 5 s or more, failed, or was given up after 1 s or more (path only).
With EDGE_ARRIVALS it also writes every request to that file as JSON lines, once when it arrives and once when it
closes: the time, Cloudflare's ray, the method and the path (never the query or a header).
Environment: EDGE_UPSTREAM (the app, e.g. http://127.0.0.1:30080), EDGE_PORT (8081), EDGE_AGENT_LOGINS
(nntin-bot; comma separated), EDGE_AGENT_GROUPS (authentik Admins|ao-users), EDGE_SIGN_ON (https://auth.nntin.xyz/), EDGE_TOKEN_SECONDS (3600), EDGE_ARRIVALS.`;

export const PUBLIC_PATHS = [
  '/api/health/live',
  '/api/mcp',
  '/api/oauth/token',
  '/api/oauth/register',
  '/.well-known/oauth-protected-resource',
  '/.well-known/oauth-protected-resource/api/mcp',
  '/.well-known/oauth-authorization-server',
];

const ABANDONED_MS = 1000;
export const CLOUDFLARED_KEEP_ALIVE_MS = 90_000;
export const KEEP_ALIVE_MS = CLOUDFLARED_KEEP_ALIVE_MS + 30_000;

const isPublic = (path) => PUBLIC_PATHS.includes(path);

const bearerOf = (request) => /^Bearer (.+)$/i.exec(request.headers.authorization ?? '')?.[1];

export async function githubLogin(token, api = 'https://api.github.com') {
  const answer = await fetch(`${api}/user`, {
    headers: { authorization: `Bearer ${token}`, 'user-agent': 'my-home edge stand-in' },
  });
  if (answer.status === 401) return undefined;
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`);
  return (await answer.json()).login;
}

export function createEdge({
  upstream,
  logins = ['nntin-bot'],
  groups = ['authentik Admins', 'ao-users'],
  signOn = 'https://auth.nntin.xyz/',
  tokenSeconds = 3600,
  loginOf = githubLogin,
  now = () => Date.now(),
  log = (line) => console.log(line),
  arrive = () => {},
  slowMs = 5000,
}) {
  const target = new URL(upstream);
  const sessions = new Map();

  const json = (response, status, body) => {
    response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    response.end(JSON.stringify(body));
  };

  async function exchange(request, response) {
    const token = bearerOf(request);
    if (!token) return json(response, 401, { error: 'missing_token' });
    let login;
    try {
      login = await loginOf(token);
    } catch {
      return json(response, 502, { error: 'bad_gateway' });
    }
    if (!login || !logins.includes(login)) return json(response, 401, { error: 'invalid_token' });
    const access = randomBytes(32).toString('base64url');
    sessions.set(access, { login, expires: now() + tokenSeconds * 1000 });
    return json(response, 200, {
      access_token: access,
      token_type: 'Bearer',
      expires_in: tokenSeconds,
      host: request.headers.host ?? '',
    });
  }

  function signedInAs(request) {
    const token = bearerOf(request);
    const session = token === undefined ? undefined : sessions.get(token);
    if (!session) return undefined;
    if (session.expires <= now()) {
      sessions.delete(token);
      return undefined;
    }
    return session.login;
  }

  function watch(request, response) {
    const started = now();
    const path = new URL(request.url ?? '/', 'http://edge').pathname;
    response.on('close', () => {
      const ms = now() - started;
      const status = response.headersSent ? response.statusCode : 'no answer';
      const abandoned = !response.writableFinished;
      const failed = typeof status === 'number' && status >= 500;
      if (ms < slowMs && !(abandoned && ms >= ABANDONED_MS) && !failed) return;
      const what = abandoned ? 'gave up' : 'slow';
      log(
        `${new Date(now()).toISOString()} ${what} ${request.method} ${path} ${status} after ${ms} ms`,
      );
    });
  }

  function forward(request, response, login) {
    watch(request, response);
    const headers = { ...request.headers };
    for (const name of Object.keys(headers)) {
      if (name.startsWith('x-authentik-')) delete headers[name];
    }
    if (login !== undefined) {
      delete headers.authorization;
      headers['x-authentik-username'] = login;
      headers['x-authentik-groups'] = groups.join('|');
    }
    headers['x-forwarded-proto'] = 'https';
    const onward = http.request(
      {
        host: target.hostname,
        port: target.port || 80,
        method: request.method,
        path: request.url,
        headers,
      },
      (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      },
    );
    onward.on('error', () => {
      if (response.headersSent) response.destroy();
      else json(response, 502, { error: 'bad_gateway' });
    });
    request.pipe(onward);
  }

  function track(request, response, path) {
    const started = now();
    const ray = String(request.headers['cf-ray'] ?? '');
    const what = { ray, method: request.method, path };
    arrive({ at: started, event: 'arrived', ...what });
    response.on('close', () => {
      const status = response.headersSent ? response.statusCode : 'no answer';
      const abandoned = !response.writableFinished;
      arrive({ at: now(), event: 'closed', ...what, status, ms: now() - started, abandoned });
    });
  }

  const server = http.createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://edge').pathname;
    track(request, response, path);
    if (path === '/agent-auth/token') {
      if (request.method !== 'POST') return json(response, 405, { error: 'method_not_allowed' });
      return void exchange(request, response);
    }
    if (isPublic(path)) return forward(request, response, undefined);
    const login = signedInAs(request);
    if (login !== undefined) return forward(request, response, login);
    response.writeHead(302, { location: signOn, 'cache-control': 'no-store' });
    return response.end();
  });
  server.keepAliveTimeout = KEEP_ALIVE_MS;
  server.headersTimeout = KEEP_ALIVE_MS + 5_000;
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv[2] === '--help') {
    console.log(USAGE);
    process.exit(0);
  }
  const env = process.env;
  if (!env.EDGE_UPSTREAM) {
    console.error(`edge-stand-in: EDGE_UPSTREAM is not set.\n\n${USAGE}`);
    process.exit(2);
  }
  const port = Number(env.EDGE_PORT ?? 8081);
  const arrivals = env.EDGE_ARRIVALS
    ? createWriteStream(env.EDGE_ARRIVALS, { flags: 'a' })
    : undefined;
  createEdge({
    upstream: env.EDGE_UPSTREAM,
    logins: (env.EDGE_AGENT_LOGINS ?? 'nntin-bot').split(',').map((login) => login.trim()),
    groups: (env.EDGE_AGENT_GROUPS ?? 'authentik Admins|ao-users').split('|').map((g) => g.trim()),
    signOn: env.EDGE_SIGN_ON ?? 'https://auth.nntin.xyz/',
    tokenSeconds: Number(env.EDGE_TOKEN_SECONDS ?? 3600),
    ...(arrivals && { arrive: (record) => arrivals.write(`${JSON.stringify(record)}\n`) }),
  }).listen(port, '127.0.0.1', () => {
    console.log(`edge stand-in on http://127.0.0.1:${port} in front of ${env.EDGE_UPSTREAM}`);
  });
}
