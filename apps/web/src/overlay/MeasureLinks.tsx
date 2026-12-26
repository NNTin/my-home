import { SkButton } from '../hud/SkButton';

export const MEASURE_LINKS = [
  { href: '/?hud=measure', label: 'Measure the HUD' },
  { href: '/?perf=measure', label: 'Measure frame time' },
  { href: '/?render=measure', label: 'Measure render mode' },
  { href: '/?android=measure', label: 'Measure the Android app' },
] as const;

export function MeasureLinks() {
  return (
    <p className="tools-links">
      {MEASURE_LINKS.map(({ href, label }) => (
        <SkButton key={href} size="compact" variant="secondary" href={href} navigation="document">
          {label}
        </SkButton>
      ))}
    </p>
  );
}
