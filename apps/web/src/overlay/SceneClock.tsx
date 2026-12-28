import {
  createElement,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useClockHidden, useClockOutlet } from '../hud/clockOutlet';
import { SkIconButton } from '../hud/SkIconButton';
import { useHost } from '../hud/useElement';
import { clockMinute, clockText, wrapMinute } from '../lighting/sceneTime';
import { useCloseLayer } from '../keys/closeLayers';
import { inScope } from '../scope/scope';
import { stopLapse, useLapse } from '../lighting/timeLapse';

const TURN = Math.PI * 2;
const SIZE = 168;
const CENTER = SIZE / 2;
const RADII = { hour: 37, minute: 62 };
const CYCLE = { hour: 720, minute: 60 };
const HANDS = ['hour', 'minute'] as const;
const STEPS = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };
type Hand = (typeof HANDS)[number];

interface ClockElement extends HTMLElement {
  grip?(node: HTMLElement, held: boolean, speed?: number, angle?: number): void;
  release?(face: HTMLElement, angle: number, speed: number): void;
}

interface Drag {
  hand: Hand;
  pointer: number;
  start: number;
  minute: number;
  angle: number;
  turn: number;
  time: number;
  speed: number;
}

const angleOf = (minute: number, hand: Hand) => ((minute % CYCLE[hand]) * TURN) / CYCLE[hand];
const handPosition = (angle: number, radius: number) =>
  [CENTER + radius * Math.sin(angle), CENTER - radius * Math.cos(angle)] as const;
const TICKS = Array.from({ length: 12 }, (_, i) => ({
  from: handPosition((i * TURN) / 12, i % 3 === 0 ? 67 : 71),
  to: handPosition((i * TURN) / 12, 76),
  cardinal: i % 3 === 0,
}));

export function ClockMode({ simulated }: { simulated: boolean }) {
  const lapse = useLapse();
  const mode = lapse ? `Time lapse, ${lapse}×` : simulated ? 'Simulated' : 'Live';
  return (
    <span className="scene-clock-mode" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M11.5 21a9 9 0 1 1 9.3-9.6M12 6v6l3-2" />
        {simulated ? (
          <path d="m14 18 5.7-5.7 2 2L16 20l-3 1z" />
        ) : (
          <path d="m14 17 2.5 2.5L22 14" />
        )}
      </svg>
      <span className="scene-clock-tip">{mode}</span>
    </span>
  );
}

export interface SceneClockProps {
  minute: number;
  simulated: boolean;
  open: boolean;
  showChip: boolean;
  focusOnOpen: boolean;
  onToggle(): void;
  onDismiss(): void;
  onMinute(minute: number): void;
  onReset(): void;
  onScrub(active: boolean): void;
}

export function SceneClock(props: SceneClockProps) {
  const outlet = useClockOutlet();
  const hidden = useClockHidden();
  const shown = useRef<Element>(null);
  const lapse = useLapse();
  useCloseLayer(props.onToggle, shown, props.open && !hidden);
  if (hidden) return null;
  const clock = <Clock {...props} onToggle={lapse ? stopLapse : props.onToggle} />;
  return outlet ? createPortal(clock, outlet) : clock;
}

