import type { HomeModel, Placement, PlacementEdit } from '@my-home/shared';
import type { LayoutBaseline, LayoutProposal } from '@my-home/shared/layout';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { placementsApi } from '../api';
import { layoutApi } from '../api/layout';
import { failureIn } from '../api/request';
import { attempt, savedOrThrow, SaveFailed } from '../save';
import { createScope, inScope, type Scope } from '../scope/scope';
import { requireArBaseline, useArProposals } from './useArProposals';
import { levelIn } from './gitLayout';
import { layoutDecisions } from './layoutDecisions';
import { furnitureReview } from './storedProposal';
import { useOperationDraft } from './useOperationDraft';
import type { WorkbenchMode } from '../editMode/editMode';
import type { EditorItem } from '../editor/item';
import type { OverrideMap } from '../placements/useOpeningOverrides';
import { failed, problem, type Problem } from '../problem/problem';

export interface WorkbenchProps {
  homeId: string;
  initialFloor?: string | undefined;
  mode: WorkbenchMode | undefined;
  onMode(mode: WorkbenchMode | undefined): void;
  placementEdits: PlacementEdit[];
  beforeItems: EditorItem[];
  savedVersions: ReadonlyMap<string, number>;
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

const NOT_DONE = 'The layout change did not go through.';
const NOT_LOADED = 'The saved layout could not be loaded.';

const layoutProblem = (what: string, error: unknown): Problem =>
  failed(what, error instanceof SaveFailed ? error.failure : error);

const said = (words: string | undefined) => (words === undefined ? undefined : problem(words));

const misfit = (issue: string | undefined) =>
  said(issue && `The draft no longer fits the saved layout: ${issue}`);
const newProposal = () => `proposal-${crypto.randomUUID()}`;
const MANUAL = { kind: 'manual' as const };

function useOperation() {
  const active = useRef<Scope | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Problem>();
  const [newer, setNewer] = useState(false);
  useEffect(() => () => active.current?.end(), []);
  async function run(task: (scope: Scope) => Promise<void>) {
    if (active.current) return;
    const scope = createScope();
    active.current = scope;
    setBusy(true);
    setError(undefined);
    setNewer(false);
    try {
      await task(scope);
    } catch (error) {
      if (scope.ended) return;
      setError(layoutProblem(NOT_DONE, error));
      const failure = error instanceof SaveFailed ? error.failure : failureIn(error);
      setNewer(failure?.kind === 'conflict');
    } finally {
      if (!scope.ended) setBusy(false);
      active.current = undefined;
      scope.end();
    }
  }
  return { busy, error, newer, run, setError };
}

export function useLayoutDraft(props: WorkbenchProps) {
  const { homeId, mode, onMode, placementEdits, onDirty } = props;
  const [baseline, setBaseline] = useState<LayoutBaseline>();
  const [floor, setFloor] = useState(props.initialFloor ?? '');
  const [id, setId] = useState(newProposal);
  const [prepared, setPrepared] = useState<{
    proposal: LayoutProposal;
    key: string;
    stored: boolean;
  }>();
  const { busy, error, newer, run, setError } = useOperation();
  const draft = useOperationDraft(baseline?.model);
  const { operations, setOperations, staged, after, issues } = draft;
  const dirty = operations.length > 0;
  const pinned = prepared?.stored ? prepared.proposal.placements : undefined;
  const furniture = pinned ?? placementEdits;
  const keyOf = (ops: unknown, edits: unknown, from: unknown) =>
    JSON.stringify([ops, edits, from, baseline?.revision]);
  const ar = useArProposals({
    ...props,
    baseline,
    run,
    dirty,
    unsaved: () => unsaved,
    onLoad({ operations: loaded, levelId, proposal }) {
      setFloor(levelId ?? floor);
      setOperations(loaded);
      if (!proposal) return;
      setId(proposal.id);
      const key = keyOf(loaded, proposal.placements, proposal.source);
      setPrepared({ proposal, key, stored: true });
      onMode('review');
    },
  });
  const source = ar.source ?? MANUAL;
  const changes = keyOf(operations, furniture, source);
  const reviewed = prepared?.key === changes ? prepared.proposal : undefined;
  const unsaved = placementEdits.length > 0 || (dirty && !reviewed);
  const items = furnitureReview(props, pinned, reviewed);

  const loadBaseline = useEffectEvent(async (scope: Scope) => {
    try {
      const saved = await layoutApi.get(homeId, scope.signal);
      if (!scope.ended) setBaseline(saved);
    } catch (error) {
      if (!scope.ended) setError(layoutProblem(NOT_LOADED, error));
    }
  });
  useEffect(() => inScope((scope) => loadBaseline(scope)), [homeId]);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const selected = levelIn(baseline, floor);

  const prepare = useEffectEvent(() => {
    if (!baseline || reviewed || (!dirty && !furniture.length)) return;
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
            placements: furniture,
            source,
            ...(ar.scan && { levelId: ar.scan.levelId }),
          },
          scope.signal,
        ),
      );
      const proposal = savedOrThrow(result);
      if (!scope.ended) setPrepared({ proposal, key: changes, stored: pinned !== undefined });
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

  const decisions = layoutDecisions({
    ...props,
    id,
    dirty,
    prepared,
    run,
    reset,
    adopted: setBaseline,
  });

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
    ...items,
    hasChanges: dirty || furniture.length > 0 || placementEdits.length > 0,
    staged,
    selected,
    setFloor,
    dirty,
    busy,
    error: error ?? said(items.blocked) ?? misfit(issues[0]),
    newer,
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
    ...decisions,
    reload,
    importScan: ar.importScan,
    waiting: ar.waiting,
    openProposal: ar.openProposal,
  };
}
