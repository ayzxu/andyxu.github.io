/* WritingReaderWindow — an essay rendered as a read-only AndyWrite document.
   The word processor becomes the reader: same page chrome and status bar,
   but the toolbar collapses to the document name and a working Save As… menu
   (the rendered page is real DOM, so writeExport works unchanged). */

import { useRef } from 'react';
import type { Writing } from '../data/writings';
import SaveAsMenu from '../components/SaveAsMenu';

type WritingReaderWindowProps = {
  writing: Writing;
};

export default function WritingReaderWindow({
  writing,
}: WritingReaderWindowProps) {
  const pageRef = useRef<HTMLDivElement>(null);

  return (
    <div className="write-content">
      {/* toolbar — read-only: just the document name and Save As… */}
      <div className="write-toolbar">
        <span className="write-name write-name-readonly" title={writing.title}>
          {writing.title}
        </span>

        <span className="write-readonly-badge">Read Only</span>

        <SaveAsMenu pageRef={pageRef} name={writing.title} />
      </div>

      {/* the page */}
      <div className="write-desk">
        <div ref={pageRef} className="write-page write-page-reader">
          <h1 className="reader-title">{writing.title}</h1>
          <p className="reader-byline">
            Andy Xu · {writing.date} · {writing.readTime}
          </p>
          {writing.body.map((block, i) =>
            block.type === 'h' ? (
              <h2 key={i} className="reader-heading">
                {block.text}
              </h2>
            ) : (
              <p key={i} className="reader-para">
                {block.text}
              </p>
            ),
          )}
        </div>
      </div>

      <div className="write-statusbar">
        <span className="paint-bar-label">{writing.readTime}</span>
        <span className="paint-bar-label">AndyWrite 1.0 — Read Only</span>
      </div>
    </div>
  );
}
