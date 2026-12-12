import {
  LayoutBaseline,
  LayoutProposal,
  LayoutProposalList,
  LayoutDecision,
  LayoutEditInput,
} from '@my-home/shared/layout';
import { request, sent } from '.';

const layout = (homeId: string) => `/api/homes/${encodeURIComponent(homeId)}/layout`;
const proposal = (homeId: string, id: string) =>
  `${layout(homeId)}/proposals/${encodeURIComponent(id)}`;

export const layoutApi = {
  get: (homeId: string, signal?: AbortSignal) =>
    request('GET', layout(homeId), LayoutBaseline, { signal }),
  list: (homeId: string, filter: { source?: 'ar' | 'manual'; status?: 'pending' }) =>
    request(
      'GET',
      `${layout(homeId)}/proposals?${new URLSearchParams(filter).toString()}`,
      LayoutProposalList,
    ),
  returnToGit: (homeId: string, signal?: AbortSignal) =>
    request('DELETE', layout(homeId), LayoutBaseline, { signal }),
  read: (homeId: string, id: string, signal?: AbortSignal) =>
    request('GET', proposal(homeId, id), LayoutProposal, { signal }),
  put: (homeId: string, id: string, body: LayoutEditInput, signal?: AbortSignal) =>
    request('PUT', proposal(homeId, id), LayoutProposal, {
      body: sent(LayoutEditInput, body),
      signal,
    }),
  decide: (homeId: string, id: string, body: LayoutDecision, signal?: AbortSignal) =>
    request('POST', `${proposal(homeId, id)}/decision`, LayoutProposal, {
      body: sent(LayoutDecision, body),
      signal,
    }),
};
