import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-abort-controller');

const CLEANUP_ABORTED_BUT_LEFT_THE_LOADING_SESSION = `
function HomeViewer() {
  const [homeId, setHomeId] = useState<string | null>(homeFromUrl);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    beginLoading('viewer');
    (async () => {
      const { items } = await fetchHomes(signal);
      loadingProgress('homes');
      const model = await fetchHome(homeId ?? items[0].id, signal);
      loadingProgress('home');
      setState({ status: 'ready', homes: items, model });
    })().catch((err: unknown) => {
      if (signal.aborted) return;
      stopLoading();
      setState({ status: 'error', message: errorMessage(err) });
    });
    return () => controller.abort();
  }, [homeId]);
}
`;

const ONE_SCOPE_OWNS_THE_FETCH_AND_THE_SESSION = `
function HomeViewer() {
  const [homeId, setHomeId] = useState<string | null>(homeFromUrl);
  useEffect(
    () =>
      inScope(async (scope) => {
        beginLoading('viewer');
        scope.onEnd(() => stopLoading('viewer'));
        try {
          const { items } = await fetchHomes(scope.signal);
          loadingProgress('homes');
          const model = await fetchHome(homeId ?? items[0].id, scope.signal);
          loadingProgress('home');
          setState({ status: 'ready', homes: items, model });
        } catch (err) {
          if (scope.ended) return;
          setState({ status: 'error', message: errorMessage(err) });
        }
      }),
    [homeId],
  );
}
`;

describe('stale-async/no-abort-controller', () => {
  it('fails the home loader as it was when its cleanup aborted the fetch and nothing else', () => {
    const messages = lint(CLEANUP_ABORTED_BUT_LEFT_THE_LOADING_SESSION);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^new AbortController\(\) is a second owner/);
    assert.match(messages[0], /apps\/web\/src\/scope\/scope\.ts.*scope\.signal/);
  });

  it('passes the loader whose scope owns the fetch and the loading session', () => {
    assert.deepEqual(lint(ONE_SCOPE_OWNS_THE_FETCH_AND_THE_SESSION), []);
  });

  it('fails window.AbortController, and passes a signal that is only passed on', () => {
    assert.equal(lint('const abort = new window.AbortController();').length, 1);
    assert.deepEqual(
      lint('const get = (url: string, signal?: AbortSignal) => fetch(url, { signal });'),
      [],
    );
  });
});
