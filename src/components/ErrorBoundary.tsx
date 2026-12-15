/* ErrorBoundary — keeps one broken window from taking the desktop with it.

   Without a boundary, an error thrown while React renders unmounts the whole
   tree and the visitor is left with a black page. Each window gets its own
   boundary (MacWindow's close box still works around it), and App gets one
   of last resort.

   Three kinds of failure get their own words:
     stale  — the site was redeployed after this page loaded, so the window's
              code (a hashed file from the old build) is gone. Only a reload
              helps: React.lazy remembers a failed import.
     webgl  — the browser can't give the 3D windows a WebGL context.
     other  — anything else; "Try again" remounts the window. */

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { crashKind, type CrashKind } from '../lib/crash';

type FallbackProps = { kind: CrashKind; retry: () => void };

type Props = {
  children: ReactNode;
  /** What to show instead of the children once they've thrown */
  fallback: (props: FallbackProps) => ReactNode;
  /** The children draw with WebGL, so a missing context is worth naming */
  needsWebGL?: boolean;
};

type State = { error: unknown; failed: boolean };

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, failed: false };

  static getDerivedStateFromError(error: unknown): State {
    return { error, failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('andyxu.dev: a window stopped working', error, info.componentStack);
  }

  retry = () => this.setState({ error: null, failed: false });

  render() {
    if (!this.state.failed) return this.props.children;
    return this.props.fallback({ kind: crashKind(this.state.error, this.props.needsWebGL), retry: this.retry });
  }
}

/** Reload the page; the browser then fetches the newest build */
const reloadPage = () => window.location.reload();

/** What a window shows when its contents have failed */
export function WindowCrash({ title, kind, retry }: FallbackProps & { title: string }) {
  const message =
    kind === 'stale'
      ? `The site was updated since this page opened, so ${title} needs a reload to open.`
      : kind === 'webgl'
        ? `${title} needs 3D graphics (WebGL), and this browser can't provide them right now. Turning on hardware acceleration, or trying another browser, usually fixes it.`
        : `Sorry, ${title} ran into a problem.`;
  return (
    <div className="window-crash" role="alert">
      <p>{message}</p>
      <div className="window-crash-buttons">
        {kind === 'other' && (
          <button type="button" className="mac-button" onClick={retry}>
            Try Again
          </button>
        )}
        <button type="button" className="mac-button default" onClick={reloadPage}>
          Reload
        </button>
      </div>
    </div>
  );
}

/** The last resort, if the desktop itself fails */
export function SiteCrash({ kind }: FallbackProps) {
  return (
    <div className="site-crash" role="alert">
      <p>
        {kind === 'stale'
          ? 'andyxu.dev was updated since this page opened.'
          : 'Sorry, something went wrong on andyxu.dev.'}
      </p>
      <button type="button" className="mac-button default" onClick={reloadPage}>
        Reload
      </button>
    </div>
  );
}
