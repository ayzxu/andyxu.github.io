import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ControlsPanel } from '../ControlsPanel';

const draw = (props: Partial<Parameters<typeof ControlsPanel>[0]> = {}) =>
  renderToStaticMarkup(
    <ControlsPanel now="walk" touch={false} canFull full={false} onFull={() => {}} onDone={() => {}} {...props} />,
  );

describe('the controls panel', () => {
  it('draws as a labelled dialog, the keys as kbd, with a way out', () => {
    const html = draw();
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('id="campus-controls"');
    expect(html).toContain('<kbd>O</kbd>');
    expect(html).toContain('<kbd>H</kbd>');
    expect(html).toContain('>Done</button>');
    expect(html).toContain('>Full screen</button>');
  });

  it('opens on riding when you ride, and offers to leave full screen when in it', () => {
    const html = draw({ now: 'ride', full: true });
    expect(html.indexOf('Riding and driving')).toBeLessThan(html.indexOf('On foot'));
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('>Leave full screen</button>');
  });

  it('lists what you can be doing down the side, the one you are doing picked and marked', () => {
    const html = draw({ now: 'hoops' });
    // (every section is in the page, only the one picked shown)
    expect(html.match(/role="tab"/g)).toHaveLength(15);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-selected="true"[^>]*><span>2-on-2<\/span><em>now<\/em>/);
    expect(html.match(/role="tabpanel"[^>]*hidden=""/g)).toHaveLength(14);
  });

  it('has no full screen button where the browser can’t, as on an iPhone', () => {
    const html = draw({ touch: true, canFull: false });
    expect(html).not.toContain('Full screen</button>');
    expect(html).toContain('Turn sideways');
    expect(html).not.toContain('<kbd>W</kbd>');
  });
});
