import { useState } from 'react';
import { HudIcon } from '../hud/HudIcon';
import { SkButton } from '../hud/SkButton';
import { storedIfPossible } from '../storage/storedIfPossible';

export const HINTS_SEEN_KEY = 'my-home.hints.seen';

const switchedOff = () => new URLSearchParams(window.location.search).get('hints') === 'off';

function seen(): boolean {
  try {
    return window.localStorage.getItem(HINTS_SEEN_KEY) !== null;
  } catch {
    return false;
  }
}

export function Hints({ side }: { side: boolean }) {
  const [open, setOpen] = useState(() => !switchedOff() && !seen());
  if (!open) return null;
  const dismiss = () => {
    setOpen(false);
    storedIfPossible(() => window.localStorage.setItem(HINTS_SEEN_KEY, new Date().toISOString()));
  };
  return (
    <aside className="hints" aria-label="How to use the viewer">
      <ul>
        <li>
          <HudIcon name="view" /> Drag to turn the view. Pinch to zoom, and drag with two fingers to
          move it.
        </li>
        <li>
          <HudIcon name="more" /> Tap a tab {side ? 'at the side' : 'below'} to open a panel, and
          tap it again to close it.
        </li>
        <li>
          <HudIcon name="walk" /> <strong>Walk</strong> lets you walk through the home and take
          photos.
        </li>
      </ul>
      <SkButton size="compact" className="hints-ok" onClick={dismiss}>
        Got it
      </SkButton>
    </aside>
  );
}
