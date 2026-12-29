import type { ReactNode } from 'react';
import type { GraphicsChoice, GraphicsOption } from '@my-home/shared';
import { setGraphics, type Graphics } from '../graphics/settings';
import { SkField } from '../hud/SkField';
import { SkSegmented } from '../hud/SkSegmented';
import { SkToggle } from '../hud/SkToggle';
import { Tipped } from '../info-tips/InfoTip';

export type Choices<K extends GraphicsOption> = readonly (readonly [GraphicsChoice[K], string])[];

export type Props = { graphics: Graphics; phone: boolean };

export function Pick<K extends GraphicsOption>({
  option,
  label,
  choices,
  graphics,
  disabled,
}: Props & { option: K; label: string; choices: Choices<K>; disabled?: boolean }) {
  const shown = graphics[option];
  return (
    <Tipped id={option}>
      <label className="field">
        {label}{' '}
        <SkField size="compact">
          <select
            value={String(shown)}
            disabled={disabled}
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
    </Tipped>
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
    <Tipped id={option}>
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
    </Tipped>
  );
}

export type Switchable = {
  [K in GraphicsOption]: GraphicsChoice[K] extends boolean ? K : never;
}[GraphicsOption];

export function Switch({
  option,
  label,
  graphics,
  disabled,
}: Props & { option: Switchable; label: string; disabled?: boolean }) {
  return (
    <Tipped id={option}>
      <SkToggle
        className="toggle"
        size="compact"
        label={label}
        checked={graphics[option]}
        disabled={disabled ?? false}
        onChange={(on) => setGraphics(option, on)}
      />
    </Tipped>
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
