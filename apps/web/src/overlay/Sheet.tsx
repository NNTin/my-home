import { inScope } from '../scope/scope';
import { publisher } from '../published/states';
import {
  createElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffectEvent,
} from 'react';

export type SheetSnap = 'collapsed' | 'half' | 'full';

export interface SheetTab<T extends string> {
  id: T;
  label: string;
  icon: string;
  badge?: number;
}

const COMPACT_PERCENT = 28;
const OPEN_SHARE = {
  bottom: { half: 0.5, full: 1 },
  side: { half: 0.45, full: 0.8 },
};

export function sheetSize(snap: SheetSnap, side: boolean, compact = false): string {
  if (snap === 'collapsed') return 'var(--sheet-collapsed)';
  if (compact && !side && snap === 'half') return `${COMPACT_PERCENT}%`;
  return `${OPEN_SHARE[side ? 'side' : 'bottom'][snap] * 100}%`;
}

export function nearestSnap(
  size: number,
  available: number,
  collapsed: number,
  side: boolean,
  compact = false,
): SheetSnap {
  const share = OPEN_SHARE[side ? 'side' : 'bottom'];
  const sizes: [SheetSnap, number][] = [
    ['collapsed', collapsed],
    ['half', available * (compact && !side ? COMPACT_PERCENT / 100 : share.half)],
    ['full', available * share.full],
  ];
  return sizes.reduce((best, next) =>
    Math.abs(next[1] - size) < Math.abs(best[1] - size) ? next : best,
  )[0];
}

const DRAG_THRESHOLD = 8;

interface Props<T extends string> {
  tabs: SheetTab<T>[];
  active: T;
  onTab(id: T): void;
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

export function Sheet<T extends string>({
  tabs,
  active,
  onTab,
  snap,
  onSnap,
  side,
  compact,
  children,
}: Props<T>) {
  const sheet = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | undefined>(undefined);
  const dragged = useRef(false);
  const open = snap !== 'collapsed';
  const axis = side ? 'width' : 'height';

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
    const collapsed = bar.current?.getBoundingClientRect()[axis] ?? 0;
    element.classList.remove('dragging');
    element.style[axis] = '';
    element.toggleAttribute('dragging', false);
    onSnap(nearestSnap(size, available, collapsed, side, compact));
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

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const next =
      e.key === 'Home'
        ? all[0]
        : e.key === 'End'
          ? all.at(-1)
          : step !== undefined && at >= 0
            ? all[(at + step + all.length) % all.length]
            : undefined;
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  const select = (id: T) => {
    if (id === active && open) return onSnap('collapsed');
    onTab(id);
    if (!open) onSnap('half');
  };

  return (
    <SheetFrame
      sheet={sheet}
      className={`sheet sheet-${snap}${side ? ' sheet-side' : ''}`}
      snap={snap}
      side={side}
    >
      <div
        ref={bar}
        className="sheet-bar"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onClickCapture={(e) => {
          if (!dragged.current) return;
          dragged.current = false;
          e.stopPropagation();
        }}
      >
        <div
          className="sheet-tabs"
          role="tablist"
          aria-label="Panels"
          aria-orientation={side ? 'vertical' : 'horizontal'}
          onKeyDown={onTabKey}
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`sheet-tab-${tab.id}`}
              aria-selected={tab.id === active}
              aria-controls="sheet-panel"
              tabIndex={tab.id === active ? 0 : -1}
              onClick={() => select(tab.id)}
            >
              <span className="sheet-tab-icon" aria-hidden="true">
                {tab.icon}
              </span>
              {tab.label}{' '}
              {tab.badge !== undefined && tab.badge > 0 && (
                <span className="badge" aria-label={`${tab.badge} open`}>
                  {tab.badge}
                </span>
              )}
            </button>
          ))}
        </div>
        {open && (
          <button
            type="button"
            className="sheet-size"
            aria-label={snap === 'full' ? 'Make the panel smaller' : 'Make the panel larger'}
            title={snap === 'full' ? 'Smaller' : 'Larger'}
            onClick={() => onSnap(snap === 'full' ? 'half' : 'full')}
          >
            <span aria-hidden="true">{snap === 'full' ? '⤡' : '⤢'}</span>
          </button>
        )}
        <button
          type="button"
          className="sheet-toggle"
          aria-expanded={open}
          aria-controls="sheet-panel"
          aria-label={open ? 'Close the panel' : 'Open the panel'}
          title={open ? 'Close the panel' : 'Open the panel'}
          onClick={() => onSnap(open ? 'collapsed' : 'half')}
        >
          <span className="sheet-arrow" aria-hidden="true" />
        </button>
      </div>
      <div
        className="sheet-body"
        role="tabpanel"
        id="sheet-panel"
        aria-labelledby={`sheet-tab-${active}`}
        hidden={!open}
      >
        {children}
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
