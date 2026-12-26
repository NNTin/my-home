import { createScope, type Scope } from '../scope/scope';
import { publish } from '../published/states';

export const PLANS = {
  viewer: { app: 0.25, homes: 0.05, home: 0.15, views: 0.05, scene: 0.15, textures: 0.35 },
  page: { app: 0.5, page: 0.5 },
} as const;

export type Plan = keyof typeof PLANS;
export type Step = { [P in Plan]: keyof (typeof PLANS)[P] }[Plan];

const SHOWN: Record<Plan, Step> = { viewer: 'scene', page: 'page' };

export const HOLD_MS = 1100;
export const LEAVE_MS = 180;
export const GIVE_UP_MS = 90_000;
export const ENDED_BY_MS = 5_000;

export function afterEffects(ms: number, run: () => void): () => void {
  const fx = (window as { SakugaFX?: { later?: (ms: number, run: () => void) => void } }).SakugaFX;
  const scope = createScope();
  if (fx?.later)
    fx.later(ms, () => {
      if (!scope.ended) run();
    });
  else scope.after(ms, run);
  return () => scope.end();
}

interface ProgressElement extends HTMLElement {
  set(n: number, instant?: boolean): void;
  reset(): void;
}

interface Session {
  plan: Plan;
  done: Map<string, number>;
  ending: boolean;
  scope: Scope;
}

let session: Session | undefined;
const waiting = new Set<() => void>();

export const loadingScreenUp = (): boolean =>
  session !== undefined || document.getElementById('boot') !== null;

export function afterLoading(run: () => void): () => void {
  if (!loadingScreenUp()) {
    run();
    return () => undefined;
  }
  waiting.add(run);
  return () => void waiting.delete(run);
}

export const loadingGone = (): Promise<void> =>
  new Promise((resolve) => {
    afterLoading(resolve);
  });

function gone() {
  publish('boot', 'gone');
  for (const run of [...waiting]) {
    waiting.delete(run);
    run();
  }
}

const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

function screen(): { boot: HTMLElement; bar: HTMLElement } {
  let boot = document.getElementById('boot');
  if (!boot) {
    boot = document.createElement('div');
    boot.id = 'boot';
    boot.className = 'boot';
    boot.innerHTML =
      '<div class="boot-card"><sakuga-progress label="Loading my-home"></sakuga-progress></div>';
    document.body.append(boot);
  }
  return { boot, bar: boot.querySelector('sakuga-progress') as HTMLElement };
}

const upgraded = (bar: HTMLElement): bar is ProgressElement =>
  typeof (bar as Partial<ProgressElement>).set === 'function';

function value(s: Session): number {
  let sum = 0;
  let complete = true;
  for (const [step, weight] of Object.entries(PLANS[s.plan])) {
    const done = s.done.get(step) ?? 0;
    sum += weight * done;
    if (done < 1) complete = false;
  }
  return complete ? 1 : Math.min(0.99, sum);
}

function remove(s: Session) {
  s.scope.end();
  if (session === s) session = undefined;
  document.getElementById('boot')?.remove();
  gone();
}

function end(s: Session, bar: HTMLElement) {
  s.ending = true;
  s.scope.after(ENDED_BY_MS, () => remove(s));
  const leave = () => {
    if (session !== s) return;
    if (calm()) return remove(s);
    s.scope.onEnd(
      afterEffects(HOLD_MS, () => {
        if (session !== s) return;
        document.getElementById('boot')?.setAttribute('data-leaving', '');
        s.scope.after(LEAVE_MS, () => remove(s));
      }),
    );
  };
  if (!upgraded(bar)) return leave();
  bar.addEventListener('sakuga:done', leave, { once: true });
}

function show(s: Session) {
  const { boot, bar } = screen();
  if ((s.done.get(SHOWN[s.plan]) ?? 0) >= 1) boot.setAttribute('data-backdrop', 'off');
  const v = value(s);
  if (upgraded(bar)) bar.set(v);
  if (v >= 1 && !s.ending) end(s, bar);
}

export function beginLoading(plan: Plan): void {
  if (session?.plan === plan && !session.ending) return;
  session?.scope.end();
  publish('boot', 'loading');
  const { boot, bar } = screen();
  boot.removeAttribute('data-leaving');
  boot.removeAttribute('data-backdrop');
  if (upgraded(bar)) bar.reset();
  const s: Session = {
    plan,
    done: new Map([['app', 1]]),
    ending: false,
    scope: createScope(),
  };
  session = s;
  s.scope.after(GIVE_UP_MS, () => remove(s));
  show(s);
}

export function loadingProgress(step: Step, fraction = 1): void {
  const s = session;
  if (!s || s.ending || !(step in PLANS[s.plan])) return;
  const f = Math.max(s.done.get(step) ?? 0, Math.min(1, Math.max(0, fraction)));
  if (f === s.done.get(step)) return;
  s.done.set(step, f);
  show(s);
}

export function stopLoading(plan?: Plan): void {
  if (plan !== undefined && session?.plan !== plan) return;
  if (session) remove(session);
  else {
    document.getElementById('boot')?.remove();
    gone();
  }
}

export function resetLoadingForTests(): void {
  session?.scope.end();
  session = undefined;
  waiting.clear();
}
