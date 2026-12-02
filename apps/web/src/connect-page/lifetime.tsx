import type { ExpiresIn } from '@my-home/shared/access';
import { SkField } from '../hud/SkField';

export interface Lifetime<C extends ExpiresIn = ExpiresIn> {
  choice: C | 'date';
  date: string;
}

const WORDS: Record<ExpiresIn | 'date', string> = {
  never: 'Until revoked',
  '1h': '1 hour',
  '1d': '1 day',
  '7d': '7 days',
  '30d': '30 days',
  '90d': '90 days',
  date: 'Until a date',
};

export function expiryOf<C extends ExpiresIn>(
  lifetime: Lifetime<C>,
): { expiresIn: C } | { expiresAt: string } | undefined {
  if (lifetime.choice !== 'date') return { expiresIn: lifetime.choice };
  const end = new Date(`${lifetime.date}T23:59:59`);
  return lifetime.date === '' || Number.isNaN(end.getTime())
    ? undefined
    : { expiresAt: end.toISOString() };
}

export function LifetimeField<C extends ExpiresIn>({
  label,
  choices,
  never,
  value,
  onChange,
}: {
  label: string;
  choices: readonly C[];
  never: string;
  value: Lifetime<C>;
  onChange(value: Lifetime<C>): void;
}) {
  return (
    <div className="connect-lifetime">
      <label className="field">
        {label}{' '}
        <SkField size="compact">
          <select
            value={value.choice}
            onChange={(e) => onChange({ ...value, choice: e.target.value as C | 'date' })}
          >
            {[...choices, 'date' as const].map((choice) => (
              <option key={choice} value={choice}>
                {choice === 'never' ? never : WORDS[choice]}
              </option>
            ))}
          </select>
        </SkField>
      </label>
      {value.choice === 'date' && (
        <label className="field">
          Last day{' '}
          <SkField size="compact">
            <input
              type="date"
              value={value.date}
              onChange={(e) => onChange({ ...value, date: e.target.value })}
            />
          </SkField>
        </label>
      )}
    </div>
  );
}
