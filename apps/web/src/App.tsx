import { lazy, Suspense, useEffect, useState } from 'react';
import { loadPieces, loadTypes } from './catalog/load';
import { SignedOutNotice } from './overlay/SignedOut';
import { beginLoading, stopLoading, loadingProgress, type Plan } from './loading/loading';
import { usePathname, useRoute } from './routing';
import { NotFound } from './overlay/NotFound';
import { PageBoundary } from './overlay/PageFailed';
import { inScope } from './scope/scope';
import { androidMeasureRequested } from './routing/androidMeasureRequested';
import { saveWalkSession } from './walk/walkSession';

function loadPage<T>(load: () => Promise<T>, plan: Plan = 'page'): () => Promise<T> {
  return () => {
    beginLoading(plan);
    const chunk = load();
    void shownOnTheLoadingScreen(chunk, plan);
    return chunk;
  };
}

async function shownOnTheLoadingScreen(chunk: Promise<unknown>, plan: Plan) {
  try {
    await chunk;
  } catch {
    return stopLoading();
  }
  if (plan === 'page') loadingProgress('page');
}

async function withPieces<T>(page: Promise<T>): Promise<T> {
  const [loaded] = await Promise.all([page, loadPieces()]);
  return loaded;
}

async function withTypes<T>(page: Promise<T>): Promise<T> {
  const [loaded] = await Promise.all([page, loadTypes()]);
  return loaded;
}

const viewerChunk = loadPage(() => import('./home-viewer/home-viewer'), 'viewer');
type ViewerPage = Awaited<ReturnType<typeof viewerChunk>>['default'];
const CatalogPage = lazy(loadPage(() => withTypes(import('./catalog-page/CatalogPage'))));
const PetPage = lazy(loadPage(() => import('./piece-page/pet-page')));
const PersonPage = lazy(loadPage(() => import('./piece-page/person-page')));
const AgentSpotsPage = lazy(loadPage(() => import('./agent-spots/AgentSpotsPage')));
const PiecePage = lazy(loadPage(() => withTypes(import('./piece-page/PiecePage'))));
const ConnectPage = lazy(loadPage(() => import('./connect-page/ConnectPage')));
const AndroidMeasurePage = lazy(
  loadPage(() => withPieces(import('./android-measure/android-measure'))),
);

function HomeViewer() {
  const [page, setPage] = useState<{ Loaded?: ViewerPage; failure?: unknown }>({});

  useEffect(
    () =>
      inScope(async (scope) => {
        scope.onEnd(() => stopLoading('viewer'));
        try {
          const { default: Loaded } = await viewerChunk();
          if (!scope.ended) setPage({ Loaded });
        } catch (failure) {
          if (!scope.ended) setPage({ failure });
        }
      }),
    [],
  );

  if (page.failure !== undefined) throw page.failure;
  if (page.Loaded) return <page.Loaded />;
  return <main className="app" />;
}

function PageLoading() {
  return <div className="page" />;
}

export function App() {
  const at = usePathname();
  return (
    <>
      <SignedOutNotice />
      <PageBoundary at={at}>
        <Page />
      </PageBoundary>
    </>
  );
}

function Page() {
  const route = useRoute();

  useEffect(() => {
    if (route.page !== 'viewer') saveWalkSession(undefined);
  }, [route.page]);

  if (route.page === 'viewer' && androidMeasureRequested(window.location.search))
    return (
      <Suspense fallback={<PageLoading />}>
        <AndroidMeasurePage />
      </Suspense>
    );
  if (route.page === 'viewer') return <HomeViewer />;
  return (
    <Suspense fallback={<PageLoading />}>
      {route.page === 'catalog' ? (
        <CatalogPage />
      ) : route.page === 'agent-spots' ? (
        <AgentSpotsPage />
      ) : route.page === 'pet' ? (
        <PetPage key={route.model} model={route.model} />
      ) : route.page === 'person' ? (
        <PersonPage key={route.model} model={route.model} />
      ) : route.page === 'piece' ? (
        <PiecePage key={route.typeId} kind={route.kind} typeId={route.typeId} />
      ) : route.page === 'connect' || route.page === 'connect-allow' ? (
        <ConnectPage view={route.page === 'connect' ? 'setup' : 'allow'} />
      ) : (
        <NotFound />
      )}
    </Suspense>
  );
}
