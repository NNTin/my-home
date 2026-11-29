import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-liveness-guard');

const STOP_NOT_HONOURED_AFTER_THE_AWAITS = `
class Still {
  private request = 0;
  private queue: Promise<void> = Promise.resolve();

  show(inputs: TraceInputs, view: View) {
    const request = ++this.request;
    this.trace?.stop();
    this.queue = this.queue
      .then(() => (request === this.request ? this.begin(inputs, view) : undefined))
      .catch((error: unknown) => {
        this.failed = error instanceof Error ? error.message : String(error);
      });
  }

  private async begin(inputs: TraceInputs, view: View) {
    const meshes = traceMeshes(inputs);
    await whenTexturesArrived(inputs.materials, traceFinishes(meshes));
    this.trace = await Trace.create(canvas, settings);
    this.trace.start(buildTraceScene(inputs, meshes), view.camera);
  }

  stop() {
    this.request += 1;
    this.trace?.stop();
  }
}
`;

const THE_RUN_IS_ASKED_AFTER_EACH_AWAIT = `
class Still {
  private readonly runs = latestWins();
  private queue: Promise<void> = Promise.resolve();

  show(inputs: TraceInputs, view: View) {
    const run = this.runs.start();
    this.trace?.stop();
    this.queue = this.next(run, inputs, view);
  }

  private async begin(run: Scope, inputs: TraceInputs, view: View) {
    const meshes = traceMeshes(inputs);
    await whenTexturesArrived(inputs.materials, traceFinishes(meshes));
    if (run.ended) return;
    const made = await Trace.create(canvas, settings);
    if (run.ended) return made.dispose();
    this.trace = made;
    this.trace.start(buildTraceScene(inputs, meshes), view.camera);
  }

  stop() {
    this.runs.end();
    this.trace?.stop();
  }
}
`;

const EFFECTS_CHOICE_COUNTED_BY_HAND = `
let choice = 0;

export function useEffectsSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(stored);
  const set = (next: boolean) => {
    setOn(next);
    const fx = sakuga();
    const mine = ++choice;
    if (!fx) return;
    if (next) fx.calm = false;
    else
      afterEffects(FLIP_MS, () => {
        if (mine === choice) fx.calm = true;
      });
  };
  return [on, set];
}
`;

const EFFECTS_CHOICE_AS_A_RUN = `
const choices = latestWins();

export function useEffectsSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(stored);
  const set = (next: boolean) => {
    setOn(next);
    const fx = sakuga();
    const choice = choices.start();
    if (!fx) return;
    if (next) fx.calm = false;
    else afterEffects(choice, FLIP_MS, () => (fx.calm = true));
  };
  return [on, set];
}
`;

const FLAG_SET_IN_THE_CLEANUP = `
function useThumbnail(type: CatalogType) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let live = true;
    const start = async () => {
      const made = await thumbnailer().get(type.id);
      if (live) setUrl(made);
    };
    void start();
    return () => {
      live = false;
    };
  }, [type]);
  return url;
}
`;

const FLAG_READ_IN_A_CHAIN = `
function usePlacements(homeId: string) {
  useEffect(() => {
    let cancelled = false;
    api
      .list(homeId)
      .then(({ items }) => {
        if (cancelled) return;
        dispatch({ type: 'refresh', items });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [homeId]);
}
`;

const FLAG_SET_BY_A_RETURNED_DISPOSE = `
function createTufts(scene: Scene) {
  let gone = false;
  scene.onBeforeRender = () => {
    if (!gone) update();
  };
  return {
    dispose() {
      gone = true;
    },
  };
}
`;

describe('stale-async/no-liveness-guard', () => {
  it('fails the still as it was when Stop was not honoured: a request counted by hand', () => {
    const messages = lint(STOP_NOT_HONOURED_AFTER_THE_AWAITS, 'still.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^this\.request is a hand-made "is this still wanted" guard/);
    assert.match(messages[0], /latestWins\(\).*run\.ended/);
    assert.match(messages[0], /apps\/web\/src\/scope\/scope\.ts/);
  });

  it('passes the still whose run is asked after each await', () => {
    assert.deepEqual(lint(THE_RUN_IS_ASKED_AFTER_EACH_AWAIT, 'still.ts'), []);
  });

  it('fails the Effects choice counted by hand, the guard its delayed callback was given', () => {
    const messages = lint(EFFECTS_CHOICE_COUNTED_BY_HAND, 'effects.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^choice is a hand-made/);
  });

  it('passes the Effects choice as a run of latestWins', () => {
    assert.deepEqual(lint(EFFECTS_CHOICE_AS_A_RUN, 'effects.ts'), []);
  });

  it('fails a flag set in a cleanup and read in a callback, whatever its name', () => {
    for (const [code, name] of [
      [FLAG_SET_IN_THE_CLEANUP, 'live'],
      [FLAG_SET_IN_THE_CLEANUP.replaceAll('live', 'current'), 'current'],
      [FLAG_READ_IN_A_CHAIN, 'cancelled'],
      [FLAG_SET_BY_A_RETURNED_DISPOSE, 'gone'],
      [
        'const later = (run: () => void) => { let live = true; fx.later(() => live && run()); return () => void (live = false); };',
        'live',
      ],
      [
        'function Frame() { const p = pending.current; const generation = ++p.generation; ' +
          'const done = () => { if (p.generation !== generation) return; settle(); }; }',
        'p.generation',
      ],
    ]) {
      const messages = lint(code);
      assert.equal(messages.length, 1, code);
      assert.ok(messages[0].startsWith(`${name} is a hand-made`), messages[0]);
    }
  });

  it('passes a flag that goes both ways or is set by a listener, a loop index, and plain counters', () => {
    for (const code of [
      'let dragging = false; const down = () => { dragging = true; }; ' +
        'const up = () => { dragging = false; }; const move = () => { if (dragging) drag(); };',
      'let warned = false; const warn = () => { if (warned) return; warned = true; tell(); };',
      'let found = false; for (const item of items) if (item.ok) found = true; if (found) go();',
      'function Hud() { useEffect(() => { let left = false; const leave = () => { left = true; }; ' +
        'const back = () => { if (left) resume(); }; return listen(leave, back); }, []); }',
      'for (let i = 0; i < result.length; i++) result = result.filter((_, j) => j !== i);',
      'let id = 0; const next = () => `piece-${++id}`;',
      'let count = 0; items.forEach(() => { count += 1; }); if (count === limit) stop();',
      'class Walk { private frames = 0; tick() { this.frames += 1; if (this.frames === 60) this.report(); } }',
      'const live = useRef(false);',
    ])
      assert.deepEqual(lint(code), [], code);
  });
});
