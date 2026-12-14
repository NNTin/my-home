import { z } from 'zod';
import { ScopeName } from './scopes';

export const MCP_PATH = '/api/mcp';
export const OAUTH_PATHS = {
  authorize: '/api/oauth/authorize',
  token: '/api/oauth/token',
  register: '/api/oauth/register',
  consent: '/api/oauth/consent',
  requests: '/api/oauth/requests',
  protectedResource: '/.well-known/oauth-protected-resource',
  authorizationServer: '/.well-known/oauth-authorization-server',
} as const;
export const CONSENT_PAGE = '/connect/allow';

export const TOKEN_PREFIX = { access: 'mha_', refresh: 'mhr_', key: 'mhk_' } as const;

const Timestamp = z.iso.datetime({ offset: true });

export const GrantKind = z.enum(['connection', 'key']);
export type GrantKind = z.infer<typeof GrantKind>;

export const GrantState = z.enum(['active', 'expired', 'revoked']);
export type GrantState = z.infer<typeof GrantState>;

export const ClientRegistration = z.enum(['dynamic', 'metadata']);
export type ClientRegistration = z.infer<typeof ClientRegistration>;

export const ExpiresIn = z.enum(['never', '1h', '1d', '7d', '30d', '90d']);
export type ExpiresIn = z.infer<typeof ExpiresIn>;

export const CONNECTION_LIFETIMES = ['never', '7d', '30d', '90d'] as const satisfies ExpiresIn[];
export const DEFAULT_CONNECTION_LIFETIME = '30d' satisfies (typeof CONNECTION_LIFETIMES)[number];
export const KEY_LIFETIMES = ['never', '1d', '7d', '30d', '90d'] as const satisfies ExpiresIn[];

const HOUR_MS = 60 * 60 * 1000;
const LIFETIME_MS: Record<Exclude<ExpiresIn, 'never'>, number> = {
  '1h': HOUR_MS,
  '1d': 24 * HOUR_MS,
  '7d': 7 * 24 * HOUR_MS,
  '30d': 30 * 24 * HOUR_MS,
  '90d': 90 * 24 * HOUR_MS,
};

export interface Expiry {
  expiresIn?: ExpiresIn | undefined;
  expiresAt?: string | undefined;
}

export function expiryDate(expiry: Expiry, now: Date): Date | null {
  if (expiry.expiresAt !== undefined) return new Date(expiry.expiresAt);
  if (expiry.expiresIn === undefined || expiry.expiresIn === 'never') return null;
  return new Date(now.getTime() + LIFETIME_MS[expiry.expiresIn]);
}

const oneExpiry = (value: Expiry) =>
  (value.expiresIn === undefined) !== (value.expiresAt === undefined);
const ONE_EXPIRY = { message: 'Give expiresIn or expiresAt, one of them', path: ['expiresIn'] };

const GrantName = z.string().trim().min(1).max(100);

export const GrantClient = z.strictObject({
  id: z.string(),
  name: z.string(),
  uri: z.string().nullable(),
  registration: ClientRegistration,
});
export type GrantClient = z.infer<typeof GrantClient>;

export const GrantRevocation = z.strictObject({ at: Timestamp, by: z.string() });
export type GrantRevocation = z.infer<typeof GrantRevocation>;

const grantFields = {
  id: z.uuid(),
  name: z.string(),
  grantedBy: z.strictObject({
    username: z.string().nullable(),
    actor: z.enum(['owner', 'agent']),
  }),
  mine: z.boolean(),
  scopes: z.array(ScopeName),
  createdAt: Timestamp,
  expiresAt: Timestamp.nullable(),
  lastAccessAt: Timestamp.nullable(),
  lastTool: z.string().nullable(),
  state: GrantState,
  revoked: GrantRevocation.nullable(),
};

export const Grant = z
  .discriminatedUnion('kind', [
    z.strictObject({ ...grantFields, kind: z.literal('connection'), client: GrantClient }),
    z.strictObject({ ...grantFields, kind: z.literal('key'), keyPrefix: z.string() }),
  ])
  .refine((grant) => (grant.state === 'revoked') === (grant.revoked !== null), {
    message: 'A grant is revoked exactly when it has a revocation',
    path: ['revoked'],
  });
