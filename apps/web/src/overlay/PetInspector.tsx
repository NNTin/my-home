import { SurfaceHead } from '../hud/SurfaceHead';
import { SkButton } from '../hud/SkButton';
import { SkPanel } from '../hud/SkPanel';

export function PetInspector({
  name,
  href,
  onClose,
}: {
  name: string;
  href: string;
  onClose(): void;
}) {
  return (
    <SkPanel className="overlay panel contextual-inspector" label="Selected pet">
      <SurfaceHead title={name} thing="inspector" onClose={onClose} />
      <p className="note">Pick a destination in the home or explore {name}’s animations.</p>
      <div className="buttons">
        <SkButton
          size="compact"
          variant="secondary"
          href={href}
          aria-label={`Open piece page: ${name}`}
        >
          Open piece page
        </SkButton>
      </div>
    </SkPanel>
  );
}
