import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ACTIVITIES } from '../activities';
import { promptOf, promptsOf } from '../prompts';
import { Sheet } from '../Sheet';
import { SHEET_TABS, isSheetTab, railStep } from '../sheetTabs';
import { TECH, techEntries } from '../tech';
import { TechPanel } from '../TechPanel';

describe('the line of what matters now, as key caps', () => {
  it('peels the key a part starts with', () => {
    expect(promptOf('E take the car')).toEqual({ key: 'E', text: 'take the car' });
    expect(promptOf('Shift in the air to glide')).toEqual({ key: 'Shift', text: 'in the air to glide' });
    expect(promptOf('Esc pauses, held leaves full screen')).toEqual({ key: 'Esc', text: 'pauses, held leaves full screen' });
    expect(promptOf('Click to look around')).toEqual({ key: 'Click', text: 'to look around' });
    expect(promptOf('Tab frees the cursor')).toEqual({ key: 'Tab', text: 'frees the cursor' });
    expect(promptOf('A D spin')).toEqual({ key: 'A D', text: 'spin' });
  });

  it('leaves a sentence that only starts like one alone', () => {
    expect(promptOf('Move the mouse to turn and climb')).toEqual({ text: 'Move the mouse to turn and climb' });
    expect(promptOf('Click, then move the mouse to turn and climb')).toEqual({ text: 'Click, then move the mouse to turn and climb' });
    expect(promptOf('A')).toEqual({ text: 'A' });
  });

  it('takes a part that is two as two: muted, the way to unmute and the way to the controls', () => {
    expect(promptsOf(['M unmute · H controls'])).toEqual([
      { key: 'M', text: 'unmute' },
      { key: 'H', text: 'controls' },
    ]);
  });

  it('drops the parts that are empty', () => {
    expect(promptsOf(['', 'B leave the game', false, 'H controls'])).toEqual([
      { key: 'B', text: 'leave the game' },
      { key: 'H', text: 'controls' },
    ]);
  });
});

describe('the rail', () => {
  it('steps with the arrows, and stops at the ends', () => {
    expect(railStep(0, 4, 'ArrowDown')).toBe(1);
    expect(railStep(3, 4, 'ArrowDown')).toBe(3);
    expect(railStep(0, 4, 'ArrowUp')).toBe(0);
    expect(railStep(2, 4, 'Home')).toBe(0);
    expect(railStep(1, 4, 'End')).toBe(3);
    expect(railStep(1, 4, 'KeyW')).toBe(1);
  });
});

describe('the sheet', () => {
  it('has a tab each for the controls, the settings and what’s under the hood', () => {
    const html = renderToStaticMarkup(
      <Sheet tab="settings" onTab={() => {}} onDone={() => {}}>
        <p>inside</p>
      </Sheet>,
    );
    expect(html).toContain('role="dialog"');
    for (const t of SHEET_TABS) expect(html).toContain(`aria-controls="campus-${t.id}"`);
    expect(html).toMatch(/aria-selected="true"[^>]*>Settings</);
    expect(html).toContain('aria-label="Close"');
    expect(html).toContain('<p>inside</p>');
    expect(isSheetTab('tech')).toBe(true);
    expect(isSheetTab('garage')).toBe(false);
    expect(isSheetTab(null)).toBe(false);
  });
});

describe('under the hood', () => {
  const all = techEntries();

  it('has a good few entries, each one filled in and its own', () => {
    expect(all.length).toBeGreaterThanOrEqual(16);
    expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
    expect(new Set(all.map((e) => e.title)).size).toBe(all.length);
    for (const e of all) {
      for (const text of [e.title, e.what, e.how, e.try, e.from]) expect(text.trim().length).toBeGreaterThan(3);
      // (short enough to read in the view)
      expect(e.what.length).toBeLessThan(140);
      expect(e.how.length).toBeLessThan(330);
    }
  });

  it('only sends you to places Go to… knows', () => {
    const ids = new Set(ACTIVITIES.map((a) => a.id));
    const gone = all.filter((e) => e.go && !ids.has(e.go)).map((e) => e.id);
    expect(gone).toEqual([]);
    expect(all.filter((e) => e.go).length).toBeGreaterThanOrEqual(5);
  });

  it('names files that are there', async () => {
    const { existsSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const missing = all.flatMap((e) => e.from.split(', ')).filter((f) => !existsSync(resolve(__dirname, '..', f)));
    expect(missing).toEqual([]);
  });

  it('draws a card each, with a way there for the ones that have a place', () => {
    const html = renderToStaticMarkup(<TechPanel onGo={() => {}} onDone={() => {}} />);
    expect(html).toContain('id="campus-tech"');
    expect(html.match(/class="campus-tech-card"/g)).toHaveLength(all.length);
    expect(html.match(/>Take me there</g)).toHaveLength(all.filter((e) => e.go).length);
    expect(html.match(/role="tab"/g)).toHaveLength(TECH.length);
    expect(html).not.toContain('disabled');
  });

  it('on a phone, leaves out the keys to try it with', () => {
    const html = renderToStaticMarkup(<TechPanel touch onGo={() => {}} onDone={() => {}} />);
    expect(html).not.toContain('Try it');
    expect(html.match(/>Take me there</g)).toHaveLength(all.filter((e) => e.go).length);
  });

  it('holds the way there back while a game is on', () => {
    const html = renderToStaticMarkup(<TechPanel onDone={() => {}} />);
    expect(html.match(/disabled=""/g)).toHaveLength(all.filter((e) => e.go).length);
  });
});
