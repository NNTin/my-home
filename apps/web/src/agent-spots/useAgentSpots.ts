import { useEffect, useState } from 'react';
import { failureOf, fetchBootstrap } from '../api';
import { agentSpotsApi } from '../api/agent-spots';
import { inScope } from '../scope/scope';
import type { SpotsChecked, SpotsInput } from './spots-check';
import { spotsClient, type SpotsClient } from './spots-client';

export type AgentSpotsData = SpotsInput;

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
  const placements = (home.placements ?? []).filter((p) => p.trash === null);
  return { model: home.model, placements, answer };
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

export interface Checked extends SpotsChecked {
  checker: SpotsClient;
}

export function useCheckedSpots(state: AgentSpotsState): Checked | undefined {
  const data = state.status === 'ready' ? state.data : undefined;
  const [checked, setChecked] = useState<{ data: AgentSpotsData; checked: Checked }>();
  useEffect(
    () =>
      inScope(async (scope) => {
        if (!data) return;
        const checker = spotsClient(data);
        scope.onEnd(() => checker.close());
        try {
          const found = await checker.checked;
          if (!scope.ended) setChecked({ data, checked: { ...found, checker } });
        } catch (err) {
          if (scope.ended) return;
          const message = `The spots could not be checked: ${failureOf(err).message}`;
          setChecked({
            data,
            checked: { issues: [{ spotId: '-', message }], start: undefined, checker },
          });
        }
      }),
    [data],
  );
  return checked && checked.data === data ? checked.checked : undefined;
}
