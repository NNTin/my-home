import {
  effectiveParams,
  homePtz,
  isOutdoorKind,
  isPlacedKind,
  openingFitIssues,
  type CatalogKind,
  type ListedType,
  type ParamValues,
  type TypeId,
} from '@my-home/shared';
import { catalogListing } from '@my-home/shared/catalog-listing';
import { use, useEffect, useMemo, useRef, useState } from 'react';
import { inScope } from '../scope/scope';
import { previewContext } from '../catalog-page/preview';
import { TypeThumbnail } from '../catalog-page/TypeThumbnail';
import { pieces } from '../catalog/registry';
import { loadPiece } from './load-piece';
import { useLayoutMode } from '../hud/useLayoutMode';
import { href, keptQuery, navigate, useDocumentTitle, useRestoredScroll } from '../routing';
import { NotFound } from '../overlay/NotFound';
import { Inspector, type InspectorProps } from './Inspector';
import { Notes } from './Notes';
import { PhotoList } from './Photos';
import { EditBadge, EditToggle } from '../editMode/EditToggle';
import { Place } from './Place';
import { decodeOverrides, encodeOverrides } from './playground';
import { DesignParams, Playground } from './Playground';
import { mountingStage, mountingText } from './mounting';
import { floorOf, sectionLabels, sectionOf, wallStub } from './section';
import { SectionView } from './SectionView';
import { ViewportBoundary } from './ViewportBoundary';
import { savableOverrides } from './UseEditor';
import { Uses, type OpenUse } from './Uses';
import { contextOfUse, hashedUseId, hashOfUse, photosOfType, rowId } from './uses';
import { useWhereUsed, type WhereUsedState } from './useWhereUsed';
import './piece.css';
import { SkButton } from '../hud/SkButton';
import { SkCheckbox } from '../hud/SkCheckbox';
import { SkSegmented } from '../hud/SkSegmented';
import { chunkLoaded } from '../published/states';

chunkLoaded('piece-page');

const VIEWS = [
  { value: '3d', label: '3D' },
  { value: 'section', label: 'Section' },
] as const;

const KIND_NAMES = {
  openings: 'Windows & doors',
  furniture: 'Furniture',
  fixtures: 'Fixtures',
  outdoor: 'Outdoor',
} as const;
const FAMILY_NAMES = {
  window: 'Window',
  door: 'Door',
  gate: 'Gate',
  furniture: 'Furniture',
  kitchen: 'Kitchen',
  appliance: 'Appliance',
  bath: 'Bath room',
  decor: 'Decor',
  electric: 'Electrical',
  fixture: 'Fixtures',
  garden: 'Garden',
} as const;

const kindLine = (type: ListedType) =>
  [
    KIND_NAMES[type.kind],
    FAMILY_NAMES[type.family] === KIND_NAMES[type.kind] ? undefined : FAMILY_NAMES[type.family],
    type.category === FAMILY_NAMES[type.family] ? undefined : type.category,
  ]
    .filter(Boolean)
    .join(' · ');

const sharedOverrides = (type: ListedType) =>
  decodeOverrides(type, new URLSearchParams(window.location.search).get('p'));

const ADDRESS_DELAY = 400;

function useSharedOverrides(type: ListedType, overrides: ParamValues) {
  useEffect(
    () =>
      inScope(
        (scope) =>
          void scope.after(ADDRESS_DELAY, () => {
            const query = { ...keptQuery(), p: encodeOverrides(overrides) };
            const to = href({ page: 'piece', kind: type.kind, typeId: type.id }, query);
            navigate(to + window.location.hash, { replace: true });
          }),
      ),
    [type, overrides],
  );
}

type RequestedUse = Omit<OpenUse, 'homeId'> & { homeId?: string };

const requestedByHash = (): RequestedUse | undefined => {
  const useId = hashedUseId(window.location.hash);
  return useId === undefined ? undefined : { useId, panel: 'edit' };
};

function resolveOpen(
  requested: RequestedUse | undefined,
  state: WhereUsedState,
): OpenUse | undefined {
  if (!requested) return undefined;
  if (requested.homeId !== undefined) return { ...requested, homeId: requested.homeId };
  if (state.status !== 'ready') return undefined;
  const having = state.homes.filter((h) => h.uses.some((u) => u.id === requested.useId));
  const home = having.find((h) => h.home.id === keptQuery().home) ?? having[0];
  return home && { ...requested, homeId: home.home.id };
}

