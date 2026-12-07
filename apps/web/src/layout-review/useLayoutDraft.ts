import type { HomeModel, Placement, PlacementEdit } from '@my-home/shared';
import {
  ArGeometryImport,
  previewGeometry,
  type GeometryEdits,
  type LayoutBaseline,
  type LayoutDecision,
  type LayoutProposal,
} from '@my-home/shared/layout';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { fetchHome, placementsApi } from '../api';
import { geometryOperations } from './geometryOperations';
import { layoutApi } from '../api/layout';
import { attempt, savedOrThrow, SaveFailed } from '../save';
import { createScope, inScope, type Scope } from '../scope/scope';
import type { LayoutFeature } from './LayoutFields';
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

function updateFeature(changes: GeometryEdits, feature: LayoutFeature): GeometryEdits {
  if (feature.kind === 'rooms')
    return {
      ...changes,
      rooms: [...(changes.rooms ?? []).filter(({ id }) => id !== feature.item.id), feature.item],
    };
  if (feature.kind === 'walls')
    return {
      ...changes,
      walls: [...(changes.walls ?? []).filter(({ id }) => id !== feature.item.id), feature.item],
    };
  return {
    ...changes,
    openings: [
      ...(changes.openings ?? []).filter(({ id }) => id !== feature.item.id),
      feature.item,
    ],
  };
}

function hasGeometry(changes: GeometryEdits) {
  return Object.values(changes).some((items) => items.length > 0);
}

function mergeFeatures<T extends { id: string }>(saved?: T[], next?: T[]) {
  const byId = new Map((saved ?? []).map((item) => [item.id, item]));
  for (const item of next ?? []) byId.set(item.id, item);
  return [...byId.values()];
}

function mergeGeometry(saved: GeometryEdits, next: GeometryEdits): GeometryEdits {
  return {
    rooms: mergeFeatures(saved.rooms, next.rooms),
    walls: mergeFeatures(saved.walls, next.walls),
    openings: mergeFeatures(saved.openings, next.openings),
  };
}

function useGeometryPreview(
  model: HomeModel | undefined,
  geometry: GeometryEdits,
  gesture: GeometryEdits | undefined,
) {
  const staged = useMemo(() => model && previewGeometry(model, geometry), [model, geometry]);
  const after = useMemo(
    () => (staged && gesture ? previewGeometry(staged, gesture) : staged),
    [staged, gesture],
  );
  return { staged, after };
}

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
  const [geometry, setGeometry] = useState<GeometryEdits>({});
  const [gesture, setGesture] = useState<GeometryEdits>();
  const [scan, setScan] = useState<ArGeometryImport>();
  const source = scan?.source ?? { kind: 'manual' as const };
  const [id, setId] = useState(newProposal);
  const [prepared, setPrepared] = useState<{ proposal: LayoutProposal; key: string }>();
  const { busy, error, run, setError } = useOperation();
  const dirty = hasGeometry(geometry);
  const changes = JSON.stringify([geometry, placementEdits, source, baseline?.revision]);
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
  const { staged, after } = useGeometryPreview(baseline?.model, geometry, gesture);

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
            operations: geometryOperations(baseline.model, geometry),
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
    setGeometry({});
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
      setGeometry(parsed.geometry);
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
    error,
    review,
    reviewed,
    uncertain: source.kind === 'ar' && source.alignment === 'uncertain',
    edit: (feature: LayoutFeature) => setGeometry((current) => updateFeature(current, feature)),
    previewDrag: setGesture,
    commitDrag: (edits: GeometryEdits) => {
      if (hasGeometry(edits)) setGeometry((current) => mergeGeometry(current, edits));
    },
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
