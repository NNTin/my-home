import { EventEmitter } from 'node:events';
import type { IncomingHttpHeaders } from 'node:http';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clientDocuments,
  DOCUMENT_CACHE_MS,
  DOCUMENT_FAILURE_CACHE_MS,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_TIMEOUT_MS,
  documentUrl,
  isPublicAddress,
  pinnedOptions,
  type DocumentRequest,
} from '../src/routes/client-document';

const CLIENT_ID = 'https://client.test/oauth/client.json';
const PUBLIC = '93.184.216.34';
const UNREACHABLE = { ok: false, reason: 'client-unreachable' };
const document = (overrides: Record<string, unknown> = {}) => ({
  client_id: CLIENT_ID,
  client_name: 'Fixture client',
  redirect_uris: ['https://client.test/callback'],
  ...overrides,
});

interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  chunks: string[];
}
type Serve = (path: string, headers: IncomingHttpHeaders) => Answer | 'never';

const json = (body: unknown, status = 200): Answer => ({
  status,
  headers: { 'content-type': 'application/json; charset=utf-8' },
  chunks: [JSON.stringify(body)],
});

describe("the fetch of a client's metadata document", () => {
  let serve: Serve;
  let hits: string[];
  let sent: IncomingHttpHeaders[];
  let lookups: string[];
  let dialled: string[];
  let destroyed: number;
  let answers: string[][];
  let clock: number;

  const fixture = (url: URL, address: string): DocumentRequest => {
    dialled.push(address);
    const headers = { host: url.host, accept: 'application/json' };
    const request = new EventEmitter();
    let open = true;
    return Object.assign(request, {
      end() {
        const path = `${url.pathname}${url.search}`;
        hits.push(path);
        sent.push(headers);
        const answer = serve(path, headers);
        if (answer === 'never') return;
        queueMicrotask(() => {
          if (!open) return;
          const body = Readable.from(
            answer.chunks.map((chunk) => Buffer.from(chunk)),
            { objectMode: false },
          );
          request.emit(
            'response',
            Object.assign(body, { statusCode: answer.status, headers: answer.headers }),
          );
        });
      },
      destroy() {
        open = false;
        destroyed++;
      },
    });
  };
  const documents = () =>
    clientDocuments({
      resolve: async (host) => {
        lookups.push(host);
        return answers.shift() ?? [PUBLIC];
      },
      request: fixture,
      now: () => clock,
    });

  beforeEach(() => {
    hits = [];
    sent = [];
    lookups = [];
    dialled = [];
    destroyed = 0;
    answers = [];
    clock = 1_000_000;
    serve = () => json(document());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads a valid document, connects to the address it checked and sends no credentials', async () => {
    expect(await documents().fetch(CLIENT_ID)).toEqual({ ok: true, document: document() });
    expect(lookups).toEqual(['client.test']);
    expect(dialled).toEqual([PUBLIC]);
    expect(hits).toEqual(['/oauth/client.json']);
    expect(sent).toEqual([{ host: 'client.test', accept: 'application/json' }]);
    expect(destroyed).toBe(1);
  });

  it('keeps a valid document for an hour and a failure for five minutes', async () => {
    const docs = documents();
    await docs.fetch(CLIENT_ID);
    clock += DOCUMENT_CACHE_MS - 1;
    expect((await docs.fetch(CLIENT_ID)).ok).toBe(true);
    expect(hits).toHaveLength(1);
    clock += 2;
    serve = () => json({}, 500);
    expect(await docs.fetch(CLIENT_ID)).toEqual(UNREACHABLE);
    expect(hits).toHaveLength(2);
    serve = () => json(document());
    clock += DOCUMENT_FAILURE_CACHE_MS - 1;
    expect(await docs.fetch(CLIENT_ID)).toEqual(UNREACHABLE);
    expect(hits).toHaveLength(2);
    clock += 2;
    expect((await docs.fetch(CLIENT_ID)).ok).toBe(true);
    expect(hits).toHaveLength(3);
  });

  it('fetches the same address once at a time', async () => {
    const docs = documents();
    const all = await Promise.all([
      docs.fetch(CLIENT_ID),
      docs.fetch(CLIENT_ID),
      docs.fetch(CLIENT_ID),
    ]);
    expect(all.every((result) => result.ok)).toBe(true);
    expect(lookups).toHaveLength(1);
    expect(hits).toHaveLength(1);
  });

  it.each([
    ['plain http', 'http://client.test/client.json'],
    ['another port', 'https://client.test:8443/client.json'],
    ['an IPv4 literal', 'https://93.184.216.34/client.json'],
    ['a private IPv4 literal', 'https://192.168.1.10/client.json'],
    ['an IPv6 literal', 'https://[2606:2800:220:1::1]/client.json'],
    ['credentials', 'https://user:secret@client.test/client.json'],
    ['a fragment', 'https://client.test/client.json#part'],
    ['no address at all', 'not a url'],
  ])('refuses %s without resolving or fetching', async (_, clientId) => {
    expect(documentUrl(clientId)).toBeUndefined();
    expect(await documents().fetch(clientId)).toEqual(UNREACHABLE);
    expect(lookups).toEqual([]);
    expect(hits).toEqual([]);
  });

  it.each([
    ['loopback', ['127.0.0.1']],
    ['private', ['10.1.2.3']],
    ['private (172.16/12)', ['172.20.0.1']],
    ['private (192.168/16)', ['192.168.0.10']],
    ['link-local', ['169.254.169.254']],
    ['carrier-grade NAT', ['100.64.0.1']],
    ['unspecified', ['0.0.0.0']],
    ['IPv6 loopback', ['::1']],
    ['IPv6 link-local', ['fe80::1']],
    ['unique-local', ['fd12:3456::1']],
    ['IPv4-mapped', ['::ffff:10.0.0.1']],
    ['IPv4-mapped public', ['::ffff:93.184.216.34']],
    ['NAT64', ['64:ff9b::a00:1']],
    ['one private address among public ones', [PUBLIC, '10.0.0.1']],
    ['no address', []],
  ])('refuses a host that resolves to a %s address, with nothing fetched', async (_, addresses) => {
    answers = [addresses];
    expect(await documents().fetch(CLIENT_ID)).toEqual(UNREACHABLE);
    expect(lookups).toEqual(['client.test']);
    expect(dialled).toEqual([]);
    expect(hits).toEqual([]);
  });

  it('is not rebound: one lookup per fetch, and a later private answer is refused', async () => {
    answers = [[PUBLIC], ['127.0.0.1']];
    const docs = documents();
    expect((await docs.fetch(CLIENT_ID)).ok).toBe(true);
    expect(lookups).toHaveLength(1);
    expect(dialled).toEqual([PUBLIC]);
    clock += DOCUMENT_CACHE_MS + 1;
    expect(await docs.fetch(CLIENT_ID)).toEqual(UNREACHABLE);
    expect(lookups).toHaveLength(2);
    expect(dialled).toEqual([PUBLIC]);
    expect(hits).toHaveLength(1);
  });

  it('follows no redirect: a 3xx is no document, and its target is not fetched', async () => {
    serve = (path) =>
      path === '/elsewhere'
        ? json(document())
        : { status: 302, headers: { location: '/elsewhere' }, chunks: [] };
    expect(await documents().fetch(CLIENT_ID)).toEqual(UNREACHABLE);
    expect(hits).toEqual(['/oauth/client.json']);
  });

  it('refuses a body over 5 KB, declared or not', async () => {
    const big = JSON.stringify(
      document({ client_name: 'x'.repeat(100), padding: 'p'.repeat(DOCUMENT_MAX_BYTES) }),
    );
    serve = () => ({
      status: 200,
      headers: { 'content-type': 'application/json', 'content-length': String(big.length) },
      chunks: [big],
    });
    expect(await documents().fetch(CLIENT_ID)).toEqual(UNREACHABLE);
    serve = () => ({
      status: 200,
      headers: { 'content-type': 'application/json' },
      chunks: [big.slice(0, 3000), big.slice(3000)],
    });
    expect(await documents().fetch(`${CLIENT_ID}?chunked`)).toEqual(UNREACHABLE);
    expect(destroyed).toBe(2);
    const small = JSON.stringify(document({ padding: 'p'.repeat(4000) }));
    serve = () => ({
      status: 200,
      headers: { 'content-type': 'application/json' },
      chunks: [small.slice(0, 2000), small.slice(2000)],
    });
    expect((await documents().fetch(CLIENT_ID)).ok).toBe(true);
  });

  it('refuses an answer slower than five seconds, and ends the request', async () => {
    vi.useFakeTimers();
    serve = () => 'never';
    const pending = documents().fetch(CLIENT_ID);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(DOCUMENT_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual(UNREACHABLE);
    expect(hits).toHaveLength(1);
    expect(destroyed).toBe(1);
  });

  it('refuses a resolver slower than five seconds, with nothing fetched', async () => {
    vi.useFakeTimers();
    const docs = clientDocuments({
      resolve: () => new Promise(() => {}),
      request: fixture,
      now: () => clock,
    });
    const pending = docs.fetch(CLIENT_ID);
    await vi.advanceTimersByTimeAsync(DOCUMENT_TIMEOUT_MS);
    expect(await pending).toEqual(UNREACHABLE);
    expect(dialled).toEqual([]);
  });

  it('refuses a connection that fails', async () => {
    const docs = clientDocuments({
      resolve: async () => [PUBLIC],
      request: () => {
        const request = new EventEmitter();
        return Object.assign(request, {
          end: () => queueMicrotask(() => request.emit('error', new Error('ECONNREFUSED'))),
          destroy: () => {},
        });
      },
    });
    expect(await docs.fetch(CLIENT_ID)).toEqual(UNREACHABLE);
  });

  it('refuses what is not JSON, not 200 or not a client document', async () => {
    serve = () => ({
      status: 200,
      headers: { 'content-type': 'text/html' },
      chunks: [JSON.stringify(document())],
    });
    expect(await documents().fetch(`${CLIENT_ID}?html`)).toEqual(UNREACHABLE);
    serve = () => ({
      status: 200,
      headers: { 'content-type': 'application/json' },
      chunks: ['{ not json'],
    });
    expect(await documents().fetch(`${CLIENT_ID}?broken`)).toEqual(UNREACHABLE);
    serve = () => json({}, 404);
    expect(await documents().fetch(`${CLIENT_ID}?missing`)).toEqual(UNREACHABLE);
    serve = () => json({ client_id: `${CLIENT_ID}?shape`, client_name: 'No redirect addresses' });
    expect(await documents().fetch(`${CLIENT_ID}?shape`)).toEqual(UNREACHABLE);
  });

  it('refuses a document that names another client', async () => {
    serve = () => json(document({ client_id: 'https://other.test/client.json' }));
    expect(await documents().fetch(CLIENT_ID)).toEqual({ ok: false, reason: 'client-mismatch' });
  });

  it('dials the checked address itself, and names the host only for TLS and the Host header', () => {
    expect(pinnedOptions(new URL(`${CLIENT_ID}?v=2`), PUBLIC)).toEqual({
      host: PUBLIC,
      servername: 'client.test',
      port: 443,
      method: 'GET',
      path: '/oauth/client.json?v=2',
      headers: { host: 'client.test', accept: 'application/json' },
      agent: false,
    });
  });

  it('knows which addresses are public', () => {
    for (const address of [PUBLIC, '8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '2a00:1450::1']) {
      expect(isPublicAddress(address), address).toBe(true);
    }
    for (const address of [
      '127.0.0.1',
      '10.0.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.0.1',
      '100.127.255.255',
      '224.0.0.1',
      '255.255.255.255',
      '::',
      '::1',
      'fe80::1',
      'fc00::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '2001:db8::1',
      '2002:c0a8:1::1',
      'client.test',
      '',
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });
});