const writeHash = (useId: string | undefined) =>
  navigate(`${window.location.pathname}${window.location.search}${useId ? hashOfUse(useId) : ''}`, {
    replace: true,
  });

function TypePhotosNotes({
  type,
  state,
  shown,
}: {
  type: ListedType;
  state: WhereUsedState;
  shown: boolean;
}) {
  if (!shown) return null;
  const homes = state.status === 'ready' ? state.homes : undefined;
  return (
    <section className="piece-section photos-notes" aria-labelledby="photos-notes-title">
      <h2 id="photos-notes-title">Photos &amp; notes</h2>
      <h3>Photos</h3>
      {homes ? (
        <PhotoList photos={photosOfType(type.id, homes)} label={`Photos of ${type.name}`} />
      ) : (
        <p>Loading the photos…</p>
      )}
      <Notes subject={{ kind: 'type', id: type.id }} />
    </section>
  );
}

const isTouch = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;

type InspectedScene = Required<Pick<InspectorProps, 'parts' | 'context' | 'lines' | 'lights'>> & {
  mounted?: { from: InspectorProps['from'] } | undefined;
  values: ParamValues;
};

function PieceInspector({
  scene,
  type,
  ...props
}: Pick<InspectorProps, 'ground' | 'showDimensions' | 'resetRef'> & {
  scene: InspectedScene;
  type: ListedType;
}) {
  const capability = type.camera;
  const camera = useMemo(
    () => capability && { capability, home: homePtz(capability, scene.values) },
    [capability, scene.values],
  );
  return (
    <ViewportBoundary>
      <Inspector
        parts={scene.parts}
        context={scene.context}
        lines={scene.lines}
        lights={scene.lights}
        from={scene.mounted?.from}
        touch={isTouch()}
        model={type.model}
        camera={camera}
        {...props}
      />
    </ViewportBoundary>
  );
}

export default function PiecePage({ kind, typeId }: { kind: CatalogKind; typeId: TypeId }) {
  const found = catalogListing.get(typeId);
  const type = found?.kind === kind ? found : undefined;
  useDocumentTitle(type?.name);
  const layout = useLayoutMode();
  if (!type) return <NotFound />;
  use(loadPiece(typeId));
  return <Piece type={type} layout={layout} />;
}

