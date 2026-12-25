import { useEffect, useState, useSyncExternalStore } from 'react';
import { session } from '../api/session';
import { SkButton } from '../hud/SkButton';

export const SIGNED_OUT_ROOM = '--signed-out-height';

const signedOutNow = () => session.signedOut;
const neverOnTheServer = () => false;

const signInAgain = () => {
  window.open(window.location.href, '_blank', 'noopener');
};

function useRoomFor(notice: HTMLElement | null) {
  useEffect(() => {
    if (!notice) return;
    const root = document.documentElement;
    const reserve = () => root.style.setProperty(SIGNED_OUT_ROOM, `${notice.offsetHeight}px`);
    reserve();
    const resized = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(reserve);
    resized?.observe(notice);
    return () => {
      resized?.disconnect();
      root.style.removeProperty(SIGNED_OUT_ROOM);
    };
  }, [notice]);
}

export function SignedOutNotice() {
  const signedOut = useSyncExternalStore(session.subscribe, signedOutNow, neverOnTheServer);
  const [notice, setNotice] = useState<HTMLElement | null>(null);
  useRoomFor(signedOut ? notice : null);
  if (!signedOut) return null;
  return (
    <div ref={setNotice} className="signed-out" role="alert" aria-label="Signed out">
      <p>
        <strong>Your sign-in has expired.</strong> Sign in again to continue.
      </p>
      <SkButton size="compact" variant="primary" onClick={signInAgain}>
        Sign in again
      </SkButton>
    </div>
  );
}
