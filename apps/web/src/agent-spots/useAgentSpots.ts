import { type HomeModel } from '@my-home/shared';
import {
  spotIssues,
  type ActivitySpot,
  type AgentSpotsResponse,
  type SpotIssue,
} from '@my-home/shared/activity-spots';
import { useEffect, useMemo, useState } from 'react';
import { failureOf, fetchBootstrap } from '../api';
import { buildHome } from '../builder/buildHome';
import { furniture } from '../catalog/furniture';
import type { EditorItem } from '../editor/item';
import { createContext } from '../editor/operations';
import { toEditorItem } from '../placements/placementEdits';
import { inScope } from '../scope/scope';
import { agentSpotsApi } from '../api/agent-spots';
import { buildAgentNav, reachableFrom, spotNode, type AgentNav } from './nav';

export interface AgentSpotsData {
  model: HomeModel;
  items: EditorItem[];
  answer: AgentSpotsResponse;
}

export type AgentSpotsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: AgentSpotsData };

export async function loadAgentSpots(
  homeId: string | null,
  signal: AbortSignal,
): Promise<AgentSpotsData | undefined> {
  const { home } = await fetchBootstrap(homeId, { signal });
  if (!home) return undefined;
  const answer = await agentSpotsApi.get(home.model.id, signal);
  const placed = (home.placements ?? []).filter((p) => p.trash === null);
  return { model: home.model, items: placed.map(toEditorItem), answer };
}

export function useAgentSpotsData(homeId: string | null): AgentSpotsState {
  const [state, setState] = useState<AgentSpotsState>({ status: 'loading' });
  useEffect(
    () =>
      inScope(async (scope) => {
        try {
          const data = await loadAgentSpots(homeId, scope.signal);
          if (scope.ended) return;
          setState(
            data
              ? { status: 'ready', data }
              : { status: 'error', message: 'There is no home to show.' },
          );
        } catch (err) {
          if (scope.ended) return;
          setState({ status: 'error', message: failureOf(err).message });
        }
      }),
    [homeId],
  );
  return state;
}

export interface Checked {
  agents: AgentNav;
  issues: SpotIssue[];
  start: ActivitySpot | undefined;
}

export function checkSpots({ model, items, answer }: AgentSpotsData): Checked {
  const agents = buildAgentNav(model, buildHome(model), createContext(model, furniture), items);
  const issues = spotIssues(model, items, answer);
  const start = answer.spots.find((s) => s.activity === 'arrive' && s.levelId === 'ground-floor');
  const first = start && spotNode(agents, start);
  const reached = first === undefined ? new Set<number>() : reachableFrom(agents, first);
  for (const spot of answer.spots) {
    const node = spotNode(agents, spot);
    if (node === undefined) issues.push({ spotId: spot.id, message: 'No room to stand there' });
    else if (!reached.has(node))
      issues.push({ spotId: spot.id, message: 'Not reachable from the entrance' });
  }
  return { agents, issues, start };
}

export function useCheckedSpots(state: AgentSpotsState): Checked | undefined {
  const data = state.status === 'ready' ? state.data : undefined;
  return useMemo(() => data && checkSpots(data), [data]);
}
