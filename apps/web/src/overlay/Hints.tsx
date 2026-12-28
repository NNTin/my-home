import { SkClose } from '../hud/SkClose';
import { useState } from 'react';
import { HudIcon } from '../hud/HudIcon';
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

export function useFirstRunHints() {
  const [open, setOpen] = useState(() => !switchedOff() && !seen());
  const dismiss = () => {
    setOpen(false);
    storedIfPossible(() => window.localStorage.setItem(HINTS_SEEN_KEY, new Date().toISOString()));
  };
  return { open, dismiss };
}

export function useNoticeAfter<T>(waiting: boolean, notice: T): T {
  const [passed, setPassed] = useState(notice);
  if (!waiting && passed !== notice) setPassed(notice);
  return waiting ? passed : notice;
}

export function Hints({ onClose }: { onClose(): void }) {
  return (
    <aside className="hints" aria-label="How to use the viewer">
      <ul>
        <li>
          <HudIcon name="view" /> Drag to turn the view. Pinch to zoom, and drag with two fingers to
          move it.
        </li>
        <li>
          <HudIcon name="tools" /> Open a panel from <strong>Tools</strong>. Use{' '}
          <HudIcon name="close" /> to return to the view.
        </li>
        <li>
          <HudIcon name="walk" /> <strong>Walk</strong> lets you walk through the home and take
          photos.
        </li>
      </ul>
      <SkClose thing="the hints" className="hints-ok" onClose={onClose} />
    </aside>
  );
}
