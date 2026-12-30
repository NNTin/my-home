import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../test-fixtures/property';
import { REDIRECT_PARAMS, redirectBack, redirectUriProblem, sameRedirectUri } from './api';

interface Parts {
  scheme: 'https' | 'http';
  host: string;
  port: string;
  path: string;
  query: string;
}

const build = ({ scheme, host, port, path, query }: Parts) =>
  `${scheme}://${host}${port ? `:${port}` : ''}${path}${query ? `?${query}` : ''}`;

const port = fc.oneof(fc.constant(''), fc.integer({ min: 1, max: 65535 }).map(String));
const query = fc.oneof(
  fc.constant(''),
  fc
    .webQueryParameters()
    .filter((q) => !REDIRECT_PARAMS.some((name) => q.split(/[&=]/).includes(name))),
  fc.constantFrom('a=b+c', 'flag', 'x=1&x=2', 'next=%2Fhome', 'q=%E2%9C%93'),
);
const path = fc.oneof(
  fc.constant(''),
  fc.constant('/'),
  fc.webPath().filter((p) => p.startsWith('/')),
);

const httpsParts = fc.record({
  scheme: fc.constant('https' as const),
  host: fc.domain(),
  port,
  path,
  query,
});
const loopbackParts = fc.record({
  scheme: fc.constant('http' as const),
  host: fc.constantFrom('localhost', '127.0.0.1'),
  port,
  path,
  query,
});

const valid = (parts: fc.Arbitrary<Parts>) =>
  parts.filter(
    (p) => redirectUriProblem(build(p)) === undefined && build(p) === new URL(build(p)).href,
  );

const registered = fc.oneof(valid(httpsParts), valid(loopbackParts)).map(build);

const swapLoopback = (host: string) =>
  host === 'localhost' ? '127.0.0.1' : host === '127.0.0.1' ? '[::1]' : 'localhost';

type Mutation = (parts: Parts, uri: string) => string;
const MUTATIONS: Record<string, Mutation> = {
  'host case': (p) => build({ ...p, host: p.host.toUpperCase() }),
  userinfo: (p) => build({ ...p, host: `user:secret@${p.host}` }),
  'dot dot': (p) => build({ ...p, path: `/x/%2e%2e${p.path || '/'}` }),
  'trailing dot': (p) => build({ ...p, host: `${p.host}.` }),
  'other loopback': (p) => build({ ...p, host: swapLoopback(p.host) }),
  idn: (p) => build({ ...p, host: `bücher.${p.host}` }),
  scheme: (p) => build({ ...p, scheme: p.scheme === 'https' ? 'http' : 'https' }),
  fragment: (_p, uri) => `${uri}#frag`,
  'more query': (p) => build({ ...p, query: p.query ? `${p.query}&extra=1` : 'extra=1' }),
  path: (p) => build({ ...p, path: `${p.path.replace(/\/$/, '')}/more` }),
};

const partsOf = (uri: string): Parts => {
  const url = new URL(uri);
  return {
    scheme: url.protocol === 'https:' ? 'https' : 'http',
    host: url.hostname,
    port: url.port,
    path: uri.slice(uri.indexOf(url.host) + url.host.length).split('?')[0] ?? '',
    query: url.search.slice(1),
  };
};

