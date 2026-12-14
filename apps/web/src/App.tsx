import { inScope } from './scope/scope';
import type { HomeModel, HomeSummary } from '@my-home/shared';
import { lazy, Suspense, useEffect, useState } from 'react';
import { fetchHome, fetchHomes } from './api';
import { SignedOutNotice } from './overlay/SignedOut';
import { beginLoading, stopLoading, loadingProgress } from './loading/loading';
import { href, keptQuery, Link, useDocumentTitle, useRoute } from './routing';
import { androidMeasureRequested } from './routing/androidMeasureRequested';
import { canLeaveEdits } from './routing/navigationGuard';
import { Viewer } from './Viewer';
import { saveWalkSession } from './walk/walkSession';

function loadPage<T>(load: () => Promise<T>): () => Promise<T> {
  return () => {
    beginLoading('page');
    const chunk = load();
    void shownOnTheLoadingScreen(chunk);
    return chunk;
  };
}

async function shownOnTheLoadingScreen(chunk: Promise<unknown>) {
  try {
    await chunk;
  } catch {
    return stopLoading();
  }
  loadingProgress('page');
}

const CatalogPage = lazy(loadPage(() => import('./catalog-page/CatalogPage')));
const PetPage = lazy(loadPage(() => import('./piece-page/pet-page')));
const PiecePage = lazy(loadPage(() => import('./piece-page/PiecePage')));
const ConnectPage = lazy(loadPage(() => import('./connect-page/ConnectPage')));
const AndroidMeasurePage = lazy(loadPage(() => import('./android-measure/android-measure')));

type State =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'error'; message: string }
  | { status: 'ready'; homes: HomeSummary[]; model: HomeModel };

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

const homeFromUrl = () => new URLSearchParams(window.location.search).get('home');

function HomeViewer() {
  useDocumentTitle();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [homeId, setHomeId] = useState<string | null>(homeFromUrl);

  useEffect(() => {
    return inScope(async (scope) => {
      const { signal } = scope;
      beginLoading('viewer');
      scope.onEnd(() => stopLoading('viewer'));
      try {
        const { items } = await fetchHomes(signal);
        if (scope.ended) return;
        loadingProgress('homes');
        const id = homeId ?? items[0]?.id;
        if (!id) {
          stopLoading();
          return setState({ status: 'empty' });
        }
        const model = await fetchHome(id, signal);
        if (scope.ended) return;
        loadingProgress('home');
        setState({ status: 'ready', homes: items, model });
      } catch (err) {
        if (scope.ended) return;
        stopLoading();
        setState({ status: 'error', message: errorMessage(err) });
      }
    });
  }, [homeId]);

  const selectHome = (id: string) => {
    if (!canLeaveEdits()) return;
    const url = new URL(window.location.href);
    url.searchParams.set('home', id);
    window.history.replaceState(null, '', url);
    setHomeId(id);
  };

  return (
    <main className="app">
      {state.status === 'ready' ? (
        <Viewer
          key={state.model.id}
          model={state.model}
          homes={state.homes}
          onSelectHome={selectHome}
          onLayoutSaved={(model) =>
            setState((current) => (current.status === 'ready' ? { ...current, model } : current))
          }
        />
      ) : state.status === 'loading' ? null : (
        <section className="overlay" aria-label="Status">
          <h1>my-home</h1>
          {state.status === 'empty' && (
            <p>No homes yet. Run `pnpm db:seed` or import a home file.</p>
          )}
          {state.status === 'error' && <p className="error">API error: {state.message}</p>}
        </section>
      )}
    </main>
  );
}

function NotFound() {
  useDocumentTitle('Not found');
  useEffect(() => stopLoading(), []);
  return (
    <div className="page not-found">
      <main>
        <h1>Page not found</h1>
        <p>There is nothing at this address.</p>
        <p>
          <Link to={href({ page: 'viewer' }, keptQuery())}>← Home</Link>
        </p>
      </main>
    </div>
  );
}

function PageLoading() {
  return <div className="page" />;
}

export function App() {
  return (
    <>
      <Page />
      <SignedOutNotice />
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
      ) : route.page === 'pet' ? (
        <PetPage key={route.model} model={route.model} />
      ) : route.page === 'piece' ? (
        <PiecePage key={route.typeId} typeId={route.typeId} />
      ) : route.page === 'connect' || route.page === 'connect-allow' ? (
        <ConnectPage view={route.page === 'connect' ? 'setup' : 'allow'} />
      ) : (
        <NotFound />
      )}
    </Suspense>
  );
}
