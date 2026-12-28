import { effectiveParams, rgbLightParam, type ParamValues } from '@my-home/shared';
import { catalogListing } from '@my-home/shared/catalog-listing';
import { SkButton } from '../hud/SkButton';
import { BasicControl } from './ParamControls';

export interface PieceParamsProps {
  typeId: string;
  overrides: ParamValues;
  onParam(key: string, value: string | number | undefined, live: boolean): void;
}

export function PieceParams({ typeId, overrides, onParam }: PieceParamsProps) {
  const type = catalogListing.get(typeId);
  if (!type) return null;
  const values = effectiveParams(type, overrides).values;
  const light = rgbLightParam(type);
  const basic = Object.entries(type.params).filter(
    ([key, spec]) => spec.tier === 'basic' && key !== light,
  );
  if (basic.length === 0) return null;
  return (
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
              onInput={(v) => onParam(key, v, true)}
              onChange={(v) => onParam(key, v, false)}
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
                    onClick={() => onParam(key, undefined, false)}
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
  );
}
