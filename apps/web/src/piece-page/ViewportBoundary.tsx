import { Component, type ReactNode } from 'react';

interface State {
  failed: boolean;
}

export class ViewportBoundary extends Component<
  { children: ReactNode; fallback?: ReactNode },
  State
> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      this.props.fallback ?? (
        <p className="piece-viewport-failed" role="alert">
          The 3D view could not start in this browser. The dimensions below are still right.
        </p>
      )
    );
  }
}
