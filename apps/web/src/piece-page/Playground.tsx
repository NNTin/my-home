import {
  rgbLightParam,
  formatCm,
  formatDegrees,
  formatPercent,
  type ListedType,
  type ListedParamSpec,
  type ParamValues,
} from '@my-home/shared';
import { lazy, Suspense, useId, useState } from 'react';
import { cmText, lengthInput, normalizeHex, rangeText, withOverride } from './playground';
import { SavingTag } from '../hud/SavingTag';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';
import { SkSlider } from '../hud/SkSlider';

type Spec<T extends ListedParamSpec['type']> = Extract<ListedParamSpec, { type: T }>;

const ColourWheel = lazy(async () => ({
  default: (await import('../colour-wheel/colour-wheel')).ColourWheel,
}));

interface ControlProps<T extends ListedParamSpec['type'], V> {
  spec: Spec<T>;
  value: V;
  onChange(value: V): void;
}

function ColorControl({ spec, value, onChange }: ControlProps<'color', string>) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const invalid = draft !== null && normalizeHex(draft) === undefined;
  return (
    <div className="playground-row">
      <label htmlFor={id}>{spec.label}</label>
      <div className="playground-control">
        <SkField size="compact">
          <input
            id={id}
            type="color"
            className="playground-color"
            value={value}
            onChange={(e) => onChange(e.target.value.toLowerCase())}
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

function RgbControl({ spec, value, onChange }: ControlProps<'color', string>) {
  return (
    <div className="playground-row">
      <span className="playground-label" aria-hidden="true">
        {spec.label}
      </span>
      <Suspense fallback={<ColorControl spec={spec} value={value} onChange={onChange} />}>
        <ColourWheel label={spec.label} value={value} onInput={onChange} onChange={onChange} />
      </Suspense>
    </div>
  );
}

function LengthControl({ spec, value, onChange }: ControlProps<'length', number>) {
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
          label={`${spec.label}, slider`}
          unit=" cm"
          min={Math.ceil(spec.min * 100)}
          max={Math.floor(spec.max * 100)}
          step={1}
          value={Math.round(value * 100)}
          onInput={(v) => {
            setDraft(null);
            onChange(v / 100);
          }}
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

function FractionControl({ spec, value, onChange }: ControlProps<'fraction', number>) {
  const step = Math.round(spec.step * 100);
  return (
    <div className="playground-row">
      <span className="playground-label" aria-hidden="true">
        {spec.label}
      </span>
      <div className="playground-control">
        <SkSlider
          className="playground-slider"
          label={spec.label}
          unit="%"
          min={0}
          max={100}
          step={step}
          value={Math.round(value * 100)}
          onInput={(v) => onChange(v / 100)}
        />
      </div>
    </div>
  );
}

function AngleControl({ spec, value, onChange }: ControlProps<'angle', number>) {
  return (
    <div className="playground-row">
      <span className="playground-label" aria-hidden="true">
        {spec.label}
      </span>
      <div className="playground-control">
        <SkSlider
          className="playground-slider"
          label={spec.label}
          unit="°"
          min={spec.min}
          max={spec.max}
          step={spec.step}
          value={Math.round(value)}
          onInput={(v) => onChange(v)}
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
  onChange,
}: {
  spec: ListedParamSpec;
  value: string | number;
  rgb?: boolean;
  onChange(value: string | number): void;
}) {
  switch (spec.type) {
    case 'color':
      return rgb ? (
        <RgbControl spec={spec} value={String(value)} onChange={onChange} />
      ) : (
        <ColorControl spec={spec} value={String(value)} onChange={onChange} />
      );
    case 'length':
      return <LengthControl spec={spec} value={Number(value)} onChange={onChange} />;
    case 'count':
      return <CountControl spec={spec} value={Number(value)} onChange={onChange} />;
    case 'fraction':
      return <FractionControl spec={spec} value={Number(value)} onChange={onChange} />;
    case 'angle':
      return <AngleControl spec={spec} value={Number(value)} onChange={onChange} />;
    case 'choice':
      return <ChoiceControl spec={spec} value={String(value)} onChange={onChange} />;
    default:
      return null;
  }
}

export function designText(spec: ListedParamSpec, value: string | number): string {
  if (spec.type === 'length' && typeof value === 'number') return formatCm(value);
  if (spec.type === 'number' && spec.unit) return `${value} ${spec.unit}`;
  if (spec.type === 'fraction' && typeof value === 'number') return formatPercent(value);
  if (spec.type === 'angle' && typeof value === 'number') return formatDegrees(value);
  if (spec.type === 'choice')
    return spec.options.find((o) => o.value === value)?.label ?? String(value);
  return String(value);
}

export function Playground({
  type,
  values,
  overrides,
  issues,
  onChange,
}: {
  type: ListedType;
  values: ParamValues;
  overrides: ParamValues;
  issues: string[];
  onChange(overrides: ParamValues): void;
}) {
  const basic = Object.entries(type.params).filter(([, spec]) => spec.tier === 'basic');
  const set = (key: string, value: string | number) =>
    onChange(withOverride(type, overrides, key, value));
  return (
    <section className="piece-section playground try-out" aria-labelledby="playground-title">
      <h2 id="playground-title">Try it out</h2>
      <SavingTag way="never" />
      <p className="piece-note">
        Try the basic parameters on the preview. Place… below starts from these values.
      </p>
      {basic.length === 0 && <p>This type has no basic parameters.</p>}
      {basic.map(([key, spec]) => (
        <BasicControl
          key={key}
          spec={spec}
          value={values[key]!}
          rgb={key === rgbLightParam(type)}
          onChange={(v) => set(key, v)}
        />
      ))}
      {issues.length > 0 && (
        <ul className="fit-issues" role="status" aria-label="Does not fit">
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
      <SkButton
        size="compact"
        variant="secondary"
        className="playground-reset"
        disabled={Object.keys(overrides).length === 0}
        onClick={() => onChange({})}
      >
        Reset to defaults
      </SkButton>
    </section>
  );
}

export function DesignParams({ type, values }: { type: ListedType; values: ParamValues }) {
  const design = Object.entries(type.params).filter(([, spec]) => spec.tier === 'design');
  return (
    <section className="piece-section design" aria-labelledby="design-title">
      <h2 id="design-title">Fixed by the design</h2>
      {design.length === 0 ? (
        <p>Every parameter of this type is basic.</p>
      ) : (
        <dl className="design-params">
          {design.map(([key, spec]) => (
            <div key={key}>
              <dt>{spec.label}</dt>
              <dd>
                {spec.type === 'color' && (
                  <span
                    className="swatch"
                    style={{ background: String(values[key]) }}
                    aria-hidden="true"
                  />
                )}
                {designText(spec, values[key]!)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