function Piece({ type, layout }: { type: ListedType; layout: ReturnType<typeof useLayoutMode> }) {
  const piece = pieces.get(type.id)!;
  const [overrides, setOverrides] = useState(() => sharedOverrides(type));
  const [view, setView] = useState<'3d' | 'section'>('3d');
  const [showDimensions, setShowDimensions] = useState(true);
  const resetRef = useRef<() => void>(undefined);
  useSharedOverrides(type, overrides);
  useRestoredScroll();
  const { state, reload } = useWhereUsed(type);
  const [requested, setRequested] = useState(requestedByHash);
  const [draft, setDraft] = useState<ParamValues>();
  const open = resolveOpen(requested, state);
  const openUse = (next: OpenUse | undefined) => {
    setRequested(next);
    setDraft(undefined);
    writeHash(next?.useId);
  };

  const scrollTo = useRef(requested?.useId);
  useEffect(() => {
    const onHash = () => {
      const next = requestedByHash();
      if (next?.useId === undefined) return;
      scrollTo.current = next.useId;
      setRequested(next);
      setDraft(undefined);
    };
    return inScope((scope) => void scope.listen(window, 'hashchange', onHash));
  }, []);
  useEffect(() => {
    if (!open || scrollTo.current !== open.useId) return;
    const row = document.getElementById(rowId(open.homeId, open.useId));
    if (!row) return;
    scrollTo.current = undefined;
    row.scrollIntoView?.({ block: 'start' });
  });

  const [openHome, openId] = [open?.homeId, open?.useId];
  const shown = useMemo(() => {
    if (openId === undefined || state.status !== 'ready') return undefined;
    const data = state.homes.find((h) => h.home.id === openHome);
    const use = data?.uses.find((u) => u.id === openId);
    return data && use ? { data, use } : undefined;
  }, [openHome, openId, state]);

  const opening = type.kind === 'openings';
  const placed = isPlacedKind(type);
  const stub = opening && type.placement === 'wall' ? 'wall' : 'none';
  const scene = useMemo(() => {
    const values = effectiveParams(
      type,
      shown ? (draft ?? savableOverrides(type, shown.use.overrides)) : overrides,
    ).values;
    const ctx = shown
      ? contextOfUse(type, values, shown.data.model, shown.use.id)
      : previewContext(type, values);
    const parts = piece.parts(values, ctx);
    const mounted = placed ? mountingStage(type, ctx) : undefined;
    const section = opening
      ? sectionOf(parts, ctx, { stub, own: piece.section?.(values, ctx) })
      : [];
    return {
      values,
      ctx,
      parts,
      lines: piece.dimensions(values, ctx),
      lights: piece.emits?.(values, ctx) ?? [],
      context: stub === 'wall' ? wallStub(ctx) : (mounted?.context ?? []),
      mounted,
      section,
      sectionLabels: opening ? sectionLabels(section, ctx, { stub }) : [],
      issues: opening ? openingFitIssues(type, values, ctx) : [],
    };
  }, [type, piece, overrides, opening, placed, stub, shown, draft]);

  const ground =
    stub === 'wall'
      ? floorOf(scene.ctx)
      : scene.mounted
        ? scene.mounted.ground
        : type.placement === 'roof'
          ? undefined
          : 0;
  const home = keptQuery();
  const phone = layout !== 'desktop';

  return (
    <div className={`page piece-page ${phone ? `mobile ${layout}` : 'desktop'}`}>
      <header className="page-header">
        <SkButton className="page-back" variant="secondary" href={href({ page: 'catalog' }, home)}>
          ← Catalogue
        </SkButton>
        <h1>
          <TypeThumbnail type={type} /> {type.name}
        </h1>
        <div className="page-edit-line">
          <p className="piece-kind">{kindLine(type)}</p>
          <EditToggle className="page-edit" />
          <EditBadge />
        </div>
      </header>
      <main className="page-main">
        <p className="piece-description">{type.description}</p>
        {placed && <p className="piece-mounting">{mountingText(type)}</p>}
        <div className="piece-layout">
          <div className="piece-left">
            <section className="piece-stage" aria-label="Preview">
              {opening && (
                <SkSegmented
                  className="piece-views"
                  label="View"
                  size="compact"
                  options={VIEWS}
                  value={view}
                  onChange={(v) => setView(v === 'section' ? 'section' : '3d')}
                />
              )}
              {shown && (
                <p className="piece-showing" role="status">
                  Showing <strong>{shown.use.name}</strong> ({shown.use.where})
                  {opening && shown.use.source === 'git' ? ' in its real opening' : ''}
                  {draft ? ', with unsaved changes' : ''}.
                </p>
              )}
              <div className="piece-viewport">
                {view === 'section' ? (
                  <SectionView
                    shapes={scene.section}
                    labels={scene.sectionLabels}
                    floor={stub === 'wall' ? floorOf(scene.ctx) : undefined}
                  />
                ) : (
                  <PieceInspector
                    scene={scene}
                    type={type}
                    ground={ground}
                    showDimensions={showDimensions}
                    resetRef={resetRef}
                  />
                )}
              </div>
              {view === '3d' && (
                <div className="piece-tools">
                  <SkButton size="compact" variant="secondary" onClick={() => resetRef.current?.()}>
                    Reset view
                  </SkButton>
                  <SkCheckbox
                    className="piece-toggle"
                    size="compact"
                    checked={showDimensions}
                    onChange={setShowDimensions}
                  >
                    Dimensions
                  </SkCheckbox>
                </div>
              )}
              <h2 id="dimensions-title">Dimensions</h2>
              <dl className="piece-dimensions" aria-labelledby="dimensions-title">
                {scene.lines.map((line, i) => (
                  <div key={i}>
                    <dt>{line.name ?? `Dimension ${i + 1}`}</dt>
                    <dd>{line.label}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <TypePhotosNotes type={type} state={state} shown={!phone} />
          </div>
          <div className="piece-panel">
            <Playground
              type={type}
              values={scene.values}
              overrides={overrides}
              issues={scene.issues}
              onChange={setOverrides}
            />
            <DesignParams type={type} values={scene.values} />
            {isPlacedKind(type) && !isOutdoorKind(type) && state.status === 'ready' && (
              <Place type={type} homes={state.homes} params={overrides} defaultHomeId={home.home} />
            )}
            <Uses
              type={type}
              state={state}
              reload={reload}
              open={open}
              onOpen={openUse}
              draft={draft}
              onDraft={setDraft}
            />
            <TypePhotosNotes type={type} state={state} shown={phone} />
          </div>
        </div>
      </main>
    </div>
  );
}
