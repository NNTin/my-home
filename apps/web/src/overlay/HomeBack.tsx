import { SkButton } from '../hud/SkButton';
import { href, keptQuery } from '../routing';

export function HomeBack() {
  return (
    <SkButton
      className="page-back"
      variant="secondary"
      href={href({ page: 'viewer' }, keptQuery())}
    >
      ← Home
    </SkButton>
  );
}
