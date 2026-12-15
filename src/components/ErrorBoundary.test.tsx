import { describe, expect, test } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import ErrorBoundary, { SiteCrash, WindowCrash } from './ErrorBoundary';

const retry = () => {};

describe('ErrorBoundary', () => {
  test('shows its children until they throw, then the fallback with the kind of failure', () => {
    const seen: string[] = [];
    const boundary = new ErrorBoundary({
      children: 'the window',
      fallback: ({ kind }) => {
        seen.push(kind);
        return 'fallback';
      },
    });
    expect(boundary.render()).toBe('the window');
    boundary.state = ErrorBoundary.getDerivedStateFromError(new TypeError('Importing a module script failed.'));
    expect(boundary.render()).toBe('fallback');
    expect(seen).toEqual(['stale']);
  });
});

describe('the crash messages', () => {
  test('a stale window offers only a reload, since the old file is gone', () => {
    const html = renderToStaticMarkup(<WindowCrash title="Andy Chess" kind="stale" retry={retry} />);
    expect(html).toContain('updated since this page opened');
    expect(html).toContain('Reload');
    expect(html).not.toContain('Try Again');
  });

  test('an ordinary failure can be tried again', () => {
    const html = renderToStaticMarkup(<WindowCrash title="Paint" kind="other" retry={retry} />);
    expect(html).toContain('Sorry, Paint ran into a problem.');
    expect(html).toContain('Try Again');
    expect(html).toContain('role="alert"');
  });

  test('a missing WebGL context is named, with what usually fixes it', () => {
    const html = renderToStaticMarkup(<WindowCrash title="Carnegie Mellon" kind="webgl" retry={retry} />);
    expect(html).toContain('WebGL');
    expect(html).toContain('hardware acceleration');
  });

  test('the whole-site fallback always offers a reload', () => {
    expect(renderToStaticMarkup(<SiteCrash kind="other" retry={retry} />)).toContain('Reload');
  });
});
