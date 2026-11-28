import { sakuga } from './sakuga';
import type { IconName } from './SkIconButton';

export function HudIcon({ name }: { name: IconName }) {
  const markup = sakuga()?.icon?.(name);
  if (!markup) return null;
  return (
    <span className="hud-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: markup }} />
  );
}
