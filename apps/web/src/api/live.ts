import {
  LIVE_LEASE_HEADER,
  LiveLease,
  LivePublished,
  type LiveLeaseRequest,
  type LivePublish,
} from '@my-home/shared/live';
import { request } from '.';

const live = (homeId: string) => `/api/homes/${encodeURIComponent(homeId)}/live`;

export interface HeldLease {
  leaseId: string;
  secret: string;
}

const leaseUrl = (homeId: string, lease: HeldLease) =>
  `${live(homeId)}/leases/${encodeURIComponent(lease.leaseId)}`;
const holding = (lease: HeldLease) => ({ [LIVE_LEASE_HEADER]: lease.secret });

export const liveStreamUrl = (homeId: string) => `${live(homeId)}/stream`;

export const liveApi = {
  lease: (homeId: string, body: LiveLeaseRequest) =>
    request('POST', `${live(homeId)}/leases`, LiveLease, { body }),
  publish: (homeId: string, lease: HeldLease, body: LivePublish) =>
    request('PUT', leaseUrl(homeId, lease), LivePublished, { body, headers: holding(lease) }),
  release: (homeId: string, lease: HeldLease) =>
    request('DELETE', leaseUrl(homeId, lease), undefined, { headers: holding(lease) }),
};
export type LiveApi = typeof liveApi;
