import { SkClose } from '../hud/SkClose';
import { InSheet } from '../hud/SurfaceHead';
import { inScope } from '../scope/scope';
import { publisher } from '../published/states';
import { SkIconButton } from '../hud/SkIconButton';
import {
  createElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffectEvent,
} from 'react';

export type SheetSnap = 'collapsed' | 'half' | 'full';

const PANEL_TITLES = {
  view: 'Views',
  furniture: 'Furniture',
  photos: 'Photos',
  requests: 'Requests',
};

export function sheetTitle(
  panel: keyof typeof PANEL_TITLES,
  adding = false,
  inspected?: string,
): string {
  if (adding) return 'Add furniture';
  return inspected ?? PANEL_TITLES[panel];
}

const COMPACT_PERCENT = 28;
const OPEN_SHARE = {
  bottom: { half: 0.5, full: 1 },
  side: { half: 0.45, full: 0.8 },
};

export function sheetSize(snap: SheetSnap, side: boolean, compact = false): string {
  if (snap === 'collapsed') return '0px';
  if (compact && !side && snap === 'half') return `${COMPACT_PERCENT}%`;
  return `${OPEN_SHARE[side ? 'side' : 'bottom'][snap] * 100}%`;
}

export function nearestSnap(
  size: number,
  available: number,
  side: boolean,
  compact = false,
): SheetSnap {
  const share = OPEN_SHARE[side ? 'side' : 'bottom'];
  const sizes: [SheetSnap, number][] = [
    ['collapsed', 0],
    ['half', available * (compact && !side ? COMPACT_PERCENT / 100 : share.half)],
    ['full', available * share.full],
  ];
  return sizes.reduce((best, next) =>
    Math.abs(next[1] - size) < Math.abs(best[1] - size) ? next : best,
  )[0];
}

const DRAG_THRESHOLD = 8;

interface Props {
  title: string | undefined;
  snap: SheetSnap;
  onSnap(snap: SheetSnap): void;
  side: boolean;
  compact?: boolean;
  children: ReactNode;
}

interface Drag {
  pointerId: number;
  from: number;
  size: number;
  moved: boolean;
}

export function Sheet({ title, snap, onSnap, side, compact, children }: Props) {
  const sheet = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | undefined>(undefined);
  const dragged = useRef(false);
  const open = snap !== 'collapsed';
  const axis = side ? 'width' : 'height';

  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    if (open && !wasOpen.current) {
      sheet.current?.querySelector<HTMLElement>('.sheet-toggle')?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    const hold = (e: TouchEvent) => e.preventDefault();
    element.addEventListener('touchmove', hold, { passive: false });
    return () => element.removeEventListener('touchmove', hold);
  }, []);

  const [sheetState] = useState(() => publisher('sheet'));
  useLayoutEffect(() => {
    const element = sheet.current;
    if (!element) return;
    const mark = () =>
      sheetState.set(
        element.style[axis] === '' && !element.hasAttribute('dragging') ? snap : 'moving',
      );
    mark();
    const watch = new MutationObserver(mark);
    watch.observe(element, { attributes: true, attributeFilter: ['style', 'dragging'] });
    return () => watch.disconnect();
  }, [sheetState, snap, axis]);
  useLayoutEffect(() => () => sheetState.clear(), [sheetState]);

  const along = (e: PointerEvent) => (side ? e.clientX : e.clientY);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const element = sheet.current;
    if (drag.current?.moved || !element || e.button > 0) return;
    const box = element.getBoundingClientRect();
    drag.current = { pointerId: e.pointerId, from: along(e), size: box[axis], moved: false };
    dragged.current = false;
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const element = sheet.current;
    if (!element || d?.pointerId !== e.pointerId) return;
    if (e.pointerType === 'mouse' && e.buttons === 0) return finish(e.pointerId);
    const delta = d.from - along(e);
    if (!d.moved) {
      if (Math.abs(delta) < DRAG_THRESHOLD) return;
      d.moved = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      element.classList.add('dragging');
      element.toggleAttribute('dragging', true);
    }
    const available = element.parentElement?.getBoundingClientRect()[axis] ?? Infinity;
    element.style[axis] = `${Math.max(0, Math.min(available, d.size + delta))}px`;
  };

  const finish = (pointerId: number) => {
    const d = drag.current;
    const element = sheet.current;
    if (d?.pointerId !== pointerId) return;
    drag.current = undefined;
    if (!element || !d.moved) return;
    dragged.current = true;
    const size = element.getBoundingClientRect()[axis];
    const available = element.parentElement?.getBoundingClientRect()[axis] ?? size;
    element.classList.remove('dragging');
    element.style[axis] = '';
    element.toggleAttribute('dragging', false);
    onSnap(nearestSnap(size, available, side, compact));
  };

  const end = useEffectEvent((e: globalThis.PointerEvent) => finish(e.pointerId));
  useEffect(
    () =>
      inScope((scope) => {
        scope.listen(window, 'pointerup', (e) => end(e));
        scope.listen(window, 'pointercancel', (e) => end(e));
      }),
    [],
  );

  return (
    <SheetFrame
      sheet={sheet}
      className={`sheet sheet-${snap}${side ? ' sheet-side' : ''}`}
      snap={snap}
      side={side}
    >
      <div
        ref={bar}
        className="sheet-header"
        hidden={!open}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onClickCapture={(e) => {
          if (!dragged.current) return;
          dragged.current = false;
          e.stopPropagation();
        }}
      >
        {title && <h2>{title}</h2>}
        <SkIconButton
          className="sheet-size"
          size="compact"
          appearance="clear"
          icon={snap === 'full' ? 'collapse' : 'expand'}
          label={snap === 'full' ? 'Make the panel smaller' : 'Make the panel larger'}
          onClick={() => onSnap(snap === 'full' ? 'half' : 'full')}
        />
        <SkClose
          className="sheet-toggle"
          appearance="clear"
          thing="the panel"
          onClose={() => onSnap('collapsed')}
        />
      </div>
      <div className="sheet-body" hidden={!open}>
        <InSheet value={true}>{children}</InSheet>
      </div>
    </SheetFrame>
  );
}

function SheetFrame({
  sheet,
  className,
  snap,
  side,
  children,
}: {
  sheet: RefObject<HTMLElement | null>;
  className: string;
  snap: SheetSnap;
  side: boolean;
  children: ReactNode;
}) {
  return createElement(
    'sakuga-sheet',
    {
      ref: sheet,
      className,
      snap,
      side: side || undefined,
      role: 'region',
      'aria-label': 'Panels',
    },
    children,
  );
}
