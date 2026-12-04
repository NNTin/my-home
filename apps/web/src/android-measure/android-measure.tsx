import {
  AndroidContext,
  AppInfo,
  AppLog,
  CaptureList,
  DraftList,
  EchoResult,
  PreparedOperation,
  SessionChallenge,
  SessionState,
  Thermal,
  VisionResult,
  VisionShowParams,
  type FeasibilityCapture,
} from '@my-home/shared/android';
import { LiveResponse } from '@my-home/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PROBE_PATH } from '../api/session';
import { SkButton } from '../hud/SkButton';
import { stopLoading } from '../loading/loading';
import { nativePort } from '../native/port';
import { chunkLoaded } from '../published/states';
import { useDocumentTitle } from '../routing';
import { createScope, inScope } from '../scope/scope';
import { NativeFailure, nativeClient } from './client';
import {
  androidReport,
  displayModeOf,
  type Echo,
  type MeasureData,
  type Probe,
  type XrResult,
} from './report';
import type { HandsOutcome } from './hands-report';
import { keepLocates, keptLocates, takeLeftover, type DepthRequest } from './locate-kept';
import { headline, type LocateOutcome } from './locate-report';
import { loadLocateStart } from '../walk/walkSession';
import { prepareSurface } from './surface';
import { measureXr } from './xr';
import { SuggestionCategories, useCategories } from '../vision/SuggestionCategories';
import { CATEGORY_NAMES, SUGGESTION_CATEGORIES } from '../vision/categories';
import { suggestionsOf } from '../vision/suggestions';
import './android-measure.css';

chunkLoaded('android-measure');

const ECHO_BYTES = [1024, 16 * 1024, 96 * 1024, 128 * 1024];
const ECHO_RUNS = 5;
const ANALYSABLE = ['ready', 'uploading', 'auth-required', 'retryable', 'refused', 'conflicted'];

const failure = (error: unknown) =>
  error instanceof NativeFailure
    ? `${error.code}: ${error.message}`
    : error instanceof Error
      ? error.message
      : String(error);

const clock = () => new Date().toISOString().slice(11, 19);

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function commitOfThePage(): Promise<string | undefined> {
  try {
    const live = LiveResponse.safeParse(await (await fetch('/api/health/live')).json());
    return live.success ? (live.data.commit ?? undefined) : undefined;
  } catch {
    return undefined;
  }
}

