import { SkButton } from '../hud/SkButton';
import { SkIconButton } from '../hud/SkIconButton';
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
      <div className="contextual-inspector-heading">
        <h1>{name}</h1>
        <SkIconButton size="compact" icon="close" label="Close inspector" onClick={onClose} />
      </div>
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
