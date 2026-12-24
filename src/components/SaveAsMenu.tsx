/* SaveAsMenu — AndyWrite's Save As… button and its menu of formats, for the
   word processor and for the essays it opens read-only. What's saved is the
   page's own DOM (see lib/writeExport). */

import { useEffect, useState, type RefObject } from 'react';
import {
  exportDocx,
  exportHtml,
  exportPdf,
  exportTxt,
  extractDocument,
} from '../lib/writeExport';

type SaveFormat = 'txt' | 'html' | 'docx' | 'pdf';

const SAVE_FORMATS: { id: SaveFormat; label: string }[] = [
  { id: 'pdf', label: 'PDF' },
  { id: 'docx', label: 'Word (.docx)' },
  { id: 'html', label: 'HTML' },
  { id: 'txt', label: 'Plain Text' },
];

type SaveAsMenuProps = {
  /** The page to save */
  pageRef: RefObject<HTMLDivElement | null>;
  /** What to call the file, without its extension */
  name: string;
};

export default function SaveAsMenu({ pageRef, name }: SaveAsMenuProps) {
  const [saveOpen, setSaveOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  /* close the Save As menu on any outside click */
  useEffect(() => {
    if (!saveOpen) return;
    const close = () => setSaveOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [saveOpen]);

  const saveAs = async (format: SaveFormat) => {
    const root = pageRef.current;
    if (!root || saving) return;
    setSaveOpen(false);
    setSaving(true);
    try {
      const paras = extractDocument(root);
      if (format === 'txt') exportTxt(paras, name);
      else if (format === 'html') exportHtml(root.innerHTML, name);
      else if (format === 'docx') await exportDocx(paras, name);
      else await exportPdf(paras, name);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="write-save-wrap"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="mac-button"
        onClick={() => setSaveOpen((o) => !o)}
        disabled={saving}
      >
        {saving ? 'Saving…' : 'Save As…'}
      </button>
      {saveOpen && (
        <div className="write-save-menu" role="menu">
          {SAVE_FORMATS.map((f) => (
            <button
              key={f.id}
              type="button"
              className="write-save-item"
              role="menuitem"
              onClick={() => void saveAs(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
