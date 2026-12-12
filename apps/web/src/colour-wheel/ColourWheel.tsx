import {
  createElement,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { SkField } from '../hud/SkField';
import { useHost } from '../hud/useElement';
import { loadElement } from './element';
import {
  hexToHsv,
  hsvToHex,
  parseHex,
  percent,
  sameColour,
  stepHsv,
  wrapHue,
  type Hsv,
} from './hsv';
import './colour-wheel.css';

const RING = 0.23;

type Axis = 'hue' | 'area';

interface WheelElement extends HTMLElement {
  grip?(node: HTMLElement, held: boolean, speed?: number, angle?: number): void;
  picked?(node: HTMLElement, word?: boolean): void;
}

interface Drag {
  axis: Axis;
  pointer: number;
  x: number;
  y: number;
  time: number;
}

export interface ColourWheelProps {
  label: string;
  value: string;
  onInput?: ((hex: string) => void) | undefined;
  onChange(hex: string): void;
}

function fromPointer(axis: Axis, hsv: Hsv, event: PointerEvent<HTMLElement>): Hsv {
  const box = event.currentTarget.getBoundingClientRect();
  const [x, y] = [event.clientX - box.left, event.clientY - box.top];
  if (axis === 'hue') {
    const angle = Math.atan2(x - box.width / 2, box.height / 2 - y);
    return { ...hsv, h: wrapHue((angle * 180) / Math.PI) };
  }
  const unit = (n: number) => Math.min(1, Math.max(0, n));
  return { ...hsv, s: unit(x / (box.width || 1)), v: unit(1 - y / (box.height || 1)) };
}

export function ColourWheel({ label, value, onInput, onChange }: ColourWheelProps) {
  const [hsv, setHsv] = useState(() => hexToHsv(value));
  const [dragging, setDragging] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [element, attach] = useHost<WheelElement>();
  const latest = useRef(hsv);
  const drag = useRef<Drag>(undefined);
  const hueKnob = useRef<HTMLSpanElement>(null);
  const areaKnob = useRef<HTMLSpanElement>(null);
  const swatch = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    void loadElement();
  }, []);

  if (!dragging && draft === undefined && !sameColour(hsv, value)) setHsv(hexToHsv(value));

  const show = (next: Hsv) => {
    latest.current = next;
    setHsv(next);
  };
  const knobOf = (axis: Axis): RefObject<HTMLSpanElement | null> =>
    axis === 'hue' ? hueKnob : areaKnob;

  const down = (axis: Axis, event: PointerEvent<HTMLDivElement>) => {
    if (drag.current || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = {
      axis,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      time: event.timeStamp,
    };
    setDragging(true);
    const next = fromPointer(axis, latest.current, event);
    show(next);
    onInput?.(hsvToHex(next));
    const knob = knobOf(axis).current;
    if (knob) element?.grip?.(knob, true);
    knob?.focus({ preventScroll: true });
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    if (!held || held.pointer !== event.pointerId) return;
    const next = fromPointer(held.axis, latest.current, event);
    const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
    const seconds = Math.max((event.timeStamp - held.time) / 1000, 1 / 240);
    drag.current = { ...held, x: event.clientX, y: event.clientY, time: event.timeStamp };
    const knob = knobOf(held.axis).current;
    if (knob)
      element?.grip?.(
        knob,
        true,
        Math.hypot(dx, dy) / seconds,
        (Math.atan2(dy, dx) * 180) / Math.PI,
      );
    show(next);
    onInput?.(hsvToHex(next));
  };

  const up = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    if (!held || held.pointer !== event.pointerId) return;
    drag.current = undefined;
    setDragging(false);
    const knob = knobOf(held.axis).current;
    if (knob) {
      element?.grip?.(knob, false);
      if (event.type === 'pointerup') element?.picked?.(knob);
    }
    onChange(hsvToHex(latest.current));
  };

  const key = (axis: Axis, event: KeyboardEvent<HTMLSpanElement>) => {
    const next = stepHsv(latest.current, event.key, event.shiftKey, axis);
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    show(next);
    onChange(hsvToHex(next));
  };

  const typed = (text: string) => {
    setDraft(text);
    const hex = parseHex(text);
    if (!hex) return;
    show(hexToHsv(hex));
    onInput?.(hex);
  };
  const commit = () => {
    if (draft === undefined) return;
    setDraft(undefined);
    onChange(hsvToHex(latest.current));
    if (swatch.current) element?.picked?.(swatch.current);
  };

  const hex = hsvToHex(hsv);
  const invalid = draft !== undefined && parseHex(draft) === undefined;
  const hueAngle = (hsv.h * Math.PI) / 180;
  const hueAt = {
    left: `${50 + 50 * (1 - RING / 2) * Math.sin(hueAngle)}%`,
    top: `${50 - 50 * (1 - RING / 2) * Math.cos(hueAngle)}%`,
  };
  const pure = hsvToHex({ h: hsv.h, s: 1, v: 1 });
  const body = (
    <div className="colour-wheel-body" role="group" aria-label={label}>
      <div className="colour-wheel-dial">
        <div
          className="colour-wheel-ring"
          data-testid="colour-wheel-ring"
          onPointerDown={(e) => down('hue', e)}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        />
        <span
          ref={hueKnob}
          className="colour-wheel-knob"
          role="slider"
          tabIndex={0}
          aria-label="Hue"
          aria-valuemin={0}
          aria-valuemax={359}
          aria-valuenow={Math.round(hsv.h)}
          aria-valuetext={`${Math.round(hsv.h)}°`}
          style={{ ...hueAt, backgroundColor: pure }}
          onKeyDown={(e) => key('hue', e)}
        />
        <div
          className="colour-wheel-area"
          data-testid="colour-wheel-area"
          style={{ backgroundColor: pure }}
          onPointerDown={(e) => down('area', e)}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
        >
          <span
            ref={areaKnob}
            className="colour-wheel-knob"
            role="slider"
            tabIndex={0}
            aria-label="Saturation and brightness"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent(hsv.s)}
            aria-valuetext={`Saturation ${percent(hsv.s)} %, brightness ${percent(hsv.v)} %`}
            style={{
              left: `${hsv.s * 100}%`,
              top: `${(1 - hsv.v) * 100}%`,
              backgroundColor: hex,
            }}
            onKeyDown={(e) => key('area', e)}
          />
        </div>
      </div>
      <div className="colour-wheel-entry">
        <label htmlFor={id}>Hex</label>
        <SkField size="compact" invalid={invalid}>
          <input
            id={id}
            type="text"
            className="colour-wheel-hex"
            aria-label={`${label}, hex`}
            aria-invalid={invalid}
            aria-describedby={invalid ? `${id}-error` : undefined}
            autoComplete="off"
            spellCheck={false}
            value={draft ?? hex}
            onChange={(e) => typed(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') commit();
            }}
          />
        </SkField>
        <span
          ref={swatch}
          className="colour-wheel-swatch"
          style={{ backgroundColor: hex }}
          aria-hidden="true"
        />
      </div>
      {invalid && (
        <p className="colour-wheel-error" id={`${id}-error`} role="alert">
          Use #rgb or #rrggbb
        </p>
      )}
    </div>
  );
  return createElement('sakuga-colour-wheel', { ref: attach, className: 'colour-wheel' }, body);
}
