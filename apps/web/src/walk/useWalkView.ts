import { useState } from 'react';
import { endWalkSharing } from '../live-feed/sharing-ending';
import type { WalkView } from './WalkHud';
import { loadWalkSession } from './walkSession';

function initialWalk(): WalkView | undefined {
  const value = new URLSearchParams(window.location.search).get('walk');
  if (value === null) return undefined;
  return value === 'third' ? 'third' : 'first';
}

export function useWalkView(homeId: string) {
  const [restored, setRestored] = useState(() => loadWalkSession(homeId));
  const [walkView, setWalkView] = useState<WalkView | undefined>(
    () => restored?.view ?? initialWalk(),
  );
  const leaveWalk = () => {
    endWalkSharing();
    setWalkView(undefined);
    setRestored(undefined);
  };
  return { restored, walkView, setWalkView, leaveWalk };
}