describe('matching a redirect address', () => {
  it('is reflexive for every valid address', async () => {
    await fc.assert(
      fc.property(registered, (uri) => {
        expect(sameRedirectUri(uri, uri)).toBe(true);
      }),
      propertyConfig('pure'),
    );
  });

  it('never matches another protocol or host, a fragment or a user name, and https only exactly', async () => {
    const given = fc
      .tuple(registered, fc.constantFrom(...Object.keys(MUTATIONS)), port, fc.boolean())
      .map(([uri, name, newPort, movePort]) => {
        const parts = partsOf(uri);
        const mutate = MUTATIONS[name] ?? (() => uri);
        return { uri, given: movePort ? build({ ...parts, port: newPort }) : mutate(parts, uri) };
      });
    await fc.assert(
      fc.property(
        given,
        fc.webUrl({ withFragments: true, withQueryParameters: true }),
        ({ uri, given: mutated }, random) => {
          for (const candidate of [mutated, random]) {
            if (!sameRedirectUri(uri, candidate)) continue;
            const [a, b] = [new URL(uri), new URL(candidate)];
            expect(b.protocol).toBe(a.protocol);
            expect(b.hostname).toBe(a.hostname);
            expect(candidate.includes('#')).toBe(false);
            expect(`${b.username}${b.password}`).toBe('');
            if (a.protocol === 'https:') expect(candidate).toBe(uri);
            else expect(build({ ...partsOf(uri), port: b.port })).toBe(candidate);
          }
        },
      ),
      propertyConfig('pure'),
    );
  });

  it('matches a loopback address on its default port, written or not, and the host only as registered', () => {
    expect(sameRedirectUri('http://localhost:1/', 'http://localhost:80/')).toBe(true);
    expect(sameRedirectUri('http://localhost:80/', 'http://localhost:1/')).toBe(true);
    expect(sameRedirectUri('http://127.0.0.1/cb', 'http://127.0.0.1:80/cb')).toBe(true);
    expect(sameRedirectUri('http://localhost:1/', 'http://LOCALHOST:80/')).toBe(false);
    expect(sameRedirectUri('http://localhost:1/', 'http://localhost:99999/')).toBe(false);
    expect(sameRedirectUri('http://localhost:1/', 'http://user@localhost:80/')).toBe(false);
  });

  it('matches a loopback address on any port, and nothing else that differs from it', async () => {
    await fc.assert(
      fc.property(
        valid(loopbackParts),
        port,
        fc.constantFrom(...Object.keys(MUTATIONS)),
        (parts, newPort, name) => {
          const uri = build(parts);
          expect(sameRedirectUri(uri, build({ ...parts, port: newPort }))).toBe(true);
          const mutated = MUTATIONS[name]?.(parts, uri) ?? uri;
          if (mutated !== uri) expect(sameRedirectUri(uri, mutated), mutated).toBe(false);
        },
      ),
      propertyConfig('pure'),
    );
  });

  it('matches an https address only exactly', async () => {
    await fc.assert(
      fc.property(
        valid(httpsParts),
        port,
        fc.constantFrom(...Object.keys(MUTATIONS)),
        (parts, newPort, name) => {
          const uri = build(parts);
          const moved = build({ ...parts, port: newPort });
          expect(sameRedirectUri(uri, moved)).toBe(moved === uri);
          const mutated = MUTATIONS[name]?.(parts, uri) ?? uri;
          expect(sameRedirectUri(uri, mutated)).toBe(mutated === uri);
        },
      ),
      propertyConfig('pure'),
    );
  });
});

describe('the address the answer goes back to', () => {
  const value = fc.oneof(fc.string(), fc.constantFrom('a&b=c', '#x', 'ü', '', '?', '%41'));
  const params = fc.record(
    {
      code: value,
      state: fc.option(value, { nil: null }),
      iss: value,
      error: value,
      error_description: value,
    },
    { requiredKeys: [] },
  );

  it('keeps the origin, path and query, and adds every parameter exactly once', async () => {
    await fc.assert(
      fc.property(registered, params, (uri, added) => {
        const back = redirectBack(uri, added);
        expect(back.startsWith(uri)).toBe(true);
        const [was, now] = [new URL(uri), new URL(back)];
        expect(now.origin).toBe(was.origin);
        expect(now.pathname).toBe(was.pathname);
        expect(now.hash).toBe('');
        for (const name of new Set(was.searchParams.keys()))
          expect(now.searchParams.getAll(name)).toEqual(was.searchParams.getAll(name));
        for (const name of REDIRECT_PARAMS) {
          const given = added[name];
          expect(now.searchParams.getAll(name)).toEqual(typeof given === 'string' ? [given] : []);
        }
      }),
      propertyConfig('pure'),
    );
  });
});
