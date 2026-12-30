import { type ListedParamSpec } from '@my-home/shared';
import { lazy, Suspense, useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import { cmText, lengthInput, normalizeHex, rangeText } from './paramInput';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';
import { SkSlider } from '../hud/SkSlider';
import './params.css';

type Spec<T extends ListedParamSpec['type']> = Extract<ListedParamSpec, { type: T }>;

const ColourWheel = lazy(async () => ({
  default: (await import('../colour-wheel/colour-wheel')).ColourWheel,
}));

interface ControlProps<T extends ListedParamSpec['type'], V> {
  spec: Spec<T>;
  value: V;
  onInput(value: V): void;
  onChange(value: V): void;
}

function ColorControl({ spec, value, onInput, onChange }: ControlProps<'color', string>) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const changed = useEffectEvent((hex: string) => onChange(hex));
  useEffect(() => {
    const node = picker.current;
    const commit = () => node && changed(node.value.toLowerCase());
    node?.addEventListener('change', commit);
    return () => node?.removeEventListener('change', commit);
  }, []);
  const invalid = draft !== null && normalizeHex(draft) === undefined;
  return (
    <div className="playground-row">
      <label htmlFor={id}>{spec.label}</label>
      <div className="playground-control">
        <SkField size="compact">
          <input
            ref={picker}
            id={id}
            type="color"
            className="playground-color"
            value={value}
            onChange={(e) => onInput(e.target.value.toLowerCase())}
          />
        </SkField>
        <SkField size="compact" invalid={invalid}>
          <input
            type="text"
            className="playground-field"
            aria-label={`${spec.label}, hex`}
            aria-invalid={invalid}
            aria-describedby={invalid ? `${id}-error` : undefined}
            autoComplete="off"
            spellCheck={false}
            value={draft ?? value}
            onChange={(e) => {
              setDraft(e.target.value);
              const hex = normalizeHex(e.target.value);
              if (hex) onChange(hex);
            }}
            onBlur={() => setDraft(null)}
          />
        </SkField>
        <span className="swatch" style={{ background: value }} aria-hidden="true" />
      </div>
      {invalid && (
        <p className="playground-error" id={`${id}-error`} role="alert">
          Use #rgb or #rrggbb
        </p>
      )}
    </div>
  );
}

function RgbControl({ spec, value, onInput, onChange }: ControlProps<'color', string>) {
  return (
    <div className="playground-row">
      <span className="playground-label" aria-hidden="true">
        {spec.label}
      </span>
      <Suspense
        fallback={<ColorControl spec={spec} value={value} onInput={onInput} onChange={onChange} />}
      >
        <ColourWheel label={spec.label} value={value} onInput={onInput} onChange={onChange} />
      </Suspense>
    </div>
  );
}

