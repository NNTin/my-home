import { useId, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { ColourWheel, type ColourWheelProps } from './ColourWheel';

export function LightColour({ label, value, onInput, onChange }: ColourWheelProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="light-colour">
      <SkButton
        size="compact"
        variant="secondary"
        expanded={open}
        aria-label={`${label}: ${value}`}
        onClick={() => setOpen((o) => !o)}
      >
        <span
          className="colour-wheel-swatch"
          style={{ backgroundColor: value }}
          aria-hidden="true"
        />{' '}
        {label}
      </SkButton>
      {open && (
        <div id={id} className="light-colour-wheel">
          <ColourWheel label={label} value={value} onInput={onInput} onChange={onChange} />
        </div>
      )}
    </div>
  );
}
