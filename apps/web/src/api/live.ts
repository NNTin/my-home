import {
  LIVE_LEASE_HEADER,
  LiveLease,
  LivePublished,
  LiveLeaseRequest,
  LivePublish,
  LiveDoor,
  LiveDoorObservation,
} from '@my-home/shared/live';
import { request, sent } from '.';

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
    request('POST', `${live(homeId)}/leases`, LiveLease, { body: sent(LiveLeaseRequest, body) }),
  publish: (homeId: string, lease: HeldLease, body: LivePublish) =>
    request('PUT', leaseUrl(homeId, lease), LivePublished, {
      body: sent(LivePublish, body),
      headers: holding(lease),
    }),
  release: (homeId: string, lease: HeldLease) =>
    request('DELETE', leaseUrl(homeId, lease), undefined, { headers: holding(lease) }),
};
export type LiveApi = typeof liveApi;

export const forgetLastKnown = (homeId: string, entityId: string) =>
  request('DELETE', `${live(homeId)}/last-known/${encodeURIComponent(entityId)}`, undefined);

export const forgetLiveDoor = (homeId: string, openingId: string) =>
  request('DELETE', `${live(homeId)}/doors/${encodeURIComponent(openingId)}`, undefined);

export const observeLiveDoor = (homeId: string, openingId: string, body: LiveDoorObservation) =>
  request('PUT', `${live(homeId)}/doors/${encodeURIComponent(openingId)}`, LiveDoor, {
    body: sent(LiveDoorObservation, body),
  });
