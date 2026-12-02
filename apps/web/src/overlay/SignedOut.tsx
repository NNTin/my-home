import { useSyncExternalStore } from 'react';
import { session } from '../api/session';
import { SkButton } from '../hud/SkButton';

const signedOutNow = () => session.signedOut;
const neverOnTheServer = () => false;

const signInAgain = () => {
  window.open(window.location.href, '_blank', 'noopener');
};

export function SignedOutNotice() {
  const signedOut = useSyncExternalStore(session.subscribe, signedOutNow, neverOnTheServer);
  if (!signedOut) return null;
  return (
    <div className="signed-out" role="alert" aria-label="Signed out">
      <p>
        <strong>Your sign-in has expired.</strong> Changes stay on this device and are saved once
        you are signed in again.
      </p>
      <SkButton size="compact" variant="primary" onClick={signInAgain}>
        Sign in again
      </SkButton>
    </div>
  );
}
