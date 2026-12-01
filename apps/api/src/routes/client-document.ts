import { lookup } from 'node:dns/promises';
import type { IncomingHttpHeaders } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { ClientMetadataDocument } from '@my-home/shared/access';

export const DOCUMENT_TIMEOUT_MS = 5000;
export const DOCUMENT_MAX_BYTES = 5 * 1024;
export const DOCUMENT_CACHE_MS = 60 * 60 * 1000;
export const DOCUMENT_FAILURE_CACHE_MS = 5 * 60 * 1000;
const CACHE_ENTRIES = 200;

export type ClientDocumentResult =
  | { ok: true; document: ClientMetadataDocument }
  | { ok: false; reason: 'client-unreachable' | 'client-mismatch' };

export interface DocumentResponse {
  statusCode?: number | undefined;
  headers: IncomingHttpHeaders;
  on(event: 'data', listener: (chunk: Buffer) => void): unknown;
  on(event: 'end', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export interface DocumentRequest {
  on(event: 'response', listener: (response: DocumentResponse) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  end(): unknown;
  destroy(): unknown;
}

export interface ClientDocumentDeps {
  resolve?: (host: string) => Promise<string[]>;
  request?: (url: URL, address: string) => DocumentRequest;
  now?: () => number;
  timeoutMs?: number;
}

export interface ClientDocuments {
  fetch(clientId: string): Promise<ClientDocumentResult>;
}

const notPublic = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  notPublic.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
  ['::', 127],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  notPublic.addSubnet(net, prefix, 'ipv6');
}

const mapped = new BlockList();
mapped.addSubnet('::ffff:0:0', 96, 'ipv6');

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  if (family === 6 && mapped.check(address, 'ipv6')) return false;
  return !notPublic.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

export function documentUrl(clientId: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(clientId);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' || url.port !== '') return undefined;
  if (url.username !== '' || url.password !== '' || url.hash !== '') return undefined;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === '' || isIP(host) !== 0) return undefined;
  return url;
}

const systemResolve = async (host: string) =>
  (await lookup(host, { all: true, verbatim: true })).map((entry) => entry.address);

export const pinnedOptions = (url: URL, address: string) => ({
  host: address,
  servername: url.hostname,
  port: 443,
  method: 'GET',
  path: `${url.pathname}${url.search}`,
  headers: { host: url.host, accept: 'application/json' },
  agent: false as const,
});

const pinnedRequest = (url: URL, address: string): DocumentRequest =>
  httpsRequest(pinnedOptions(url, address));

const UNREACHABLE: ClientDocumentResult = { ok: false, reason: 'client-unreachable' };

export function clientDocuments(deps: ClientDocumentDeps = {}): ClientDocuments {
  const resolve = deps.resolve ?? systemResolve;
  const open = deps.request ?? pinnedRequest;
  const now = deps.now ?? Date.now;
  const timeoutMs = deps.timeoutMs ?? DOCUMENT_TIMEOUT_MS;
  const cache = new Map<string, { until: number; result: ClientDocumentResult }>();
  const flying = new Map<string, Promise<ClientDocumentResult>>();

  const body = (url: URL, address: string, deadline: Promise<never>) => {
    let request: DocumentRequest | undefined;
    const read = new Promise<Buffer | undefined>((done) => {
      const sent = open(url, address);
      request = sent;
      sent.on('error', () => done(undefined));
      sent.on('response', (response) => {
        const type = (response.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
        const declared = Number(response.headers['content-length'] ?? 0);
        if (response.statusCode !== 200 || type !== 'application/json') return done(undefined);
        if (declared > DOCUMENT_MAX_BYTES) return done(undefined);
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > DOCUMENT_MAX_BYTES) done(undefined);
          else chunks.push(chunk);
        });
        response.on('end', () => done(Buffer.concat(chunks)));
        response.on('error', () => done(undefined));
      });
      sent.end();
    });
    return Promise.race([read, deadline]).finally(() => request?.destroy());
  };

  const load = async (clientId: string, url: URL): Promise<ClientDocumentResult> => {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_, fail) => {
      timer = setTimeout(() => fail(new Error('timeout')), timeoutMs);
    });
    deadline.catch(() => {});
    try {
      const addresses = await Promise.race([resolve(url.hostname), deadline]);
      if (addresses.length === 0 || !addresses.every(isPublicAddress)) return UNREACHABLE;
      const bytes = await body(url, addresses[0]!, deadline);
      if (!bytes) return UNREACHABLE;
      const parsed = ClientMetadataDocument.safeParse(JSON.parse(bytes.toString('utf8')));
      if (!parsed.success) return UNREACHABLE;
      if (parsed.data.client_id !== clientId) return { ok: false, reason: 'client-mismatch' };
      return { ok: true, document: parsed.data };
    } catch {
      return UNREACHABLE;
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    async fetch(clientId) {
      const url = documentUrl(clientId);
      if (!url) return UNREACHABLE;
      const cached = cache.get(clientId);
      if (cached && cached.until > now()) return cached.result;
      let flight = flying.get(clientId);
      if (!flight) {
        flight = load(clientId, url)
          .then((result) => {
            cache.delete(clientId);
            if (cache.size >= CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
            const ttl = result.ok ? DOCUMENT_CACHE_MS : DOCUMENT_FAILURE_CACHE_MS;
            cache.set(clientId, { until: now() + ttl, result });
            return result;
          })
          .finally(() => flying.delete(clientId));
        flying.set(clientId, flight);
      }
      return flight;
    },
  };
}
