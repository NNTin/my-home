import {
  ConsentBody,
  ConsentResponse,
  CONSENT_PAGE,
  expiryDate,
  formatScopeParam,
  isMetadataClientId,
  MCP_PATH,
  OAUTH_PATHS,
  parseScopeParam,
  PendingRequest,
  PendingRequestParams,
  redirectBack,
  redirectUriProblem,
  RegisterClientBody,
  sameRedirectUri,
  SCOPE_NAMES,
  type AuthorizationServerMetadata,
  type AuthorizeError,
  type OAuthErrorCode,
  type ProtectedResourceMetadata,
  type RegisterClientResponse,
  type TokenResponse,
} from '@my-home/shared/access';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { resolveActor } from '../core/actor';
import { clientIp } from '../core/client-ip';
import { mcpResource, type Config } from '../core/config';
import { fails, gone, refused } from '../core/errors';
import { accessStore, type Caller, type ClientRow, type TokenResult } from '../db/access';
import type { Db } from '../db/types';
import { accessOptions, type AccessConfig } from './access';
import type { ClientDocuments } from './client-document';
import { publicPath } from './public-path';

export type OAuthConfig = AccessConfig & Pick<Config, 'env'>;

export interface OAuthDeps {
  documents: ClientDocuments;
  now?: () => Date;
}

const HOUR_MS = 60 * 60 * 1000;
export const REGISTRATIONS = { perIp: 10, inAll: 100 } as const;
export const TOKEN_REQUESTS = { perIp: 300, inAll: 3000 } as const;

const api = (path: string) => path.replace(/^\/api/, '');

export function authorizationServerMetadata(
  config: Pick<Config, 'publicOrigin'>,
): AuthorizationServerMetadata {
  const origin = config.publicOrigin;
  return {
    issuer: origin,
    authorization_endpoint: `${origin}${OAUTH_PATHS.authorize}`,
    token_endpoint: `${origin}${OAUTH_PATHS.token}`,
    registration_endpoint: `${origin}${OAUTH_PATHS.register}`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: true,
    scopes_supported: [...SCOPE_NAMES],
  };
}

export function protectedResourceMetadata(
  config: Pick<Config, 'publicOrigin' | 'environmentName'>,
): ProtectedResourceMetadata {
  return {
    resource: mcpResource(config),
    authorization_servers: [config.publicOrigin],
    bearer_methods_supported: ['header'],
    scopes_supported: [...SCOPE_NAMES],
    resource_name: config.environmentName === 'production' ? 'my-home' : 'my-home (staging)',
  };
}

export const wellKnownRoutes =
  (config: Pick<Config, 'publicOrigin' | 'environmentName'>): FastifyPluginAsync =>
  async (app) => {
    const cached = (reply: FastifyReply) => reply.header('cache-control', 'public, max-age=300');
    const resource = (_: FastifyRequest, reply: FastifyReply) =>
      cached(reply).send(protectedResourceMetadata(config));
    publicPath(app, { url: OAUTH_PATHS.protectedResource, handlers: { GET: resource } });
    publicPath(app, {
      url: `${OAUTH_PATHS.protectedResource}${MCP_PATH}`,
      handlers: { GET: resource },
    });
    publicPath(app, {
      url: OAUTH_PATHS.authorizationServer,
      handlers: { GET: (_, reply) => cached(reply).send(authorizationServerMetadata(config)) },
    });
  };

function rateLimiter(now: () => Date, { perIp, inAll }: { perIp: number; inAll: number }) {
  const byIp = new Map<string, number[]>();
  let all: number[] = [];
  return (ip: string): number | undefined => {
    const at = now().getTime();
    const fresh = (times: number[]) => times.filter((t) => Math.abs(at - t) < HOUR_MS);
    all = fresh(all);
    const own = fresh(byIp.get(ip) ?? []);
    for (const [key, times] of byIp) if (fresh(times).length === 0) byIp.delete(key);
    const oldest = own.length >= perIp ? own[0] : all[0];
    if (own.length >= perIp || all.length >= inAll) {
      return Math.max(1, Math.ceil((oldest! + HOUR_MS - at) / 1000));
    }
    own.push(at);
    all.push(at);
    byIp.set(ip, own);
    return undefined;
  };
}

const oauthError = (
  reply: FastifyReply,
  status: number,
  error: OAuthErrorCode,
  description: string,
) =>
  reply
    .code(status)
    .header('cache-control', 'no-store')
    .send({ error, error_description: description });

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const fields = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const CHALLENGE = /^[A-Za-z0-9_-]{43,128}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;

