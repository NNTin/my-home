import { catalogListing } from '@my-home/shared/catalog-listing';
import type { ColourWheelProps } from './ColourWheel';
import { LightColour } from './LightColour';

export interface TypeLightColourProps extends Omit<ColourWheelProps, 'label'> {
  light: { typeId: string; key: string };
}

export function TypeLightColour({ light, ...wheel }: TypeLightColourProps) {
  const label = catalogListing.get(light.typeId)?.params[light.key]?.label ?? light.key;
  return <LightColour label={label} {...wheel} />;
}
