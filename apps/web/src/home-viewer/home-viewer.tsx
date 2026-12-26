import type { HomeModel, HomeSummary } from '@my-home/shared';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { failureOf, fetchHome, fetchHomes, openingOverridesApi, placementsApi } from '../api';
import { session } from '../api/session';
import { loadPieces } from '../catalog/load';
import { beginLoading, loadingProgress, stopLoading } from '../loading/loading';
import { knownOverrides } from '../placements/useOpeningOverrides';
import { chunkLoaded } from '../published/states';
import { problem, type Problem } from '../problem/problem';
import { ProblemNote } from '../problem/ProblemNote';
import { planColoursStored } from '../quality/planColours';
import { canLeaveEdits } from '../routing/navigationGuard';
import { useDocumentTitle } from '../routing';
import { prepareScene } from '../scene/prepare';
import { inScope, type Scope } from '../scope/scope';
import { Viewer } from './Viewer';

chunkLoaded('home-viewer');

type State =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'signed-out' }
  | { status: 'error'; problem: Problem }
  | { status: 'ready'; homes: HomeSummary[]; model: HomeModel };

const NOT_LOADED = 'The home could not be loaded. Check the connection and reload the page.';

const signedOutNow = () => session.signedOut;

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

export default function HomeViewer() {
  useDocumentTitle();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [homeId, setHomeId] = useState<string | null>(homeFromUrl);
  const [turn, setTurn] = useState(0);
  const signedOut = useSyncExternalStore(session.subscribe, signedOutNow);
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
  if (state.status === 'loading') return <main className={signedOut ? 'app app-plain' : 'app'} />;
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
