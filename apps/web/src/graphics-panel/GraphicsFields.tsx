import type { ReactNode } from 'react';
import type { GraphicsChoice, GraphicsOption } from '@my-home/shared';
import { setGraphics, type Graphics } from '../graphics/settings';
import { SkField } from '../hud/SkField';
import { SkSegmented } from '../hud/SkSegmented';
import { SkToggle } from '../hud/SkToggle';

export type Choices<K extends GraphicsOption> = readonly (readonly [GraphicsChoice[K], string])[];

export type Props = { graphics: Graphics; phone: boolean };

export function Pick<K extends GraphicsOption>({
  option,
  label,
  choices,
  graphics,
}: Props & { option: K; label: string; choices: Choices<K> }) {
  const shown = graphics[option];
  return (
    <label className="field">
      {label}{' '}
      <SkField size="compact">
        <select
          value={String(shown)}
          onChange={(e) => {
            const found = choices.find(([value]) => String(value) === e.target.value);
            if (found) setGraphics(option, found[0]);
          }}
        >
          {choices.map(([value, text]) => (
            <option key={String(value)} value={String(value)}>
              {text}
            </option>
          ))}
        </select>
      </SkField>
    </label>
  );
}

export function Segments<K extends GraphicsOption>({
  option,
  label,
  choices,
  graphics,
  phone,
}: Props & { option: K; label: string; choices: Choices<K> }) {
  return (
    <SkSegmented
      label={label}
      size={phone ? 'compact' : undefined}
      value={String(graphics[option])}
      options={choices.map(([value, text]) => ({ value: String(value), label: text }))}
      onChange={(picked) => {
        const found = choices.find(([value]) => String(value) === picked);
        if (found) setGraphics(option, found[0]);
      }}
    />
  );
}

export type Switchable = {
  [K in GraphicsOption]: GraphicsChoice[K] extends boolean ? K : never;
}[GraphicsOption];

export function Switch({
  option,
  label,
  tip,
  graphics,
}: Props & { option: Switchable; label: string; tip: string }) {
  return (
    <SkToggle
      className="toggle"
      size="compact"
      label={label}
      title={tip}
      checked={graphics[option]}
      onChange={(on) => setGraphics(option, on)}
    >
      {label}
    </SkToggle>
  );
}

export function Group({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="graphics-group">
      <legend>{legend}</legend>
      {children}
    </fieldset>
  );
}
