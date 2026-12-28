import type { HomeModel, Placement } from '@my-home/shared';
import {
  spotIssues,
  type AgentSpotsResponse,
  type SpotIssue,
} from '@my-home/shared/activity-spots';
import { buildHome } from '../builder/buildHome';
import { furniture } from '../catalog/furniture';
import { createContext } from '../editor/operations';
import { toEditorItem } from '../placements/placementEdits';
import { buildAgentNav, pathBetween, reachableFrom, spotNode, type AgentPath } from '../agents/nav';

export interface SpotsInput {
  model: HomeModel;
  placements: readonly Placement[];
  answer: AgentSpotsResponse;
}

export interface SpotsChecked {
  issues: SpotIssue[];
  start: string | undefined;
}

export interface SpotsChecker {
  checked: SpotsChecked;
  path(from: string, to: string): AgentPath | undefined;
}

export function checkSpots({ model, placements, answer }: SpotsInput): SpotsChecker {
  const items = placements.map(toEditorItem);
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
  const byId = new Map(answer.spots.map((spot) => [spot.id, spot]));
  return {
    checked: { issues, start: start?.id },
    path(from, to) {
      const [a, b] = [byId.get(from), byId.get(to)];
      return a && b ? pathBetween(agents, a, b) : undefined;
    },
  };
}
