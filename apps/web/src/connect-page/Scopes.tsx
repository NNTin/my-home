import { SCOPES, type ScopeName } from '@my-home/shared/access';
import { SkCheckbox } from '../hud/SkCheckbox';

export const readScopes = (): ScopeName[] =>
  SCOPES.filter((scope) => scope.kind === 'read').map((scope) => scope.name);

export function ScopeChoice({
  offered = SCOPES.map((scope) => scope.name),
  value,
  onChange,
}: {
  offered?: readonly ScopeName[];
  value: readonly ScopeName[];
  onChange(value: ScopeName[]): void;
}) {
  return (
    <fieldset className="connect-scopes">
      <legend>What the AI may do</legend>
      {SCOPES.filter((scope) => offered.includes(scope.name)).map((scope) => (
        <div key={scope.name} className="connect-scope">
          <SkCheckbox
            size="compact"
            checked={value.includes(scope.name)}
            onChange={(checked) =>
              onChange(
                SCOPES.map((s) => s.name).filter((name) =>
                  name === scope.name ? checked : value.includes(name),
                ),
              )
            }
          >
            {scope.title}
            {scope.kind === 'write' ? ' (writes)' : ''}
          </SkCheckbox>
          <p className="connect-scope-about">{scope.description}</p>
        </div>
      ))}
    </fieldset>
  );
}

export const scopeTitles = (names: readonly string[]): string =>
  names.map((name) => SCOPES.find((scope) => scope.name === name)?.title ?? name).join(', ');
