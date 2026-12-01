import { allowsScope, type GrantKind, type ScopeName } from '@my-home/shared/access';

export interface Principal {
  grantId: string;
  grantKind: GrantKind;
  name: string;
  username: string | null;
  actor: 'owner' | 'agent';
  scopes: ScopeName[];
  expiresAt: Date | null;
}

export function bearerToken(header: string | string[] | undefined): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  const match = /^Bearer +([A-Za-z0-9._~+/-]+=*)$/i.exec(value?.trim() ?? '');
  return match?.[1];
}

export const principalAllows = (principal: Pick<Principal, 'scopes'>, needed: ScopeName | null) =>
  allowsScope(principal.scopes, needed);