export default function AndroidMeasurePage() {
  useDocumentTitle('Android measurement');
  const scope = useMemo(() => createScope(), []);
  const app = useMemo(() => nativeClient(nativePort, scope), [scope]);
  const overlay = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLButtonElement>(null);
  const handsOverlay = useRef<HTMLDivElement>(null);
  const handsEnd = useRef<HTMLButtonElement>(null);
  const locateOverlay = useRef<HTMLDivElement>(null);
  const locateEnd = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [launchUrl, setLaunchUrl] = useState<string>();
  const [state, setState] = useState(nativePort.state());
  const [commit, setCommit] = useState<string>();
  const [info, setInfo] = useState<AppInfo>();
  const [channelError, setChannelError] = useState<string>();
  const [echoes, setEchoes] = useState<Echo[]>([]);
  const [checks, setChecks] = useState<{ at: string; outcome: string }[]>([]);
  const [thermal, setThermal] = useState<string>();
  const [binding, setBinding] = useState<string>();
  const [surface, setSurface] = useState<string>();
  const [prepare, setPrepare] = useState<MeasureData['prepare']>();
  const [captures, setCaptures] = useState<FeasibilityCapture[]>();
  const [appLog, setAppLog] = useState<string[]>();
  const [probes, setProbes] = useState<Probe[]>([]);
  const [xr, setXr] = useState<XrResult>();
  const [hands, setHands] = useState<HandsOutcome>();
  const [depth, setDepth] = useState<HandsOutcome>();
  const [locates, setLocates] = useState<LocateOutcome[]>(() => {
    const leftover = takeLeftover();
    const kept = [...keptLocates(), ...(leftover ? [leftover] : [])];
    if (leftover) keepLocates(kept);
    return kept;
  });

  const [locateStart, setLocateStart] = useState(() => loadLocateStart());
  const [record, setRecord] = useState(false);
  const [recordings, setRecordings] = useState<
    { name: string; url: string; megabytes: number; seconds: number }[]
  >([]);
  const locateHeadline = headline(locates.at(-1));

  const addLocate = (outcome: LocateOutcome) =>
    setLocates((all) => {
      const next = [...all, outcome];
      keepLocates(next);
      return next;
    });
  const [analysed, setAnalysed] = useState<VisionResult | { error: string }>();
  const [categories, setCategories] = useCategories();

  useEffect(() => {
    stopLoading();
    const unsubscribe = nativePort.onChange(() => setState(nativePort.state()));
    const reading = inScope(async (own) => {
      const found = await commitOfThePage();
      if (!own.ended) setCommit(found);
    });
    return () => {
      reading();
      unsubscribe();
      scope.end();
    };
  }, [scope]);

  const doing = async (what: string, run: () => Promise<void>) => {
    setBusy(what);
    try {
      await run();
    } finally {
      setBusy(undefined);
      setState(nativePort.state());
    }
  };

  const readApp = () =>
    doing('Asking the app…', async () => {
      try {
        const read = await app.request('app.info', {}, AppInfo);
        setInfo(read);
        setThermal((await app.request('device.thermal', {}, Thermal)).status);
        const listing = read.methods.includes('measure.captures')
          ? 'measure.captures'
          : 'captures.list';
        setCaptures((await app.request(listing, {}, CaptureList)).captures);
        if (read.methods.includes('app.log'))
          setAppLog((await app.request('app.log', {}, AppLog)).lines);
        setChannelError(undefined);
      } catch (error) {
        setChannelError(failure(error));
      }
    });

  const bind = () =>
    doing('Binding…', async () => {
      try {
        const challenge = await app.request('session.challenge', {}, SessionChallenge);
        const answered = await fetch(`/api/android/context?nonce=${challenge.nonce}`, {
          redirect: 'manual',
          cache: 'no-store',
        });
        if (!answered.ok) {
          setBinding(`the api answered the context with ${answered.type} ${answered.status}`);
          return;
        }
        const context = AndroidContext.safeParse(await answered.json());
        if (!context.success) {
          setBinding('the api answered a context of another shape');
          return;
        }
        if (context.data.keyId === undefined) {
          setBinding('the api has no signing key: the context is unsigned');
          return;
        }
        const state = await app.request('session.bind', { context: context.data }, SessionState);
        setBinding(
          state.bound
            ? `bound for ${(state.expiresInMs ?? 0) / 1000} s, signed by key ${context.data.keyId}`
            : 'not bound',
        );
      } catch (error) {
        setBinding(`refused, ${failure(error)}`);
      }
    });

  const installSurface = () =>
    doing('Handing over the camera surface…', async () => {
      const from = performance.now();
      try {
        const state = await prepareSurface(app);
        setSurface(
          `bundle ${state.bundle?.slice(0, 12) ?? 'none'}, protocol ${state.surfaceProtocol ?? 'none'}, in ${(performance.now() - from).toFixed(0)} ms`,
        );
      } catch (error) {
        setSurface(`refused, ${failure(error)}`);
      }
    });

  const roundTrips = () =>
    doing('Measuring round trips…', async () => {
      const measured: Echo[] = [];
      for (const bytes of ECHO_BYTES) {
        const payload = 'A'.repeat(bytes);
        const expected = await sha256(payload);
        const echo: Echo = { bytes, ms: [], intact: true };
        for (let run = 0; run < ECHO_RUNS; run++) {
          const from = performance.now();
          try {
            const answer = await app.request('measure.echo', { payload }, EchoResult, 10_000);
            echo.ms.push(performance.now() - from);
            if (answer.length !== bytes || answer.sha256 !== expected) echo.intact = false;
          } catch {
            echo.intact = false;
            break;
          }
        }
        measured.push(echo);
        setEchoes([...measured]);
      }
    });

  const checkChannel = () =>
    doing('Checking the channel…', async () => {
      const from = performance.now();
      let outcome: string;
      try {
        await app.request('app.info', {}, AppInfo, 3000);
        outcome = `answered in ${(performance.now() - from).toFixed(1)} ms`;
      } catch (error) {
        outcome = `no answer (${failure(error)}); state ${nativePort.state()}`;
      }
      setChecks((all) => [...all, { at: clock(), outcome }]);
    });

  const prepareCamera = () =>
    doing('Preparing the camera…', async () => {
      const from = performance.now();
      try {
        if (info?.methods.includes('vision.show'))
          await app.request(
            'vision.show',
            { show: SUGGESTION_CATEGORIES.filter((category) => categories[category]) },
            VisionShowParams,
          );
        const prepared = await app.request(
          'operations.prepare',
          { kind: 'capture' },
          PreparedOperation,
        );
        setPrepare({ ms: performance.now() - from });
        setLaunchUrl(prepared.launchUrl);
      } catch (error) {
        setPrepare({ error: failure(error) });
        setLaunchUrl(undefined);
      }
    });

  const probe = () =>
    doing('Asking the API…', async () => {
      const what = `GET ${PROBE_PATH}, redirect manual`;
      try {
        const response = await fetch(PROBE_PATH, { redirect: 'manual', cache: 'no-store' });
        setProbes((all) => [...all, { what, type: response.type, status: response.status }]);
      } catch (error) {
        setProbes((all) => [...all, { what, type: `failed: ${failure(error)}`, status: -1 }]);
      }
    });

  const startXr = async () => {
    if (!overlay.current || !end.current) return;
    setBusy('In AR…');
    try {
      setXr(await measureXr(overlay.current, end.current, scope));
    } finally {
      setBusy(undefined);
    }
  };

  const startHands = async (withDepth: boolean) => {
    if (!handsOverlay.current || !handsEnd.current) return;
    setBusy(withDepth ? 'In AR, with depth…' : 'In AR, with hands…');
    try {
      const { default: measureHands } = await import('./hands/android-hands');
      const measured = await measureHands({
        overlay: handsOverlay.current,
        end: handsEnd.current,
        depth: withDepth,
        scope,
        channel: nativePort.state(),
        thermal: async () =>
          nativePort.state() === 'bound'
            ? (await app.request('device.thermal', {}, Thermal)).status
            : undefined,
      });
      (withDepth ? setDepth : setHands)(measured);
    } catch (error) {
      (withDepth ? setDepth : setHands)({ failed: failure(error) });
    } finally {
      setBusy(undefined);
    }
  };

  const startLocate = async (depth: DepthRequest) => {
    if (!locateOverlay.current || !locateEnd.current) return;
    setBusy('In AR, locating…');
    try {
      const { default: measureLocate } = await import('./locate/android-locate');
      const run = await measureLocate({
        overlay: locateOverlay.current,
        end: locateEnd.current,
        scope,
        channel: nativePort.state(),
        depth,
        record,
        commit,
      });
      addLocate(run.outcome);
      if (run.recording) {
        const file = run.recording;
        setRecordings((all) => [
          ...all,
          {
            name: file.name,
            url: URL.createObjectURL(new Blob([file.bytes], { type: 'application/zip' })),
            megabytes: file.bytes.length / 1_000_000,
            seconds: file.seconds,
          },
        ]);
      }
    } catch (error) {
      addLocate({ failed: failure(error) });
    } finally {
      setLocateStart(loadLocateStart());
      setBusy(undefined);
    }
  };

  const suggest = () =>
    doing('Analysing the newest photo…', async () => {
      try {
        const listed = await app.request('captures.list', {}, DraftList);
        const newest = listed.captures
          .filter((draft) => ANALYSABLE.includes(draft.state))
          .sort((a, b) => a.ageMs - b.ageMs)[0];
        if (!newest) throw new Error('no photo of this account on the phone: Bind, then take one');
        setAnalysed(
          await app.request('vision.analyze', { captureId: newest.captureId }, VisionResult),
        );
      } catch (error) {
        setAnalysed({ error: failure(error) });
      }
    });

  const shown =
    analysed && !('error' in analysed) ? suggestionsOf(analysed.labels, categories) : [];

  const report = androidReport({
    when: new Date().toISOString(),
    userAgent: navigator.userAgent,
    origin: window.location.origin,
    commit,
    displayMode: displayModeOf((query) => window.matchMedia(query).matches),
    channel: { state, arrival: nativePort.arrival(), error: channelError },
    info,
    echoes,
    checks,
    thermal,
    binding,
    surface,
    prepare,
    captures,
    appLog,
    probes,
    xr,
    hands,
    depth,
    locates,
    suggestions:
      analysed &&
      ('error' in analysed
        ? analysed
        : {
            elapsedMs: analysed.elapsedMs,
            labels: analysed.labels.length,
            objects: analysed.objects.length,
            shown: shown.length,
            categoriesOn: SUGGESTION_CATEGORIES.filter((category) => categories[category]),
          }),
  });

  const copy = async () => {
    await navigator.clipboard.writeText(report);
    setCopied(true);
    scope.after(2000, () => setCopied(false));
  };

  const native = state === 'bound' || state === 'binding' || state === 'lost';

  return (
    <main className="android-measure">
      <h1>Android measurement</h1>
      <p>
        Channel: <strong>{state}</strong>
        {busy ? ` · ${busy}` : ''}
      </p>

      <h2>1. The app</h2>
      <div className="actions">
        <SkButton variant="primary" disabled={!native || !!busy} onClick={() => void readApp()}>
          Read the app
        </SkButton>
        <SkButton disabled={!native || !!busy} onClick={() => void roundTrips()}>
          Round trips
        </SkButton>
        <SkButton disabled={!native || !!busy} onClick={() => void checkChannel()}>
          Check the channel
        </SkButton>
        <SkButton disabled={!native || !!busy} onClick={() => void bind()}>
          Bind
        </SkButton>
        <SkButton disabled={!native || !!busy} onClick={() => void installSurface()}>
          Camera surface
        </SkButton>
      </div>

      <h2>2. The native camera</h2>
      <p>Prepare, open the camera within a minute, take one photo, close it, then read the app.</p>
      <div className="actions">
        <SkButton disabled={!native || !!busy} onClick={() => void prepareCamera()}>
          Prepare
        </SkButton>
        {launchUrl && (
          <SkButton variant="primary" href={launchUrl} onClick={() => setLaunchUrl(undefined)}>
            Open the camera
          </SkButton>
        )}
      </div>

      <h2>3. Sign-in</h2>
      <p>Once signed in, and once more after signing out in another tab.</p>
      <div className="actions">
        <SkButton disabled={!!busy} onClick={() => void probe()}>
          Ask the API
        </SkButton>
      </div>

      <h2>4. AR</h2>
      <p>Look around for a few seconds, tap the note twice, then End.</p>
      <div className="actions">
        <SkButton variant="primary" disabled={!!busy} onClick={() => void startXr()}>
          Start AR
        </SkButton>
      </div>

      <h2>5. Suggestions</h2>
      <p>Bind, take a photo with the camera, then analyse it. The toggles choose what is shown.</p>
      <div className="actions">
        <SkButton
          disabled={
            !native || !!busy || (info !== undefined && !info.methods.includes('vision.analyze'))
          }
          onClick={() => void suggest()}
        >
          Suggest for the newest photo
        </SkButton>
      </div>
      <SuggestionCategories choice={categories} onChange={setCategories} />
      {analysed && 'error' in analysed && <p role="status">{analysed.error}</p>}
      {analysed && !('error' in analysed) && (
        <ul aria-label="Suggestions">
          {shown.length === 0 && <li>No suggestion with these categories</li>}
          {shown.map((suggestion) => (
            <li key={suggestion.index}>
              {suggestion.text}: {CATEGORY_NAMES[suggestion.category]},{' '}
              {Math.round(suggestion.confidence * 100)} %
              {suggestion.types.length > 0 && `, catalogue: ${suggestion.types.join(', ')}`}
            </li>
          ))}
        </ul>
      )}

      <h2>6. Hands in AR</h2>
      <p>
        A dark room with three cubes. Hold your free hand in front of the camera: a skeleton follows
        it, a pinch grabs the cube the hand points at, opening the hand lets it go. Start run and
        follow the prompts; switch the delegate or cadence between runs. Keep going for 5 minutes,
        then End AR.
      </p>
      <div className="actions">
        <SkButton variant="primary" disabled={!!busy} onClick={() => void startHands(false)}>
          Start hands
        </SkButton>
      </div>

      <h2>7. Depth</h2>
      <p>The same room with depth sensing: hold the hand at arm's length, pinch, then End AR.</p>
      <div className="actions">
        <SkButton disabled={!!busy} onClick={() => void startHands(true)}>
          Start hands with depth
        </SkButton>
      </div>

      <h2>8. Locate</h2>
      <p>
        In the viewer, walk the figure to where you stand and face it the way the phone looks, then
        come back here (the start is kept after walk mode ends). Start, point at the floor, look
        around slowly until it finds you, then walk through rooms and outside. On a room corner,
        doorway or building corner, aim the centre at it on the floor and tap I am here. Each
        session is kept, also across a reload. Raw depth asks ARCore for unsmoothed depth; try it
        after the plain one.
      </p>
      <p role="status">
        {locateStart
          ? `Walk start: ready, ${Math.round((Date.now() - locateStart.savedAt) / 60_000)} min old${locateStart.figure.levelId ? ', inside' : ', outside'}`
          : 'Walk start: none. Walk the figure in the viewer first.'}
      </p>
      <div className="actions">
        <SkButton disabled={!!busy} onClick={() => void startLocate('default')}>
          Start locating
        </SkButton>
        <SkButton disabled={!!busy} onClick={() => void startLocate('raw')}>
          Start locating with raw depth
        </SkButton>
      </div>
      <label className="android-measure-record">
        <input
          type="checkbox"
          checked={record}
          disabled={!!busy}
          onChange={(event) => setRecord(event.target.checked)}
        />{' '}
        Record this session (camera video and every frame's data, up to 5 min or 120 MB, kept only
        in this page until you download it)
      </label>
      {recordings.length > 0 && (
        <ul aria-label="Recordings">
          {recordings.map((r) => (
            <li key={r.name}>
              <a href={r.url} download={r.name}>
                Download recording {r.name}
              </a>{' '}
              ({r.megabytes.toFixed(1)} MB, {r.seconds.toFixed(0)} s)
            </li>
          ))}
        </ul>
      )}

      {locateHeadline && (
        <p role="alert" className="android-measure-alert">
          {locateHeadline}
        </p>
      )}

      <h2>Result</h2>
      <textarea readOnly value={report} aria-label="Measurement as Markdown" />
      <div className="actions">
        <SkButton variant="primary" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </SkButton>
      </div>

      <div className="android-measure-overlay" ref={overlay}>
        <button type="button" className="android-measure-end" ref={end}>
          End AR
        </button>
        <p>Camera with a Sakuga overlay. Tap here twice, then End AR above.</p>
      </div>
      <div className="android-measure-overlay android-hands-overlay" ref={locateOverlay}>
        <button type="button" className="android-measure-end" ref={locateEnd}>
          End AR
        </button>
      </div>
      <div className="android-measure-overlay android-hands-overlay" ref={handsOverlay}>
        <button type="button" className="android-measure-end" ref={handsEnd}>
          End AR
        </button>
      </div>
    </main>
  );
}
