import { Component, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { session } from '../api/session';
import { SkButton } from '../hud/SkButton';
import { stopLoading } from '../loading/loading';
import { useDocumentTitle } from '../routing';

const signedOutNow = () => session.signedOut;
const neverOnTheServer = () => false;
const reloadPage = () => window.location.reload();

export function PageFailed({ reload = reloadPage }: { reload?: () => void }) {
  const signedOut = useSyncExternalStore(session.subscribe, signedOutNow, neverOnTheServer);
  useDocumentTitle('Not loaded');
  useEffect(() => stopLoading(), []);
  useEffect(() => (signedOut ? session.whenSignedIn(reload) : undefined), [signedOut, reload]);
  if (signedOut) return <div className="page" />;
  return (
    <div className="page not-found">
      <main role="alert" aria-label="Not loaded">
        <h1>This page didn’t load</h1>
        <p>The connection may have dropped. Reload to try again.</p>
        <SkButton size="compact" variant="primary" onClick={reload}>
          Reload
        </SkButton>
      </main>
    </div>
  );
}

interface State {
  failed: boolean;
  at: string;
}

interface Props {
  at: string;
  children: ReactNode;
  reload?: () => void;
}

export class PageBoundary extends Component<Props, State> {
  override state: State = { failed: false, at: this.props.at };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.at === state.at ? null : { failed: false, at: props.at };
  }

  override componentDidCatch() {
    void session.checkAgain();
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return this.props.reload ? <PageFailed reload={this.props.reload} /> : <PageFailed />;
  }
}
