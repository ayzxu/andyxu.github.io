import { describe, expect, test } from 'vitest';
import { escapeHtml, stripXmlInvalid } from './writeExport';

describe('writeExport text helpers', () => {
  test('escapeHtml makes a document name safe inside <title>', () => {
    expect(escapeHtml('</title><script>alert("x")</script> & co')).toBe(
      '&lt;/title&gt;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; co',
    );
  });

  test('stripXmlInvalid drops C0 controls but keeps tab, LF and CR', () => {
    expect(stripXmlInvalid('a\u0000b\u0007c\u000bd\u000ce\u001ff')).toBe('abcdef');
    expect(stripXmlInvalid('a\tb\nc\rd')).toBe('a\tb\nc\rd');
  });
});
