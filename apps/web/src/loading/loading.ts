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

export function afterEffects(ms: number, run: () => void): () => void {
  const fx = (window as { SakugaFX?: { later?: (ms: number, run: () => void) => void } }).SakugaFX;
  if (fx?.later) {
    let live = true;
    fx.later(ms, () => live && run());
    return () => {
      live = false;
    };
  }
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
}

interface ProgressElement extends HTMLElement {
  set(n: number, instant?: boolean): void;
  reset(): void;
}

interface Session {
  plan: Plan;
  done: Map<string, number>;
  ending: boolean;
  timers: (() => void)[];
}

let session: Session | undefined;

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

function clearTimers(s: Session) {
  for (const cancel of s.timers) cancel();
  s.timers = [];
}

function wait(s: Session, ms: number, run: () => void) {
  const timer = setTimeout(run, ms);
  s.timers.push(() => clearTimeout(timer));
}

function remove(s: Session) {
  clearTimers(s);
  if (session === s) session = undefined;
  document.getElementById('boot')?.remove();
}

function end(s: Session, bar: HTMLElement) {
  s.ending = true;
  const leave = () => {
    if (session !== s) return;
    if (calm()) return remove(s);
    s.timers.push(
      afterEffects(HOLD_MS, () => {
        if (session !== s) return;
        document.getElementById('boot')?.setAttribute('data-leaving', '');
        wait(s, LEAVE_MS, () => remove(s));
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
  if (session) clearTimers(session);
  const { boot, bar } = screen();
  boot.removeAttribute('data-leaving');
  boot.removeAttribute('data-backdrop');
  if (upgraded(bar)) bar.reset();
  const s: Session = { plan, done: new Map([['app', 1]]), ending: false, timers: [] };
  session = s;
  wait(s, GIVE_UP_MS, () => remove(s));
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
  else document.getElementById('boot')?.remove();
}

export function resetLoadingForTests(): void {
  if (session) clearTimers(session);
  session = undefined;
}
