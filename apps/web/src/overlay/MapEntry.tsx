import { SkIconButton } from '../hud/SkIconButton';
import { hint, useBindings } from '../keys/bindings';

export function MapEntry({
  tone,
  pressed,
  onClick,
}: {
  tone: 'dark' | 'light';
  pressed: boolean;
  onClick(): void;
}) {
  useBindings();
  return (
    <SkIconButton
      className="map-entry"
      size="compact"
      appearance="clear"
      tone={tone}
      icon="map"
      label="Floor overview"
      tip={`Floor overview${hint('map')}`}
      tipAt="below"
      tipAlign="end"
      pressed={pressed}
      onClick={onClick}
    />
  );
}
