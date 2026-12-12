import type { HomeModel, SeedPlacement } from '@my-home/shared';
import type { EvidencePass } from './walk-evidence';
import type { PassReading } from './walk-evidence-pass';
import { KEPT_WALKS_VERSION, StoredKeptWalks } from '@my-home/shared/locate-kept';
import { readStored, removeStored, storedValue, writeStored } from '../../storage/stored';
import type { GateResult } from './walk-evidence-gate';

export interface EvidenceSummary {
  walks: number;
  passes: PassReading[];
  result: GateResult;
  proposal?: { id: string; changes: number };
}

export interface WalkEvidence {
  home: HomeModel;
  placements: readonly SeedPlacement[];
  levelId: string;
  passes: EvidencePass[];
  evaluate(signal: AbortSignal): Promise<EvidenceSummary>;
}

export interface Kept {
  revision: string;
  walks: { walk: string; passes: PassReading[] }[];
}

export const keptKey = (homeId: string, levelId: string) =>
  `my-home.layout-evidence.v1:${homeId}:${levelId}`;

export { KEPT_WALKS_VERSION as KEPT_VERSION };

export function keptWalks(homeId: string, levelId: string, revision: string): Kept {
  const key = keptKey(homeId, levelId);
  const stored = readStored(key, StoredKeptWalks);
  if (stored.kind === 'unreadable') removeStored(key);
  const kept = storedValue(stored)?.value;
  return kept?.revision === revision ? kept : { revision, walks: [] };
}

export const keepWalks = (homeId: string, levelId: string, value: Kept) =>
  writeStored(keptKey(homeId, levelId), StoredKeptWalks, { v: KEPT_WALKS_VERSION, value });

export const forgetWalks = (homeId: string, levelId: string) =>
  removeStored(keptKey(homeId, levelId));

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
