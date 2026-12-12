import { createScope } from '../scope/scope';
import { canLeaveEdits } from './navigationGuard';
import {
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type MouseEvent,
} from 'react';
import { parseRoute, type Route } from './routes';

const NAVIGATE_EVENT = 'my-home:navigate';

interface EntryState {
  scrollY?: number;
}

const entryState = (): EntryState => {
  const state: unknown = window.history.state;
  return state !== null && typeof state === 'object' ? state : {};
};

export function navigate(to: string, { replace = false }: { replace?: boolean } = {}): void {
  const target = new URL(to, window.location.href);
  const current = window.location;
  if (target.href === current.href) return;
  const pageChanged = target.pathname !== current.pathname;
  if (pageChanged && !canLeaveEdits()) return;
  if (replace) window.history.replaceState(window.history.state, '', target);
  else {
    window.history.replaceState({ ...entryState(), scrollY: window.scrollY }, '');
    window.history.pushState(null, '', target);
  }
  if (pageChanged && !replace && window.scrollY > 0) window.scrollTo({ top: 0 });
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

function subscribe(onChange: () => void) {
  const scope = createScope();
  scope.listen(window, 'popstate', onChange);
  scope.listen(window, NAVIGATE_EVENT, onChange);
  return () => scope.end();
}

export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

export function useRoute(): Route {
  const pathname = usePathname();
  return useMemo(() => parseRoute(pathname), [pathname]);
}

export function useRestoredScroll(): void {
  useLayoutEffect(() => {
    const y = entryState().scrollY;
    if (typeof y === 'number' && y > 0) window.scrollTo({ top: y });
  }, []);
}

function isPlainClick(e: MouseEvent<HTMLAnchorElement>): boolean {
  return (
    !e.defaultPrevented &&
    e.button === 0 &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.shiftKey &&
    !e.altKey &&
    (!e.currentTarget.target || e.currentTarget.target === '_self')
  );
}

export function Link({
  to,
  replace,
  onClick,
  ...props
}: { to: string; replace?: boolean } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      {...props}
      href={to}
      onClick={(e) => {
        onClick?.(e);
        if (!isPlainClick(e)) return;
        const target = new URL(to, window.location.href);
        if (target.origin !== window.location.origin) return;
        e.preventDefault();
        navigate(target.pathname + target.search + target.hash, {
          ...(replace !== undefined && { replace }),
        });
      }}
    />
  );
}
