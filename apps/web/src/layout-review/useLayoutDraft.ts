import type { HomeModel, Placement, PlacementEdit } from '@my-home/shared';
import type { LayoutBaseline, LayoutDecision, LayoutProposal } from '@my-home/shared/layout';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { fetchHome, placementsApi } from '../api';
import { layoutApi } from '../api/layout';
import { attempt, savedOrThrow, SaveFailed } from '../save';
import { createScope, inScope, type Scope } from '../scope/scope';
import { requireArBaseline, useArProposals } from './useArProposals';
import { useOperationDraft } from './useOperationDraft';
import type { WorkbenchMode } from '../editMode/editMode';
import type { EditorItem } from '../editor/item';
import type { OverrideMap } from '../placements/useOpeningOverrides';

export interface WorkbenchProps {
  homeId: string;
  initialFloor?: string | undefined;
  mode: WorkbenchMode | undefined;
  onMode(mode: WorkbenchMode | undefined): void;
  placementEdits: PlacementEdit[];
  beforeItems: EditorItem[];
  afterItems: EditorItem[];
  overrides: OverrideMap;
  onDirty(dirty: boolean): void;
  onAccept(
    model: HomeModel | undefined,
    items: Placement[],
    created?: Record<string, string>,
  ): void;
  onRebase(items: Placement[]): void;
  onReject(): void;
  storedProposal?: string | undefined;
}

function layoutMessage(error: unknown) {
  if (error instanceof SaveFailed && error.failure.kind === 'refused')
    return [error.message, ...error.failure.issues].join('\n');
  return error instanceof Error ? error.message : String(error);
}

const newProposal = () => `proposal-${crypto.randomUUID()}`;
const MANUAL = { kind: 'manual' as const };

function useOperation() {
  const active = useRef<Scope | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => () => active.current?.end(), []);
  async function run(task: (scope: Scope) => Promise<void>) {
    if (active.current) return;
    const scope = createScope();
    active.current = scope;
    setBusy(true);
    setError(undefined);
    try {
      await task(scope);
    } catch (error) {
      if (!scope.ended) setError(layoutMessage(error));
    } finally {
      if (!scope.ended) setBusy(false);
      active.current = undefined;
      scope.end();
    }
  }
  return { busy, error, run, setError };
}

export function useLayoutDraft(props: WorkbenchProps) {
  const { homeId, mode, onMode, placementEdits, onDirty } = props;
  const [baseline, setBaseline] = useState<LayoutBaseline>();
  const [floor, setFloor] = useState(props.initialFloor ?? '');
  const [id, setId] = useState(newProposal);
  const [prepared, setPrepared] = useState<{ proposal: LayoutProposal; key: string }>();
  const { busy, error, run, setError } = useOperation();
  const draft = useOperationDraft(baseline?.model);
  const { operations, setOperations, staged, after, issues } = draft;
  const dirty = operations.length > 0;
  const keyOf = (ops: unknown, from: unknown) =>
    JSON.stringify([ops, placementEdits, from, baseline?.revision]);
  const ar = useArProposals({
    ...props,
    baseline,
    run,
    dirty,
    onLoad({ operations: loaded, levelId, proposal }) {
      setFloor(levelId ?? floor);
      setOperations(loaded);
      if (!proposal) return;
      setId(proposal.id);
      setPrepared({ proposal, key: keyOf(loaded, proposal.source) });
      onMode('review');
    },
  });
  const source = ar.source ?? MANUAL;
  const changes = keyOf(operations, source);
  const reviewed = prepared?.key === changes ? prepared.proposal : undefined;

  useEffect(() => {
    return inScope(async (scope) => {
      try {
        const saved = await layoutApi.get(homeId, scope.signal);
        if (!scope.ended) setBaseline(saved);
      } catch (error) {
        if (!scope.ended) setError(layoutMessage(error));
      }
    });
  }, [homeId, setError]);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const selected =
    baseline?.model.levels.find(({ id }) => id === floor)?.id ??
    baseline?.model.levels[0]?.id ??
    '';

  const prepare = useEffectEvent(() => {
    if (!baseline || reviewed || (!dirty && !placementEdits.length)) return;
    void run(async (scope) => {
      await requireArBaseline(homeId, ar.scan?.modelSha256, scope.signal);
      const result = await attempt(() =>
        layoutApi.put(
          homeId,
          id,
          {
            baseRevision: baseline.revision,
            version: prepared?.proposal.version ?? 0,
            operations,
            placements: placementEdits,
            source,
            ...(ar.scan && { levelId: ar.scan.levelId }),
          },
          scope.signal,
        ),
      );
      const proposal = savedOrThrow(result);
      if (!scope.ended) setPrepared({ proposal, key: changes });
    });
  });
  const review = mode === 'review';
  const baseReady = Boolean(baseline);
  useEffect(() => {
    if (review && baseReady) prepare();
  }, [review, baseReady]);

  function reset() {
    setOperations([]);
    setPrepared(undefined);
    ar.clear();
    setId(newProposal());
    onMode(undefined);
  }

  function decide(decision: LayoutDecision) {
    void run(async (scope) => {
      const decided = savedOrThrow(
        await attempt(() => layoutApi.decide(homeId, id, decision, scope.signal)),
      );
      if (scope.ended) return;
      if (decision.action === 'reject') {
        props.onReject();
        reset();
        return;
      }
      const [model, { items }, saved] = await Promise.all([
        dirty ? fetchHome(homeId, scope.signal) : undefined,
        placementsApi.list(homeId, scope.signal),
        layoutApi.get(homeId, scope.signal),
      ]);
      if (scope.ended) return;
      setBaseline(saved);
      reset();
      props.onAccept(model, items, decided.createdPlacements);
    });
  }

  function reject() {
    if (prepared) return decide({ action: 'reject', version: prepared.proposal.version });
    props.onReject();
    reset();
  }

  function reload() {
    void run(async (scope) => {
      const [current, { items }] = await Promise.all([
        layoutApi.get(homeId, scope.signal),
        placementsApi.list(homeId, scope.signal),
      ]);
      if (scope.ended) return;
      await requireArBaseline(homeId, ar.scan?.modelSha256, scope.signal);
      if (scope.ended) return;
      props.onRebase(items);
      setBaseline(current);
      setPrepared(undefined);
      setId(newProposal());
      onMode('edit');
    });
  }

  return {
    baseline,
    before: reviewed?.before ?? baseline?.model,
    after: review ? (reviewed?.after ?? after) : after,
    staged,
    selected,
    setFloor,
    dirty,
    busy,
    error: error ?? (issues[0] && `The draft no longer fits the saved layout: ${issues[0]}`),
    review,
    reviewed,
    uncertain: source.kind === 'ar' && source.alignment === 'uncertain',
    operations,
    issues,
    check: draft.check,
    apply: draft.apply,
    undo: draft.undo,
    previewDrag: draft.setGesture,
    commitDrag: draft.commit,
    decide,
    reject,
    reload,
    importScan: ar.importScan,
    waiting: ar.waiting,
    openProposal: ar.openProposal,
  };
}
