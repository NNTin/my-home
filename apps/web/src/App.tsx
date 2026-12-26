import { inScope, type Scope } from './scope/scope';
import type { HomeModel, HomeSummary } from '@my-home/shared';
import { lazy, Suspense, useEffect, useState } from 'react';
import { failureOf, fetchHome, fetchHomes, openingOverridesApi, placementsApi } from './api';
import { session } from './api/session';
import { loadPieces } from './catalog/load';
import { SignedOutNotice } from './overlay/SignedOut';
import { knownOverrides } from './placements/useOpeningOverrides';
import { problem, type Problem } from './problem/problem';
import { ProblemNote } from './problem/ProblemNote';
import { planColoursStored } from './quality/planColours';
import { beginLoading, stopLoading, loadingProgress } from './loading/loading';
import { prepareScene } from './scene/prepare';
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

async function withPieces<T>(page: Promise<T>): Promise<T> {
  const [loaded] = await Promise.all([page, loadPieces()]);
  return loaded;
}

const CatalogPage = lazy(loadPage(() => withPieces(import('./catalog-page/CatalogPage'))));
const PetPage = lazy(loadPage(() => import('./piece-page/pet-page')));
const PiecePage = lazy(loadPage(() => withPieces(import('./piece-page/PiecePage'))));
const ConnectPage = lazy(loadPage(() => import('./connect-page/ConnectPage')));
const AndroidMeasurePage = lazy(
  loadPage(() => withPieces(import('./android-measure/android-measure'))),
);

type State =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'signed-out' }
  | { status: 'error'; problem: Problem }
  | { status: 'ready'; homes: HomeSummary[]; model: HomeModel };

const NOT_LOADED = 'The home could not be loaded. Check the connection and reload the page.';

const homeFromUrl = () => new URLSearchParams(window.location.search).get('home');

const orNothing = async <T,>(asked: Promise<T>): Promise<T | undefined> => {
  try {
    return await asked;
  } catch {
    return undefined;
  }
};

async function homeOf(homeId: string | null, scope: Scope) {
  const { items } = await fetchHomes(scope.signal);
  if (scope.ended) return undefined;
  loadingProgress('homes');
  const id = homeId ?? items[0]?.id;
  if (!id) return { items };
  const [model, overrides, placements] = await Promise.all([
    fetchHome(id, scope.signal),
    orNothing(openingOverridesApi.list(id, scope.signal)),
    orNothing(placementsApi.list(id, scope.signal)),
  ]);
  return { items, model, overrides, placements };
}

function HomeViewer() {
  useDocumentTitle();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [homeId, setHomeId] = useState<string | null>(homeFromUrl);
  const [turn, setTurn] = useState(0);
  const waiting = state.status === 'signed-out';

  useEffect(() => {
    if (!waiting) return;
    const loadAgain = () => {
      setState({ status: 'loading' });
      setTurn((n) => n + 1);
    };
    if (session.signedOut) return session.whenSignedIn(loadAgain);
    return inScope(async (scope) => {
      await Promise.resolve();
      if (!scope.ended) loadAgain();
    });
  }, [waiting]);

  useEffect(() => {
    return inScope(async (scope) => {
      beginLoading('viewer');
      scope.onEnd(() => stopLoading('viewer'));
      try {
        const [found] = await Promise.all([homeOf(homeId, scope), loadPieces()]);
        if (scope.ended || !found) return;
        if (!found.model) {
          stopLoading();
          return setState({ status: 'empty' });
        }
        loadingProgress('home');
        await prepareScene(
          found.model,
          found.overrides && knownOverrides(found.overrides.items),
          found.placements,
          { planColours: planColoursStored(), ended: () => scope.ended },
        );
        if (scope.ended) return;
        setState({ status: 'ready', homes: found.items, model: found.model });
      } catch (err) {
        if (scope.ended) return;
        stopLoading();
        const { kind } = failureOf(err);
        if (kind === 'signed-out' || session.signedOut) return setState({ status: 'signed-out' });
        const sentence = kind === 'gone' ? 'This home was not found.' : NOT_LOADED;
        setState({ status: 'error', problem: problem(sentence, err) });
      }
    });
  }, [homeId, turn]);

  const selectHome = (id: string) => {
    if (!canLeaveEdits()) return;
    const url = new URL(window.location.href);
    url.searchParams.set('home', id);
    window.history.replaceState(null, '', url);
    setHomeId(id);
  };

  if (state.status === 'ready')
    return (
      <main className="app">
        <Viewer
          key={state.model.id}
          model={state.model}
          homes={state.homes}
          onSelectHome={selectHome}
          onLayoutSaved={(model) =>
            setState((current) => (current.status === 'ready' ? { ...current, model } : current))
          }
        />
      </main>
    );
  if (state.status === 'loading') return <main className="app" />;
  if (state.status === 'signed-out') return <main className="app app-plain" />;
  return (
    <main className="app app-plain">
      <section className="overlay" aria-label="Status">
        <h1>my-home</h1>
        {state.status === 'empty' ? (
          <p>No homes yet. Run `pnpm db:seed` or import a home file.</p>
        ) : (
          <ProblemNote problem={state.problem} className="error" />
        )}
      </section>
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
      <SignedOutNotice />
      <Page />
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
