import type { HomeModel, SeedPlacement } from '@my-home/shared';
import type { EvidencePass } from './walk-evidence';
import type { PassReading } from './walk-evidence-pass';

export interface WalkEvidence {
  home: HomeModel;
  placements: readonly SeedPlacement[];
  levelId: string;
  passes: EvidencePass[];
}

export interface Kept {
  revision: string;
  walks: { walk: string; passes: PassReading[] }[];
}

export const keptKey = (homeId: string, levelId: string) =>
  `my-home.layout-evidence.v1:${homeId}:${levelId}`;

export function keptWalks(homeId: string, levelId: string, revision: string): Kept {
  try {
    const kept = JSON.parse(
      localStorage.getItem(keptKey(homeId, levelId)) ?? 'null',
    ) as Kept | null;
    if (kept?.revision === revision && Array.isArray(kept.walks)) return kept;
  } catch {
    localStorage.removeItem(keptKey(homeId, levelId));
  }
  return { revision, walks: [] };
}

export const forgetWalks = (homeId: string, levelId: string) =>
  localStorage.removeItem(keptKey(homeId, levelId));

export function walkEvidence(
  walking: { evidence(): EvidencePass[] } | null,
  home: HomeModel,
  placements: readonly SeedPlacement[],
  levelId: string | undefined,
): { evidence?: WalkEvidence } {
  const passes = walking?.evidence() ?? [];
  return levelId && passes.length ? { evidence: { home, placements, levelId, passes } } : {};
}

type Listener = () => void;
let offered: WalkEvidence | null = null;
const listeners = new Set<Listener>();

export const walkEvidenceStore = {
  offer(evidence: WalkEvidence | undefined) {
    if (!evidence) return;
    offered = evidence;
    for (const listener of listeners) listener();
  },
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  current: () => offered,
};
