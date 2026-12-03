import { navigate } from '../routing/navigation';
import { useListeners } from './useElement';

export function useLink(
  host: HTMLElement | null,
  href: string | undefined,
  { replace = false, document = false }: { replace?: boolean; document?: boolean } = {},
) {
  useListeners(host, {
    click:
      href === undefined
        ? undefined
        : (event) => {
            const e = event as MouseEvent;
            if (
              e.defaultPrevented ||
              e.button !== 0 ||
              e.metaKey ||
              e.ctrlKey ||
              e.shiftKey ||
              e.altKey
            )
              return;
            if (document || host?.hasAttribute('disabled')) return;
            const target = new URL(href, window.location.href);
            if (target.origin !== window.location.origin) return;
            e.preventDefault();
            navigate(target.pathname + target.search + target.hash, { replace });
          },
  });
}
