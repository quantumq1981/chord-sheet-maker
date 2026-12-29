// LazyView.tsx — the frame around a view that is downloaded when it is first opened:
// a line while it loads, and a sentence with a Reload button when it can't be shown.
// Without the boundary a failed download would leave the whole page blank.

import { Component, Suspense, type ReactNode } from 'react';
import { PartLoadError } from './lazyLibs';

interface Props {
  /** What is loading, as in "Loading the tab view…". */
  what: string;
  /** For a view that covers the page: say it in the toast instead of in place. */
  toast?: boolean;
  children: ReactNode;
}

export default class LazyView extends Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  render() {
    const { what, toast, children } = this.props;
    const { error } = this.state;
    if (error) {
      const text = error instanceof PartLoadError ? error.message : `Couldn't show ${what}: ${error.message}`;
      return (
        <div className={toast ? 'status-line error' : 'error-banner lazy-view'} role="alert">
          <span>{text}</span>{' '}
          <button type="button" className="btn-quiet" onClick={() => window.location.reload()}>Reload</button>
        </div>
      );
    }
    return (
      <Suspense fallback={<p className={toast ? 'status-line' : 'lazy-view lazy-view--loading'} role="status">Loading {what}…</p>}>
        {children}
      </Suspense>
    );
  }
}