export const oauthRoutes =
  (db: Db, config: OAuthConfig, deps: OAuthDeps): FastifyPluginAsyncZod =>
  async (app) => {
    const now = deps.now ?? (() => new Date());
    const store = accessStore(db, accessOptions(config, deps.now, app.log));
    const registrations = rateLimiter(now, REGISTRATIONS);
    const tokenRequests = rateLimiter(now, TOKEN_REQUESTS);
    const tooMany = (reply: FastifyReply, wait: number, what: string) =>
      reply
        .code(429)
        .header('retry-after', String(wait))
        .header('cache-control', 'no-store')
        .send({ error: 'too_many_requests', error_description: what });
    const resource = mcpResource(config);

    app.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string' },
      (_request, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))),
    );

    const signedIn = (request: FastifyRequest): Caller | undefined => {
      const { actor, username, source } = resolveActor(request.headers, config);
      if (source === 'identity' || config.env === 'development') return { actor, username };
      return undefined;
    };

    publicPath(app, {
      url: api(OAUTH_PATHS.register),
      handlers: {
        POST: async (request, reply) => {
          const wait = registrations(clientIp(request));
          if (wait !== undefined) return tooMany(reply, wait, 'Too many registrations');
          const parsed = RegisterClientBody.safeParse(request.body);
          if (!parsed.success) {
            const issue = parsed.error.issues[0]!;
            return oauthError(
              reply,
              400,
              'invalid_client_metadata',
              `${issue.path.join('.') || 'body'}: ${issue.message}`,
            );
          }
          for (const uri of parsed.data.redirect_uris) {
            const problem = redirectUriProblem(uri);
            if (problem) {
              return oauthError(reply, 400, 'invalid_redirect_uri', `"${uri}" ${problem}`);
            }
          }
          const client = await store.registerClient({
            name: parsed.data.client_name,
            redirectUris: parsed.data.redirect_uris,
            uri: parsed.data.client_uri,
            logoUri: parsed.data.logo_uri,
          });
          const answer: RegisterClientResponse = {
            client_id: client.clientId,
            client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
            client_name: client.name,
            redirect_uris: client.redirectUris,
            ...(client.uri === null ? {} : { client_uri: client.uri }),
            ...(client.logoUri === null ? {} : { logo_uri: client.logoUri }),
            token_endpoint_auth_method: 'none',
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
          };
          return reply.code(201).header('cache-control', 'no-store').send(answer);
        },
      },
    });

    const answerTokens = (reply: FastifyReply, result: TokenResult) => {
      if (!result.ok) return oauthError(reply, 400, result.error, result.description);
      const answer: TokenResponse = {
        access_token: result.tokens.accessToken,
        token_type: 'Bearer',
        expires_in: result.tokens.expiresIn,
        refresh_token: result.tokens.refreshToken,
        scope: formatScopeParam(result.tokens.scopes),
      };
      return reply.header('cache-control', 'no-store').header('pragma', 'no-cache').send(answer);
    };

    publicPath(app, {
      url: api(OAUTH_PATHS.token),
      handlers: {
        POST: async (request, reply) => {
          const wait = tokenRequests(clientIp(request));
          if (wait !== undefined) return tooMany(reply, wait, 'Too many token requests');
          const body = fields(request.body);
          const clientId = text(body.client_id);
          const asked = text(body.resource);
          if (asked !== undefined && asked !== resource) {
            return oauthError(reply, 400, 'invalid_target', 'The resource is another server');
          }
          if (body.grant_type === 'authorization_code') {
            const [code, verifier, redirectUri] = [
              text(body.code),
              text(body.code_verifier),
              text(body.redirect_uri),
            ];
            if (!clientId || !code || !verifier || !redirectUri) {
              return oauthError(
                reply,
                400,
                'invalid_request',
                'code, code_verifier, redirect_uri and client_id are required',
              );
            }
            if (!VERIFIER.test(verifier)) {
              return oauthError(reply, 400, 'invalid_grant', 'The code_verifier is malformed');
            }
            return answerTokens(
              reply,
              await store.exchangeCode({ code, verifier, redirectUri, clientId }),
            );
          }
          if (body.grant_type === 'refresh_token') {
            const refreshToken = text(body.refresh_token);
            if (!clientId || !refreshToken) {
              return oauthError(
                reply,
                400,
                'invalid_request',
                'refresh_token and client_id are required',
              );
            }
            return answerTokens(reply, await store.refresh({ refreshToken, clientId }));
          }
          return oauthError(
            reply,
            400,
            'unsupported_grant_type',
            'Use authorization_code or refresh_token',
          );
        },
      },
    });

    const knownClient = async (
      clientId: string,
    ): Promise<ClientRow | Extract<AuthorizeError, `client-${string}` | 'unknown-client'>> => {
      if (!isMetadataClientId(clientId)) return (await store.client(clientId)) ?? 'unknown-client';
      const fetched = await deps.documents.fetch(clientId);
      if (!fetched.ok) return fetched.reason;
      const { document } = fetched;
      if (document.redirect_uris.some((uri) => redirectUriProblem(uri) !== undefined)) {
        return 'client-unreachable';
      }
      return store.saveMetadataClient(clientId, {
        name: document.client_name,
        redirectUris: document.redirect_uris,
        uri: document.client_uri,
        logoUri: document.logo_uri,
      });
    };

    app.get(api(OAUTH_PATHS.authorize), async (request, reply) => {
      const fail = (error: AuthorizeError) =>
        reply
          .header('cache-control', 'no-store')
          .redirect(`${CONSENT_PAGE}?error=${encodeURIComponent(error)}`, 302);
      const caller = signedIn(request);
      if (!caller) return fail('not-signed-in');
      const query = fields(request.query);
      const clientId = text(query.client_id);
      if (!clientId) return fail('unknown-client');
      const client = await knownClient(clientId);
      if (typeof client === 'string') return fail(client);
      const redirectUri = text(query.redirect_uri);
      if (!redirectUri || !client.redirectUris.some((uri) => sameRedirectUri(uri, redirectUri))) {
        return fail('redirect-uri');
      }
      if (query.response_type !== 'code') return fail('response-type');
      const challenge = text(query.code_challenge);
      if (query.code_challenge_method !== 'S256' || !challenge || !CHALLENGE.test(challenge)) {
        return fail('pkce');
      }
      if (query.resource !== undefined && query.resource !== resource) return fail('resource');
      const scopes = parseScopeParam(text(query.scope));
      if (!scopes) return fail('scope');
      const state = text(query.state);
      if (state !== undefined && state.length > 2000) return fail('response-type');
      const created = await store.createRequest({
        clientId: client.clientId,
        redirectUri,
        codeChallenge: challenge,
        scopes,
        state,
        username: caller.username,
      });
      return reply
        .header('cache-control', 'no-store')
        .redirect(`${CONSENT_PAGE}?request=${encodeURIComponent(created.id)}`, 302);
    });

    const expired = () => gone('This request has expired or was answered already');

    app.get(
      `${api(OAUTH_PATHS.requests)}/:id`,
      {
        schema: {
          params: PendingRequestParams,
          response: { 200: PendingRequest, ...fails.gone, ...fails.forbidden },
        },
      },
      async (request, reply) => {
        const caller = signedIn(request);
        if (!caller) throw refused('forbidden', 'Sign in to this environment first');
        const found = await store.request(request.params.id, caller);
        if (!found) throw expired();
        return reply.header('cache-control', 'no-store').send({
          id: found.request.id,
          client: {
            name: found.client.name,
            uri: found.client.uri,
            registration: found.client.registration,
          },
          redirectUri: found.request.redirectUri,
          redirectHost: new URL(found.request.redirectUri).host,
          scopes: found.request.scopes,
          expiresAt: found.request.expiresAt.toISOString(),
        });
      },
    );

    const sameOrigin = (request: FastifyRequest) => {
      const origin = text(request.headers.origin);
      if (origin !== undefined) return origin === config.publicOrigin;
      return request.headers['sec-fetch-site'] === 'same-origin';
    };

    const back = (redirectUri: string, params: Parameters<typeof redirectBack>[1]) =>
      redirectBack(redirectUri, { ...params, iss: config.publicOrigin });

    app.post(
      api(OAUTH_PATHS.consent),
      {
        schema: {
          body: ConsentBody,
          response: { 200: ConsentResponse, ...fails.gone, ...fails.forbidden, ...fails.invalid },
        },
      },
      async (request, reply) => {
        if (!sameOrigin(request)) {
          throw refused(
            'forbidden',
            'Consent is given on this environment only. Nothing was granted.',
          );
        }
        const caller = signedIn(request);
        if (!caller) throw refused('forbidden', 'Sign in to this environment first');
        const body = request.body;
        reply.header('cache-control', 'no-store');
        if (body.decision === 'deny') {
          const denied = await store.deny(body.requestId, caller);
          if (!denied) throw expired();
          return {
            redirectTo: back(denied.redirectUri, { error: 'access_denied', state: denied.state }),
          };
        }
        const expiresAt = expiryDate(body, now());
        if (expiresAt !== null && expiresAt.getTime() <= now().getTime()) {
          throw refused('invalid', 'The expiry is in the past. Nothing was granted.', [
            { path: 'expiresAt', message: 'Must be in the future' },
          ]);
        }
        const allowed = await store.allow(body.requestId, caller, {
          scopes: SCOPE_NAMES.filter((name) => body.scopes.includes(name)),
          expiresAt,
        });
        if (!allowed) throw expired();
        return {
          redirectTo: back(allowed.redirectUri, { code: allowed.code, state: allowed.state }),
        };
      },
    );
  };
