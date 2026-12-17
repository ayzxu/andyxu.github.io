/* TouchHint — on a phone, a line of help over the view that fades out after
   a few seconds, and only the first few times (hints.ts). */

import { useState } from 'react';
import { takeHint } from './hints';

/** Key it by its text, so a new line counts (and fades) on its own */
export function TouchHint({ text }: { text: string }) {
  const [show] = useState(() => takeHint(text));
  if (!show) return null;
  return (
    <p className="campus-hoops-keys campus-touch-hint" data-touch="true" aria-hidden>
      {text}
    </p>
  );
}
