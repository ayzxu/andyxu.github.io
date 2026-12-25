/* TableCard — what's on screen while you're at the chess table, clear of
   the board: a small card in the corner with who you're playing and how it
   stands, and along the bottom whatever there is to press or answer
   (`acts`). The same on a phone and on a desktop. */

type Props = {
  label: string;
  children: React.ReactNode;
  acts: React.ReactNode;
};
export function TableCard({ label, children, acts }: Props) {
  return (
    <div className="campus-table" role="group" aria-label={label}>
      <div className="campus-race campus-tablechess">{children}</div>
      <div className="campus-table-bar">
        <div className="campus-race">{acts}</div>
      </div>
    </div>
  );
}

/** Things to press, side by side, with what they're about over them if it's a question */
export function Acts({ ask, children }: { ask?: string; children: React.ReactNode }) {
  return (
    <span className="campus-table-acts" role="group" aria-label={ask}>
      {ask && (
        <b className="campus-table-ask" role="status">
          {ask}
        </b>
      )}
      <span className="campus-tablechess-buttons">{children}</span>
    </span>
  );
}
