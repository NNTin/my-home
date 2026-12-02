#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const USAGE = `preview-tunnel.mjs <open|close|sweep>

The Cloudflare tunnel of a pull request's preview (docs/deployment.md § The preview of a pull request): one
tunnel and one DNS record per run, on the host PREVIEW_HOST.
  open   creates the tunnel "my-home-preview-<host>", routes PREVIEW_HOST to PREVIEW_SERVICE (http://127.0.0.1:8081)
         and adds the proxied CNAME. Writes the ids to PREVIEW_STATE (preview-tunnel.json) and the tunnel's token,
         which cloudflared runs with, to PREVIEW_TOKEN_FILE (preview-tunnel.token). The token is never printed.
  close  deletes the DNS record and the tunnel named in PREVIEW_STATE. Run it always, also after a failure.
  sweep  deletes every preview tunnel older than PREVIEW_MAX_AGE_MINUTES (60) and its DNS records: what a
         cancelled run left behind. A run lives 30 minutes at most.
Environment: CLOUDFLARE_API_TOKEN (Account: Cloudflare Tunnel edit; Zone: Zone read and DNS edit) and
PREVIEW_HOST, whose zone and account the token is asked for; CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_ZONE_ID
together name them instead. Exit 0 done, 1 Cloudflare refused or a value is missing, 2 usage.`;

export const TUNNEL_PREFIX = 'my-home-preview-';
export const RECORD_COMMENT = 'my-home preview';

const API = 'https://api.cloudflare.com/client/v4';

export function cloudflare({ token, fetcher = fetch }) {
  return async (method, path, body) => {
    const answer = await fetcher(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const json = await answer.json().catch(() => undefined);
    if (!answer.ok || json?.success === false) {
      const errors = (json?.errors ?? []).map((error) => `${error.code} ${error.message}`);
      throw new Error(
        `Cloudflare refused ${method} ${path.replace(/\?.*$/, '')}: HTTP ${answer.status}${errors.length ? ` (${errors.join('; ')})` : ''}`,
      );
    }
    return json?.result;
  };
}

export async function open(call, { account, zone, host, service }) {
  const tunnel = await call('POST', `/accounts/${account}/cfd_tunnel`, {
    name: `${TUNNEL_PREFIX}${host}`,
    config_src: 'cloudflare',
  });
  const state = { tunnelId: tunnel.id, host };
  try {
    await call('PUT', `/accounts/${account}/cfd_tunnel/${tunnel.id}/configurations`, {
      config: { ingress: [{ hostname: host, service }, { service: 'http_status:404' }] },
    });
    const record = await call('POST', `/zones/${zone}/dns_records`, {
      type: 'CNAME',
      name: host,
      content: `${tunnel.id}.cfargotunnel.com`,
      proxied: true,
      ttl: 1,
      comment: RECORD_COMMENT,
    });
    state.recordId = record.id;
  } catch (error) {
    await close(call, { account, zone }, state);
    throw error;
  }
  return { state, token: tunnel.token };
}

export async function close(call, { account, zone }, state) {
  const failures = [];
  const attempt = async (what, run) => {
    try {
      await run();
    } catch (error) {
      failures.push(`${what}: ${error.message}`);
    }
  };
  if (state.recordId) {
    await attempt('the DNS record', () =>
      call('DELETE', `/zones/${zone}/dns_records/${state.recordId}`),
    );
  }
  if (state.tunnelId) {
    await attempt('the tunnel’s connections', () =>
      call('DELETE', `/accounts/${account}/cfd_tunnel/${state.tunnelId}/connections`),
    );
    await attempt('the tunnel', () =>
      call('DELETE', `/accounts/${account}/cfd_tunnel/${state.tunnelId}`),
    );
  }
  return failures;
}

export async function sweep(call, { account, zone, maxAgeMinutes, now = Date.now() }) {
  const tunnels = await call(
    'GET',
    `/accounts/${account}/cfd_tunnel?is_deleted=false&per_page=100`,
  );
  const stale = (tunnels ?? []).filter(
    (tunnel) =>
      tunnel.name?.startsWith(TUNNEL_PREFIX) &&
      now - Date.parse(tunnel.created_at) > maxAgeMinutes * 60_000,
  );
  if (stale.length === 0) return { removed: [], failures: [] };
  const records = await call('GET', `/zones/${zone}/dns_records?type=CNAME&per_page=500`);
  const removed = [];
  const failures = [];
  for (const tunnel of stale) {
    const record = (records ?? []).find(
      (candidate) => candidate.content === `${tunnel.id}.cfargotunnel.com`,
    );
    const failed = await close(
      call,
      { account, zone },
      { tunnelId: tunnel.id, ...(record && { recordId: record.id }) },
    );
    if (failed.length === 0) removed.push(tunnel.name);
    else failures.push(...failed.map((failure) => `${tunnel.name}: ${failure}`));
  }
  return { removed, failures };
}

export async function whereOf(call, host, env = {}) {
  if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_ZONE_ID) {
    return { account: env.CLOUDFLARE_ACCOUNT_ID, zone: env.CLOUDFLARE_ZONE_ID };
  }
  const zones = (await call('GET', '/zones?per_page=50')) ?? [];
  const zone = zones
    .filter((candidate) => host === candidate.name || host.endsWith(`.${candidate.name}`))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (!zone) {
    throw new Error(
      `the token sees no zone for ${host} (it sees: ${zones.map((z) => z.name).join(', ') || 'none'}): give it Zone → Zone → Read and Zone → DNS → Edit on the host's zone`,
    );
  }
  return { account: zone.account.id, zone: zone.id };
}

function need(env, name) {
  const value = env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

async function main(command, env) {
  const call = cloudflare({ token: need(env, 'CLOUDFLARE_API_TOKEN') });
  const host = need(env, 'PREVIEW_HOST');
  const where = await whereOf(call, host, env);
  const stateFile = env.PREVIEW_STATE ?? 'preview-tunnel.json';
  if (command === 'open') {
    const { state, token } = await open(call, {
      ...where,
      host,
      service: env.PREVIEW_SERVICE ?? 'http://127.0.0.1:8081',
    });
    writeFileSync(stateFile, `${JSON.stringify(state)}\n`);
    writeFileSync(env.PREVIEW_TOKEN_FILE ?? 'preview-tunnel.token', token, { mode: 0o600 });
    console.log(`tunnel ${state.tunnelId} routes https://${host}`);
    return 0;
  }
  if (command === 'close') {
    const failures = await close(call, where, JSON.parse(readFileSync(stateFile, 'utf8')));
    for (const failure of failures) console.error(`preview-tunnel: could not delete ${failure}`);
    console.log(failures.length === 0 ? 'tunnel and DNS record deleted' : 'not all was deleted');
    return failures.length === 0 ? 0 : 1;
  }
  const { removed, failures } = await sweep(call, {
    ...where,
    maxAgeMinutes: Number(env.PREVIEW_MAX_AGE_MINUTES ?? 60),
  });
  for (const name of removed) console.log(`swept ${name}`);
  for (const failure of failures) console.error(`preview-tunnel: could not sweep ${failure}`);
  console.log(`${removed.length} stale preview tunnel(s) removed`);
  return failures.length === 0 ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const command = process.argv[2];
  if (command === '--help') {
    console.log(USAGE);
    process.exit(0);
  }
  if (!['open', 'close', 'sweep'].includes(command)) {
    console.error(USAGE);
    process.exit(2);
  }
  try {
    process.exit(await main(command, process.env));
  } catch (error) {
    console.error(`preview-tunnel: ${error.message}`);
    process.exit(1);
  }
}
