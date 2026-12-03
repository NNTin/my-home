export const MEASURE_LINKS = [
  { href: '/?hud=measure', label: 'Measure the HUD' },
  { href: '/?render=measure', label: 'Measure render mode' },
  { href: '/?android=measure', label: 'Measure the Android app' },
] as const;

export function MeasureLinks() {
  return (
    <p className="tools-links">
      {MEASURE_LINKS.map(({ href, label }, index) => (
        <span key={href}>
          {index > 0 && ' · '}
          <a href={href}>{label}</a>
        </span>
      ))}
    </p>
  );
}