function LengthControl({ spec, value, onInput, onChange }: ControlProps<'length', number>) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const checked = draft === null ? undefined : lengthInput(spec, draft);
  const error = checked && 'error' in checked ? checked.error : undefined;
  return (
    <div className="playground-row">
      <label htmlFor={id}>{spec.label}</label>
      <div className="playground-control">
        <SkSlider
          className="playground-slider"
          head={false}
          label={`${spec.label}, slider`}
          unit=" cm"
          min={Math.ceil(spec.min * 100)}
          max={Math.floor(spec.max * 100)}
          step={1}
          value={Math.round(value * 100)}
          onInput={(v) => {
            setDraft(null);
            onInput(v / 100);
          }}
          onChange={(v) => onChange(v / 100)}
        />
        <span className="playground-cm">
          <SkField size="compact" invalid={error !== undefined}>
            <input
              id={id}
              type="text"
              inputMode="decimal"
              className="playground-field"
              aria-invalid={error !== undefined}
              aria-describedby={`${id}-range${error ? ` ${id}-error` : ''}`}
              autoComplete="off"
              value={draft ?? cmText(value)}
              onChange={(e) => {
                setDraft(e.target.value);
                const next = lengthInput(spec, e.target.value);
                if ('value' in next) onChange(next.value);
              }}
              onBlur={() => setDraft(null)}
            />
          </SkField>{' '}
          cm
        </span>
      </div>
      <p className="playground-hint" id={`${id}-range`}>
        {rangeText(spec)}
      </p>
      {error && (
        <p className="playground-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function CountControl({ spec, value, onChange }: ControlProps<'count', number>) {
  const id = useId();
  const what = spec.label.toLowerCase();
  return (
    <div className="playground-row" role="group" aria-labelledby={id}>
      <span id={id} className="playground-label">
        {spec.label}
      </span>
      <div className="playground-control playground-stepper">
        <SkButton
          size="compact"
          variant="secondary"
          aria-label={`Fewer ${what}`}
          disabled={value <= spec.min}
          onClick={() => onChange(Math.max(spec.min, value - 1))}
        >
          −
        </SkButton>
        <output aria-live="polite" aria-label={spec.label}>
          {value}
        </output>
        <SkButton
          size="compact"
          variant="secondary"
          aria-label={`More ${what}`}
          disabled={value >= spec.max}
          onClick={() => onChange(Math.min(spec.max, value + 1))}
        >
          +
        </SkButton>
      </div>
      <p className="playground-hint">
        {spec.min}–{spec.max}
      </p>
    </div>
  );
}

function FractionControl({ spec, value, onInput, onChange }: ControlProps<'fraction', number>) {
  const step = Math.round(spec.step * 100);
  return (
    <div className="playground-row">
      <span className="playground-label" aria-hidden="true">
        {spec.label}
      </span>
      <div className="playground-control">
        <SkSlider
          className="playground-slider"
          head={false}
          label={spec.label}
          unit="%"
          min={0}
          max={100}
          step={step}
          value={Math.round(value * 100)}
          onInput={(v) => onInput(v / 100)}
          onChange={(v) => onChange(v / 100)}
        />
      </div>
    </div>
  );
}

function AngleControl({ spec, value, onInput, onChange }: ControlProps<'angle', number>) {
  return (
    <div className="playground-row">
      <span className="playground-label" aria-hidden="true">
        {spec.label}
      </span>
      <div className="playground-control">
        <SkSlider
          className="playground-slider"
          head={false}
          label={spec.label}
          unit="°"
          min={spec.min}
          max={spec.max}
          step={spec.step}
          value={Math.round(value)}
          onInput={onInput}
          onChange={onChange}
        />
      </div>
    </div>
  );
}

function FactorControl({ spec, value, onInput, onChange }: ControlProps<'factor', number>) {
  const percent = (v: number) => Math.round(v * 100);
  return (
    <div className="playground-row">
      <span className="playground-label" aria-hidden="true">
        {spec.label}
      </span>
      <div className="playground-control">
        <SkSlider
          className="playground-slider"
          head={false}
          label={spec.label}
          unit="%"
          min={percent(spec.min)}
          max={percent(spec.max)}
          step={percent(spec.step)}
          value={percent(value)}
          onInput={(v) => onInput(v / 100)}
          onChange={(v) => onChange(v / 100)}
        />
      </div>
    </div>
  );
}

function ChoiceControl({ spec, value, onChange }: ControlProps<'choice', string>) {
  const id = useId();
  return (
    <div className="playground-row">
      <label htmlFor={id}>{spec.label}</label>
      <div className="playground-control">
        <SkField size="compact">
          <select
            id={id}
            className="playground-field"
            value={value}
            onChange={(e) => onChange(e.target.value)}
          >
            {spec.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </SkField>
      </div>
    </div>
  );
}

export function BasicControl({
  spec,
  value,
  rgb = false,
  onInput,
  onChange,
}: {
  spec: ListedParamSpec;
  value: string | number;
  rgb?: boolean;
  onInput?: ((value: string | number) => void) | undefined;
  onChange(value: string | number): void;
}) {
  const live = onInput ?? onChange;
  const text = { value: String(value), onInput: live, onChange };
  const number = { value: Number(value), onInput: live, onChange };
  switch (spec.type) {
    case 'color':
      return rgb ? <RgbControl spec={spec} {...text} /> : <ColorControl spec={spec} {...text} />;
    case 'length':
      return <LengthControl spec={spec} {...number} />;
    case 'count':
      return <CountControl spec={spec} {...number} />;
    case 'fraction':
      return <FractionControl spec={spec} {...number} />;
    case 'angle':
      return <AngleControl spec={spec} {...number} />;
    case 'factor':
      return <FactorControl spec={spec} {...number} />;
    case 'choice':
      return <ChoiceControl spec={spec} {...text} />;
    case 'number':
      return null;
  }
}
