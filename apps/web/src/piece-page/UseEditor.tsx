import {
  effectiveParams,
  rgbLightParam,
  openingFitIssues,
  type ListedType,
  type HomeModel,
  type ParamValues,
  type Use,
} from '@my-home/shared';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { openingOverridesApi, placementsApi, type Failure as RequestFailure } from '../api';
import { attempt, type Outcome } from '../save';
import { BasicControl } from '../panels/ParamControls';
import { overrideSummary, contextOfUse } from './uses';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';
import { failed, type Problem } from '../problem/problem';
import { ProblemNote } from '../problem/ProblemNote';

export function savableOverrides(type: ListedType, overrides: ParamValues): ParamValues {
  const { ignored } = effectiveParams(type, overrides);
  return Object.fromEntries(Object.entries(overrides).filter(([k]) => !ignored.includes(k)));
}

export function sameOverrides(a: ParamValues, b: ParamValues): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

type Failure =
  | { kind: 'fit'; issues: string[] }
  | { kind: 'conflict' }
  | { kind: 'reloaded' }
  | { kind: 'error'; problem: Problem };

const saveFailure = (failure: RequestFailure): Failure => {
  if (failure.kind === 'conflict') return { kind: 'conflict' };
  if (failure.kind === 'refused' && failure.reason === 'unfit' && failure.issues.length > 0) {
    return { kind: 'fit', issues: failure.issues };
  }
  return { kind: 'error', problem: failed('The change could not be saved.', failure) };
};

interface Props {
  type: ListedType;
  homeId: string;
  use: Use;
  model: HomeModel | undefined;
  draft: ParamValues | undefined;
  onDraft: Dispatch<SetStateAction<ParamValues | undefined>>;
  onReload(): Promise<boolean>;
}

export function UseEditor({ type, homeId, use, model, draft, onDraft, onReload }: Props) {
  const saved = savableOverrides(type, use.overrides);
  const current = draft ?? saved;
  const values = effectiveParams(type, current).values;
  const dirty = !sameOverrides(current, saved);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>();
  const [name, setName] = useState(use.name);
  const placed = use.source === 'db';
  const hole = contextOfUse(type, values, model, use.id);
  const issues =
    type.kind === 'openings' && type.placement !== 'fence'
      ? openingFitIssues(type, values, hole)
      : [];
  const basic = Object.entries(type.params).filter(([, spec]) => spec.tier === 'basic');

  const set = (key: string, value: string | number) => {
    setFailure(undefined);
    onDraft({ ...current, [key]: value });
  };
  const reset = (key: string) => {
    setFailure(undefined);
    onDraft(Object.fromEntries(Object.entries(current).filter(([k]) => k !== key)));
  };

  const settle = async (saving: Promise<Outcome<unknown>>, after?: () => void) => {
    setBusy(true);
    const written = await saving;
    const { failure } = written.failure
      ? written
      : await attempt(async () => {
          if (await onReload()) after?.();
        });
    setFailure(failure && saveFailure(failure));
    setBusy(false);
  };

  const save = () =>
    settle(
      attempt<unknown>(() =>
        placed
          ? placementsApi.update(homeId, use.id, { version: use.version, params: current })
          : openingOverridesApi.put(homeId, use.id, { version: use.version, params: current }),
      ),
      () => onDraft((latest) => (latest === draft ? undefined : latest)),
    );

  const reload = async () => {
    setBusy(true);
    const { failure } = await attempt(onReload);
    setFailure(failure ? saveFailure(failure) : { kind: 'reloaded' });
    setBusy(false);
  };

  return (
    <section className="use-editor" aria-label={`Edit ${use.name}`}>
      {basic.length === 0 && <p>This type has no basic parameters.</p>}
      {basic.map(([key, spec]) => {
        const overridden = key in current;
        return (
          <div key={key} className={overridden ? 'use-param overridden' : 'use-param'}>
            <BasicControl
              spec={spec}
              value={values[key]!}
              rgb={key === rgbLightParam(type)}
              onChange={(v) => set(key, v)}
            />
            <p className="use-param-source">
              {overridden ? (
                <>
                  <span>Overridden</span>{' '}
                  <SkButton
                    size="compact"
                    variant="secondary"
                    className="link-button"
                    aria-label={`Reset ${spec.label.toLowerCase()} to type default`}
                    onClick={() => reset(key)}
                  >
                    Reset to type default
                  </SkButton>
                </>
              ) : (
                <span>Type default</span>
              )}
            </p>
          </div>
        );
      })}
      {issues.length > 0 && (
        <ul className="fit-issues" role="status" aria-label="Does not fit">
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
      {failure?.kind === 'fit' && (
        <ul className="fit-issues" role="alert" aria-label="Not saved">
          {failure.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      )}
      {failure?.kind === 'conflict' && (
        <div className="use-conflict" role="alert">
          <p>Changed elsewhere: this use was saved by someone else since it was loaded.</p>
          <SkButton
            size="compact"
            variant="secondary"
            disabled={busy}
            onClick={() => void reload()}
          >
            Reload (keeps your values)
          </SkButton>
        </div>
      )}
      {failure?.kind === 'reloaded' && (
        <p className="use-conflict" role="status">
          Saved now:{' '}
          {overrideSummary(type, saved)
            .map((o) => o.text)
            .join(', ') || 'type defaults'}
          . Your unsaved values are kept below; Save replaces the saved ones.
        </p>
      )}
      {failure?.kind === 'error' && <ProblemNote problem={failure.problem} className="error" />}
      <div className="buttons">
        <SkButton size="compact" disabled={!dirty || busy} onClick={() => void save()}>
          Save
        </SkButton>
        <SkButton
          size="compact"
          variant="secondary"
          disabled={!dirty || busy}
          onClick={() => {
            setFailure(undefined);
            onDraft(undefined);
          }}
        >
          Discard changes
        </SkButton>
      </div>
      {placed && (
        <div className="use-furniture">
          <label className="field">
            Name
            <SkField size="compact">
              <input
                type="text"
                value={name}
                maxLength={200}
                onChange={(e) => setName(e.target.value)}
              />
            </SkField>
          </label>
          <div className="buttons">
            <SkButton
              size="compact"
              variant="secondary"
              disabled={busy || name.trim() === '' || name.trim() === use.name}
              onClick={() =>
                void settle(
                  attempt(() =>
                    placementsApi.update(homeId, use.id, {
                      version: use.version,
                      name: name.trim(),
                    }),
                  ),
                )
              }
            >
              Rename
            </SkButton>
            <SkButton
              size="compact"
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void settle(attempt(() => placementsApi.remove(homeId, use.id, use.version)))
              }
            >
              Remove (to the trash)
            </SkButton>
          </div>
        </div>
      )}
    </section>
  );
}
