import {
  ConsentResponse,
  CreateKeyResponse,
  Grant,
  ListGrantsResponse,
  OAUTH_PATHS,
  PendingRequest,
  type ConsentBody,
  type CreateKeyBody,
} from '@my-home/shared/access';
import { request } from './index';

const grantUrl = (id: string) => `/api/access/grants/${encodeURIComponent(id)}`;

export const accessApi = {
  list: (signal?: AbortSignal) =>
    request('GET', '/api/access/grants', ListGrantsResponse, { signal }),
  createKey: (body: CreateKeyBody) =>
    request('POST', '/api/access/keys', CreateKeyResponse, { body }),
  revoke: (id: string) => request('POST', `${grantUrl(id)}/revoke`, Grant),
  remove: (id: string) => request('DELETE', grantUrl(id), undefined),
};
export type AccessApi = typeof accessApi;

export const consentApi = {
  get: (id: string, signal?: AbortSignal) =>
    request('GET', `${OAUTH_PATHS.requests}/${encodeURIComponent(id)}`, PendingRequest, {
      signal,
    }),
  answer: (body: ConsentBody) => request('POST', OAUTH_PATHS.consent, ConsentResponse, { body }),
};
export type ConsentApi = typeof consentApi;
