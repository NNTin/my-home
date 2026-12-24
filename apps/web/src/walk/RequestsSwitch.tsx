import { SkToggle } from '../hud/SkToggle';

interface Props {
  shown: boolean;
  onShown: ((shown: boolean) => void) | undefined;
}

export function RequestsSwitch({ shown, onShown }: Props) {
  if (!onShown) return null;
  return (
    <SkToggle label="Photo requests" size="compact" checked={shown} onChange={onShown}>
      Photo requests
    </SkToggle>
  );
}
