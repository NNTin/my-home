import type { HomeModel, Placement, PlacementEdit } from '@my-home/shared';
import {
  ArGeometryImport,
  type LayoutBaseline,
  type LayoutDecision,
  type LayoutProposal,
} from '@my-home/shared/layout';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { fetchHome, placementsApi } from '../api';
import { geometryOperations } from './geometryOperations';
import { layoutApi } from '../api/layout';
import { attempt, savedOrThrow, SaveFailed } from '../save';
import { createScope, inScope, type Scope } from '../scope/scope';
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
}

function layoutMessage(error: unknown) {
  if (error instanceof SaveFailed && error.failure.kind === 'refused')
    return [error.message, ...error.failure.issues].join('\n');
  return error instanceof Error ? error.message : String(error);
}

const newProposal = () => `proposal-${crypto.randomUUID()}`;

async function hashOf(model: HomeModel) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(model)),
  );
  return [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, '0')).join('');
}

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
  const [scan, setScan] = useState<ArGeometryImport>();
  const source = scan?.source ?? { kind: 'manual' as const };
  const [id, setId] = useState(newProposal);
  const [prepared, setPrepared] = useState<{ proposal: LayoutProposal; key: string }>();
  const { busy, error, run, setError } = useOperation();
  const draft = useOperationDraft(baseline?.model);
  const { operations, setOperations, staged, after, issues } = draft;
  const dirty = operations.length > 0;
  const changes = JSON.stringify([operations, placementEdits, source, baseline?.revision]);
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
      await requireArBaseline(homeId, scan?.modelSha256, scope.signal);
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
            ...(scan && { levelId: scan.levelId }),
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
    setScan(undefined);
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
      await requireArBaseline(homeId, scan?.modelSha256, scope.signal);
      if (scope.ended) return;
      props.onRebase(items);
      setBaseline(current);
      setPrepared(undefined);
      setId(newProposal());
      onMode('edit');
    });
  }

  function importScan(file: File) {
    void run(async (scope) => {
      if (!baseline) return;
      const parsed = ArGeometryImport.parse(JSON.parse(await file.text()));
      if (parsed.homeId !== homeId) throw new Error('This AR proposal belongs to another home');
      await requireArBaseline(homeId, parsed.modelSha256, scope.signal);
      if (scope.ended) return;
      if (dirty && !window.confirm('Replace the current geometry draft with this AR proposal?'))
        return;
      setScan(parsed);
      setFloor(parsed.levelId);
      setOperations(geometryOperations(baseline.model, parsed.geometry));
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
    importScan,
  };
}

async function requireArBaseline(
  homeId: string,
  expected: string | undefined,
  signal: AbortSignal,
) {
  if (expected && (await hashOf(await fetchHome(homeId, signal))) !== expected)
    throw new Error(
      'This AR proposal uses a different layout. Re-evaluate the scan against the saved layout.',
    );
}