export type Grant = z.infer<typeof Grant>;

export const ListGrantsResponse = z.strictObject({ items: z.array(Grant) });
export type ListGrantsResponse = z.infer<typeof ListGrantsResponse>;

export const GrantParams = z.object({ id: z.uuid() });

const Scopes = z.array(ScopeName).min(1, 'Choose at least one scope');

export const CreateKeyBody = z
  .strictObject({
    name: GrantName,
    scopes: Scopes,
    expiresIn: ExpiresIn.optional(),
    expiresAt: Timestamp.optional(),
  })
  .refine(oneExpiry, ONE_EXPIRY);
export type CreateKeyBody = z.infer<typeof CreateKeyBody>;

export const CreateKeyResponse = z.strictObject({ grant: Grant, key: z.string() });
export type CreateKeyResponse = z.infer<typeof CreateKeyResponse>;

export const PendingRequestParams = z.object({ id: z.string().min(1).max(100) });

export const PendingRequest = z.strictObject({
  id: z.string(),
  client: z.strictObject({
    name: z.string(),
    uri: z.string().nullable(),
    registration: ClientRegistration,
  }),
  redirectUri: z.string(),
  redirectHost: z.string(),
  scopes: z.array(ScopeName),
  expiresAt: Timestamp,
});
export type PendingRequest = z.infer<typeof PendingRequest>;

export const ConsentBody = z.discriminatedUnion('decision', [
  z
    .strictObject({
      requestId: z.string().min(1).max(100),
      decision: z.literal('allow'),
      scopes: Scopes,
      expiresIn: z.enum(CONNECTION_LIFETIMES).optional(),
      expiresAt: Timestamp.optional(),
    })
    .refine(oneExpiry, ONE_EXPIRY),
  z.strictObject({ requestId: z.string().min(1).max(100), decision: z.literal('deny') }),
]);
export type ConsentBody = z.infer<typeof ConsentBody>;

export const ConsentResponse = z.strictObject({ redirectTo: z.string() });
export type ConsentResponse = z.infer<typeof ConsentResponse>;

export const AUTHORIZE_ERRORS = {
  'not-signed-in': 'You are not signed in to this environment.',
  'unknown-client': 'The program is not registered here.',
  'client-unreachable': "The client's description cannot be reached at the given address.",
  'client-mismatch': "The client's description names another client.",
  'redirect-uri': 'The return address is not one the program registered.',
  'response-type': 'The program asked for something other than an authorization code.',
  pkce: 'The program did not send a PKCE challenge with the method S256.',
  resource: 'The program asked for access to another server.',
  scope: 'The program asked for a permission this environment does not have.',
  expired: 'The request has expired or was answered already.',
} as const;
export const NOTHING_GRANTED = 'Nothing was granted.';

export const AuthorizeError = z.enum(
  Object.keys(AUTHORIZE_ERRORS) as [keyof typeof AUTHORIZE_ERRORS],
);
export type AuthorizeError = z.infer<typeof AuthorizeError>;

export const AuthorizationServerMetadata = z.strictObject({
  issuer: z.string(),
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
  registration_endpoint: z.string(),
  response_types_supported: z.array(z.string()),
  grant_types_supported: z.array(z.string()),
  code_challenge_methods_supported: z.array(z.string()),
  token_endpoint_auth_methods_supported: z.array(z.string()),
  client_id_metadata_document_supported: z.boolean(),
  scopes_supported: z.array(z.string()),
});
export type AuthorizationServerMetadata = z.infer<typeof AuthorizationServerMetadata>;

export const ProtectedResourceMetadata = z.strictObject({
  resource: z.string(),
  authorization_servers: z.array(z.string()),
  bearer_methods_supported: z.array(z.string()),
  scopes_supported: z.array(z.string()),
  resource_name: z.string(),
});
export type ProtectedResourceMetadata = z.infer<typeof ProtectedResourceMetadata>;

const ClientName = z.string().trim().min(1).max(100);
const RedirectUris = z.array(z.string().min(1).max(2000)).min(1).max(10);
const isHttps = (value: string) => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};
const OptionalUri = z.preprocess(
  (value) =>
    typeof value === 'string' && value.length <= 2000 && isHttps(value) ? value : undefined,
  z.string().optional(),
);

