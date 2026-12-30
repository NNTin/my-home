import {
  rgbLightParam,
  formatCm,
  formatDegrees,
  formatPercent,
  type ListedType,
  type ListedParamSpec,
  type ParamValues,
} from '@my-home/shared';
import { withOverride } from './playground';
import { BasicControl } from './LazyBasicControl';
import { SavingTag } from '../hud/SavingTag';
import { SkButton } from '../hud/SkButton';

export function designText(spec: ListedParamSpec, value: string | number): string {
  if (spec.type === 'length' && typeof value === 'number') return formatCm(value);
  if (spec.type === 'number' && spec.unit) return `${value} ${spec.unit}`;
  if ((spec.type === 'fraction' || spec.type === 'factor') && typeof value === 'number')
    return formatPercent(value);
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
