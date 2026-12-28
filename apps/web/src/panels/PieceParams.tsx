import { effectiveParams, rgbLightParam, type ParamValues } from '@my-home/shared';
import { catalogListing } from '@my-home/shared/catalog-listing';
import { lazy, Suspense, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { BasicControl } from './ParamControls';
import { withParam } from './paramValue';

const LightColour = lazy(async () => ({
  default: (await import('../colour-wheel/colour-wheel')).LightColour,
}));

export interface PieceParamsProps {
  typeId: string;
  overrides: ParamValues;
  lightOnly?: boolean;
  onParams(params: ParamValues, live: boolean, label: string): void;
}

export function PieceParams({ typeId, overrides, lightOnly = false, onParams }: PieceParamsProps) {
  const [refused, setRefused] = useState<string>();
  const type = catalogListing.get(typeId);
  if (!type) return null;
  const values = effectiveParams(type, overrides).values;
  const light = rgbLightParam(type);
  const change = (
    key: string,
    value: string | number | undefined,
    live: boolean,
    label: string,
  ) => {
    const outcome = withParam(typeId, overrides, key, value);
    setRefused(outcome.ok ? undefined : outcome.reason);
    if (outcome.ok) onParams(outcome.params, live, label);
  };
  const lightSpec = light === undefined ? undefined : type.params[light];
  const lightValue = light === undefined ? undefined : values[light];
  const basic = lightOnly
    ? []
    : Object.entries(type.params).filter(([key, spec]) => spec.tier === 'basic' && key !== light);
  return (
    <>
      {light !== undefined && lightSpec && lightValue !== undefined && (
        <Suspense fallback={null}>
          <LightColour
            label={lightSpec.label}
            value={String(lightValue)}
            onInput={(hex) => change(light, hex, true, 'Light colour')}
            onChange={(hex) => change(light, hex, false, 'Light colour')}
          />
        </Suspense>
      )}
      {basic.length > 0 && (
        <section className="piece-params" aria-label="Parameters">
          {basic.map(([key, spec]) => {
            const value = values[key];
            if (value === undefined) return null;
            const overridden = key in overrides;
            return (
              <div key={key} className={overridden ? 'use-param overridden' : 'use-param'}>
                <BasicControl
                  spec={spec}
                  value={value}
                  onInput={(v) => change(key, v, true, spec.label)}
                  onChange={(v) => change(key, v, false, spec.label)}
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
                        onClick={() => change(key, undefined, false, spec.label)}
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
        </section>
      )}
      {refused && (
        <p className="error" role="alert">
          {refused}
        </p>
      )}
    </>
  );
}