function Clock({
  minute,
  simulated,
  open,
  showChip,
  focusOnOpen,
  onToggle,
  onDismiss,
  onMinute,
  onReset,
  onScrub,
}: SceneClockProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const face = useRef<HTMLDivElement>(null);
  const [element, attachClock] = useHost<ClockElement>();
  const field = useRef<HTMLInputElement>(null);
  const drag = useRef<Drag>(undefined);
  const [picked, setPicked] = useState<Hand>();
  const [draft, setDraft] = useState<string>();
  const id = useId();
  const mode = simulated ? 'Simulated' : 'Live';
  const text = clockText(minute);

  const dismissOutside = useEffectEvent((event: Event) => {
    if (!element || event.composedPath().includes(element)) return;
    field.current?.blur();
    onDismiss();
  });
  useEffect(() => {
    if (!open) return;
    if (focusOnOpen) trigger.current?.focus();
    return inScope((scope) => void scope.listen(document, 'pointerdown', dismissOutside));
  }, [open, focusOnOpen]);

  const pointerAngle = (event: PointerEvent<HTMLButtonElement>): number => {
    const rect = face.current!.getBoundingClientRect();
    return Math.atan2(
      event.clientX - rect.x - rect.width / 2,
      rect.y + rect.height / 2 - event.clientY,
    );
  };

  const start = (hand: Hand, event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      hand,
      pointer: event.pointerId,
      start: minute,
      minute,
      angle: pointerAngle(event),
      turn: 0,
      time: event.timeStamp,
      speed: 0,
    };
    setPicked(hand);
    onScrub(true);
    element?.grip?.(
      event.currentTarget.firstElementChild as HTMLElement,
      true,
      0,
      (angleOf(minute, hand) * 360) / TURN,
    );
  };

  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    const angle = pointerAngle(event);
    const delta = Math.atan2(Math.sin(angle - active.angle), Math.cos(angle - active.angle));
    active.turn += delta;
    active.speed = (delta * RADII[active.hand] * 1000) / Math.max(8, event.timeStamp - active.time);
    active.angle = angle;
    active.time = event.timeStamp;
    const next = wrapMinute(active.start + Math.round((active.turn * CYCLE[active.hand]) / TURN));
    element?.grip?.(
      event.currentTarget.firstElementChild as HTMLElement,
      true,
      active.speed,
      (angleOf(next, active.hand) * 360) / TURN,
    );
    if (next === active.minute) return;
    active.minute = next;
    onMinute(next);
  };

  const finish = (event: PointerEvent<HTMLButtonElement>, committed: boolean) => {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    drag.current = undefined;
    setPicked(undefined);
    onScrub(false);
    const angle = angleOf(active.minute, active.hand);
    element?.grip?.(
      event.currentTarget.firstElementChild as HTMLElement,
      false,
      0,
      (angle * 360) / TURN,
    );
    if (
      committed &&
      active.minute !== active.start &&
      event.timeStamp - active.time <= 90 &&
      face.current
    )
      element?.release?.(face.current, angle - Math.PI / 2, active.speed);
  };

  const keyHand = (hand: Hand, event: KeyboardEvent<HTMLButtonElement>) => {
    const step = STEPS[event.key as keyof typeof STEPS];
    if (!step || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    event.stopPropagation();
    onMinute(wrapMinute(minute + step * (hand === 'hour' ? 60 : 1)));
  };

  const commit = () => {
    if (draft === undefined) return;
    const next = clockMinute(draft.replace(/^(\d{2})(\d{2})$/, '$1:$2'));
    setDraft(undefined);
    if (next !== undefined && next !== minute) onMinute(next);
  };

  const chip = (
    <div slot="trigger" className="scene-clock-chip-slot" hidden={!showChip}>
      <button
        type="button"
        ref={trigger}
        className="scene-clock-trigger"
        aria-label={`Scene clock, ${text}, ${mode}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        <span>{text}</span>
        <ClockMode simulated={simulated} />
      </button>
    </div>
  );
  const dial = (
    <section
      id={id}
      aria-label="Scene clock"
      className="scene-clock-dial"
      aria-hidden={!open || undefined}
      inert={!open}
    >
      <div className="scene-clock-face" ref={face}>
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
          {TICKS.map(({ from, to, cardinal }, i) => (
            <line
              key={i}
              x1={from[0]}
              y1={from[1]}
              x2={to[0]}
              y2={to[1]}
              strokeWidth={cardinal ? 3 : 1.6}
            />
          ))}
          {HANDS.map((hand) => {
            const to = handPosition(angleOf(minute, hand), RADII[hand]);
            return (
              <line
                key={hand}
                x1={CENTER}
                y1={CENTER}
                x2={to[0]}
                y2={to[1]}
                strokeWidth={hand === 'hour' ? 8 : 4}
              />
            );
          })}
          <circle cx={CENTER} cy={CENTER} r={5} />
        </svg>
        {HANDS.map((hand) => {
          const [x, y] = handPosition(angleOf(minute, hand), RADII[hand]);
          return (
            <button
              key={hand}
              type="button"
              role="slider"
              aria-label={hand === 'hour' ? 'Scene hour' : 'Scene minute'}
              aria-valuemin={0}
              aria-valuemax={hand === 'hour' ? 23 : 59}
              aria-valuenow={hand === 'hour' ? Math.floor(minute / 60) : minute % 60}
              aria-valuetext={text}
              className="scene-clock-hand"
              data-picked={picked === hand || undefined}
              style={{ left: `${(x / SIZE) * 100}%`, top: `${(y / SIZE) * 100}%` }}
              onPointerDown={(event) => start(hand, event)}
              onPointerMove={move}
              onPointerUp={(event) => finish(event, true)}
              onPointerCancel={(event) => finish(event, false)}
              onLostPointerCapture={(event) => finish(event, false)}
              onContextMenu={(event) => event.preventDefault()}
              onKeyDown={(event) => keyHand(hand, event)}
            >
              <span />
            </button>
          );
        })}
      </div>
      <div className="scene-clock-fields">
        <input
          ref={field}
          aria-label="Scene time in 24-hour format"
          autoComplete="off"
          inputMode="numeric"
          maxLength={5}
          placeholder="HH:MM"
          value={draft ?? text}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            }
            if (event.key === 'Escape') {
              event.stopPropagation();
              if (draft !== undefined) setDraft(undefined);
              else onToggle();
            }
          }}
        />
        {simulated && (
          <span className="scene-clock-reset">
            <SkIconButton
              label="Back to live"
              title=""
              icon="clock-reset"
              dir="ccw"
              size="compact"
              onClick={() => {
                field.current?.focus();
                onReset();
              }}
            />
            <span className="scene-clock-tip" aria-hidden="true">
              Back to live
            </span>
          </span>
        )}
      </div>
    </section>
  );
  return createElement(
    'sakuga-scene-clock',
    { ref: attachClock, className: 'scene-clock', open: open || undefined },
    chip,
    dial,
  );
}
