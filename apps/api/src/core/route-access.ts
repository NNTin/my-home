import type {
  HTTPMethods,
  onRequestHookHandler,
  preHandlerHookHandler,
  RouteOptions,
} from 'fastify';
import { z } from 'zod';
import manifest from '../../route-access.json' with { type: 'json' };
import { groupsOf, resolveActor } from './actor';
import type { Config } from './config';
import { refused } from './errors';

export const ACCESS = ['public', 'bearer', 'probe', 'signed-in', 'owner'] as const;
export type Access = (typeof ACCESS)[number];

const RouteRule = z.strictObject({
  access: z.enum(ACCESS),
  body: z.enum(['none', 'raw']).optional(),
  response: z.literal('raw').optional(),
});
export type RouteRule = z.infer<typeof RouteRule>;
export type RouteRules = Readonly<Record<string, RouteRule>>;

export const ROUTE_ACCESS: RouteRules = z
  .record(z.string().regex(/^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|ALL) \/\S*$/), RouteRule)
  .parse(manifest);

export const NO_IDENTITY: readonly Access[] = ['public', 'bearer', 'probe'];

const WITH_BODY = new Set<string>(['POST', 'PUT', 'PATCH']);
const CHANGES = new Set<string>(['POST', 'PUT', 'PATCH', 'DELETE']);
const OWN_SITE = new Set<string>(['same-origin', 'none']);

const methodsOf = (method: HTTPMethods | HTTPMethods[]): string[] =>
  (Array.isArray(method) ? method : [method]).map((m) => m.toUpperCase());

export function routeKey(method: HTTPMethods | HTTPMethods[], url: string): string {
  const methods = methodsOf(method);
  return methods.length === 1 ? `${methods[0]} ${url}` : `ALL ${url}`;
}

export function ruleOf(
  rules: RouteRules,
  method: HTTPMethods | HTTPMethods[],
  url: string,
): { key: string; rule: RouteRule | undefined } {
  const key = routeKey(method, url);
  const own = rules[key];
  if (own || key !== `HEAD ${url}`) return { key, rule: own };
  return { key, rule: rules[`GET ${url}`] };
}

const hooks = <T>(value: T | T[] | undefined): T[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

function schemaProblems(route: RouteOptions, rule: RouteRule): string[] {
  const schema = (route.schema ?? {}) as Record<string, unknown>;
  const problems: string[] = [];
  if (route.url.includes(':') && schema.params === undefined)
    problems.push('its URL has parameters but no params schema');
  const takesBody = methodsOf(route.method).some((m) => WITH_BODY.has(m));
  if (takesBody && rule.body === undefined && schema.body === undefined)
    problems.push(
      'it takes a body but has no body schema (or "body": "none" | "raw" in the manifest)',
    );
  if (rule.body !== undefined && schema.body !== undefined)
    problems.push(`it has a body schema, so the manifest's "body": "${rule.body}" is wrong`);
  const response = (schema.response ?? {}) as Record<string, unknown>;
  const success = Object.keys(response).some((code) => /^2(\d\d|xx)$/.test(code));
  if (rule.response === undefined && !success)
    problems.push('it has no 2xx response schema (or "response": "raw" in the manifest)');
  if (rule.response === 'raw' && success)
    problems.push('it has a 2xx response schema, so the manifest\'s "response": "raw" is wrong');
  return problems;
}

export interface RouteAccessOptions {
  rules?: RouteRules;
  config: Pick<Config, 'agentUsernames' | 'identityRequired' | 'publicOrigin' | 'requiredGroups'>;
}

export function routeAccess({ rules = ROUTE_ACCESS, config }: RouteAccessOptions) {
  const requireIdentity: onRequestHookHandler = (request, _reply, done) => {
    if (resolveActor(request.headers, config).source !== 'identity') {
      done(refused('forbidden', 'This route needs a signed-in identity'));
      return;
    }
    done();
  };

  const inGroup: onRequestHookHandler = (request, _reply, done) => {
    const identified = resolveActor(request.headers, config).source === 'identity';
    const groups = groupsOf(request.headers);
    if (identified && !config.requiredGroups.some((group) => groups.includes(group))) {
      done(refused('forbidden', 'This identity is in none of the groups this site admits'));
      return;
    }
    done();
  };

  const ownSite: onRequestHookHandler = (request, _reply, done) => {
    const site = request.headers['sec-fetch-site'];
    const origin = request.headers.origin;
    if (
      (typeof site === 'string' && !OWN_SITE.has(site)) ||
      (typeof origin === 'string' && origin !== config.publicOrigin)
    ) {
      done(refused('forbidden', `A change is made from ${config.publicOrigin} only`));
      return;
    }
    done();
  };

  const ownerOnly: preHandlerHookHandler = (request, _reply, done) => {
    if (resolveActor(request.headers, config).actor !== 'owner') {
      done(refused('forbidden', 'Only the owner may do this, not an agent'));
      return;
    }
    done();
  };

  return (route: RouteOptions) => {
    const { key, rule } = ruleOf(rules, route.method, route.url);
    if (!rule) {
      throw new Error(
        `The route ${key} is not in apps/api/route-access.json: declare who may call it (docs/security.md)`,
      );
    }
    if (!route.url.startsWith('/api/') && !route.url.startsWith('/.well-known/'))
      throw new Error(
        `The route ${key} is outside /api and /.well-known: the web image never sends it`,
      );
    const problems = schemaProblems(route, rule);
    if (problems.length > 0)
      throw new Error(`The route ${key}: ${problems.join('; ')} (docs/security.md)`);
    const signedIn = !NO_IDENTITY.includes(rule.access);
    if (signedIn && config.requiredGroups.length > 0)
      route.onRequest = [inGroup, ...hooks(route.onRequest)];
    if (config.identityRequired && signedIn) {
      const changes = methodsOf(route.method).some((m) => CHANGES.has(m));
      route.onRequest = [requireIdentity, ...(changes ? [ownSite] : []), ...hooks(route.onRequest)];
    }
    if (rule.access === 'owner') route.preHandler = [...hooks(route.preHandler), ownerOnly];
  };
}
