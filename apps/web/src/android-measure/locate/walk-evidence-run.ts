import { HomeModel, LevelId } from '@my-home/shared';
import type { LayoutBaseline, LayoutEditInput } from '@my-home/shared/layout';
import { layoutApi } from '../../api/layout';
import { attempt, savedOrThrow } from '../../save';
import type { GateResult } from './walk-evidence-gate';
import type { EvidenceRequest, EvidenceResponse } from './walk-evidence-worker';
import type { EvidencePass } from './walk-evidence';
import {
  keepWalks,
  keptWalks,
  type EvidenceSummary,
  type WalkEvidence,
} from './walk-evidence-store';

export type { EvidenceSummary } from './walk-evidence-store';

const MOST_WALKS = 10;
const MOST_TRIES = 9;

function readInWorker(request: EvidenceRequest, signal: AbortSignal) {
  return new Promise<EvidenceResponse>((resolve, reject) => {
    const worker = new Worker(new URL('./walk-evidence-worker.ts', import.meta.url), {
      type: 'module',
    });
    const done = () => worker.terminate();
    signal.addEventListener('abort', () => (done(), reject(signal.reason)), { once: true });
    worker.onmessage = ({ data }: MessageEvent<EvidenceResponse>) => (done(), resolve(data));
    worker.onerror = () => (done(), reject(new Error('reading the walk failed')));
    worker.postMessage(request);
  });
}

const same = (a: HomeModel, b: HomeModel) =>
  JSON.stringify(HomeModel.parse(a)) === JSON.stringify(HomeModel.parse(b));

async function freeProposal(homeId: string, base: string, signal: AbortSignal) {
  for (let n = 1; n <= MOST_TRIES; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    const outcome = await attempt(() => layoutApi.read(homeId, id, signal));
    if (outcome.failure?.kind === 'gone') return { id, version: 0 };
    const existing = savedOrThrow(outcome);
    if (existing.status === 'pending') return { id, version: existing.version };
  }
  throw new Error('too many reviewed AR proposals for this saved layout');
}

const clip = (line: string) => (line.length > 160 ? `${line.slice(0, 157)}…` : line);

async function propose(
  baseline: LayoutBaseline,
  levelId: string,
  result: GateResult,
  signal: AbortSignal,
) {
  const homeId = baseline.model.id;
  const revision = baseline.revision
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 12)
    .toLowerCase();
  const { id, version } = await freeProposal(homeId, `ar-${levelId}-${revision}`, signal);
  const input: LayoutEditInput = {
    baseRevision: baseline.revision,
    version,
    levelId: LevelId.parse(levelId),
    operations: result.operations,
    source: {
      kind: 'ar',
      alignment: 'verified',
      evidence: [`${result.walks} walks, ${result.usable} usable passes`, ...result.held]
        .slice(0, 30)
        .map(clip),
    },
  };
  savedOrThrow(await attempt(() => layoutApi.put(homeId, id, input, signal)));
  return { id, changes: result.operations.length };
}

export async function evaluateWalk(
  evidence: WalkEvidence,
  signal: AbortSignal,
): Promise<EvidenceSummary> {
  const { home, levelId, placements } = evidence;
  const baseline = savedOrThrow(await attempt(() => layoutApi.get(home.id, signal)));
  if (!same(baseline.model, home))
    throw new Error('the saved layout changed while you walked; walk again to measure it');
  const kept = keptWalks(home.id, levelId, baseline.revision);
  const walk = evidence.passes[0]?.walk ?? new Date().toISOString();
  const others = kept.walks.filter((w) => w.walk !== walk);
  const { readings: passes, result } = await readInWorker(
    {
      home: baseline.model,
      levelId,
      placements,
      passes: evidence.passes,
      kept: others.flatMap((w) => w.passes),
    },
    signal,
  );
  kept.walks = [...others, { walk, passes }].slice(-MOST_WALKS);
  keepWalks(home.id, levelId, kept);
  const summary = { walks: kept.walks.length, passes, result };
  if (!result.operations.length) return summary;
  return { ...summary, proposal: await propose(baseline, levelId, result, signal) };
}

export function walkEvidence(
  walking: { evidence(): EvidencePass[] } | null,
  home: WalkEvidence['home'],
  placements: WalkEvidence['placements'],
  levelId: string | undefined,
): { evidence?: WalkEvidence } {
  const passes = walking?.evidence() ?? [];
  if (!levelId || !passes.length) return {};
  const evidence: WalkEvidence = {
    home,
    placements,
    levelId,
    passes,
    evaluate: (signal) => evaluateWalk(evidence, signal),
  };
  return { evidence };
}
