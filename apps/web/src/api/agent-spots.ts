import { AgentSpotsResponse } from '@my-home/shared/activity-spots';
import { request } from './request';

export const agentSpotsApi = {
  get: (homeId: string, signal?: AbortSignal) =>
    request('GET', `/api/homes/${encodeURIComponent(homeId)}/agent-spots`, AgentSpotsResponse, {
      signal,
    }),
};