export const RegisterClientBody = z.object({
  client_name: ClientName,
  redirect_uris: RedirectUris,
  client_uri: OptionalUri,
  logo_uri: OptionalUri,
});
export type RegisterClientBody = z.infer<typeof RegisterClientBody>;

export const RegisterClientResponse = z.strictObject({
  client_id: z.string(),
  client_id_issued_at: z.number().int(),
  client_name: z.string(),
  redirect_uris: z.array(z.string()),
  client_uri: z.string().optional(),
  logo_uri: z.string().optional(),
  token_endpoint_auth_method: z.literal('none'),
  grant_types: z.array(z.string()),
  response_types: z.array(z.string()),
});
export type RegisterClientResponse = z.infer<typeof RegisterClientResponse>;

export const ClientMetadataDocument = z.object({
  client_id: z.string().min(1).max(2000),
  client_name: ClientName,
  redirect_uris: RedirectUris,
  client_uri: OptionalUri,
  logo_uri: OptionalUri,
});
export type ClientMetadataDocument = z.infer<typeof ClientMetadataDocument>;

export const TokenResponse = z.strictObject({
  access_token: z.string(),
  token_type: z.literal('Bearer'),
  expires_in: z.number().int().nonnegative(),
  refresh_token: z.string(),
  scope: z.string(),
});
export type TokenResponse = z.infer<typeof TokenResponse>;

export const OAuthErrorCode = z.enum([
  'invalid_request',
  'invalid_client',
  'invalid_grant',
  'unsupported_grant_type',
  'invalid_client_metadata',
  'invalid_redirect_uri',
  'invalid_target',
]);
export type OAuthErrorCode = z.infer<typeof OAuthErrorCode>;

export const OAuthError = z.strictObject({
  error: OAuthErrorCode,
  error_description: z.string(),
});
export type OAuthError = z.infer<typeof OAuthError>;

export const REDIRECT_PARAMS = ['code', 'state', 'iss', 'error', 'error_description'] as const;

const isLoopback = (url: URL) => url.hostname === 'localhost' || url.hostname === '127.0.0.1';

export function redirectUriProblem(uri: string): string | undefined {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return 'is not an address';
  }
  if (uri.includes('#')) return 'must not have a fragment';
  if (url.username !== '' || url.password !== '') return 'must not carry a user name or password';
  const reserved = REDIRECT_PARAMS.find((name) => url.searchParams.has(name));
  if (reserved) return `must not carry "${reserved}" in its query: the answer adds it`;
  if (url.protocol === 'https:') return undefined;
  if (url.protocol === 'http:' && isLoopback(url)) return undefined;
  return 'must be https, or http://localhost or http://127.0.0.1 with any port';
}

const withPort = (uri: string, port: string) => {
  const parts = /^(http:\/\/[^/?#:@]+)(?::\d*)?([/?].*)?$/s.exec(uri);
  return parts ? `${parts[1]}${port ? `:${port}` : ''}${parts[2] ?? ''}` : undefined;
};

export function sameRedirectUri(registered: string, given: string): boolean {
  if (redirectUriProblem(registered) !== undefined) return false;
  if (registered === given) return true;
  try {
    new URL(given);
  } catch {
    return false;
  }
  const portless = withPort(registered, '');
  return portless !== undefined && portless === withPort(given, '');
}

export function redirectBack(
  redirectUri: string,
  params: Readonly<Partial<Record<(typeof REDIRECT_PARAMS)[number], string | null>>>,
): string {
  const added = new URLSearchParams(
    REDIRECT_PARAMS.flatMap((name): [string, string][] => {
      const value = params[name];
      return typeof value === 'string' ? [[name, value]] : [];
    }),
  ).toString();
  if (added === '') return redirectUri;
  const query = redirectUri.indexOf('?');
  const separator =
    query < 0 ? '?' : query === redirectUri.length - 1 || redirectUri.endsWith('&') ? '' : '&';
  return `${redirectUri}${separator}${added}`;
}

export const isMetadataClientId = (clientId: string): boolean => clientId.startsWith('https://');
