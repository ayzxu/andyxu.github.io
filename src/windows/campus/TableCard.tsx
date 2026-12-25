/* TableCard — what's on screen while you're at the chess table, clear of
   the board: a card in the corner with who you're playing and how it
   stands, and whatever there is to press or answer (`acts`). That's at the
   foot of the card, or on a phone, where it'd be over the board, along the
   bottom by your thumbs. */

type Props = {
  touch: boolean;
  label: string;
  /** the small line at the top */
  where: string;
  children: React.ReactNode;
  acts: React.ReactNode;
};
export function TableCard({ touch, label, where, children, acts }: Props) {
  return (
    <div className="campus-table" role="group" aria-label={label}>
      <div className="campus-race campus-tablechess">
        <span className="campus-race-where">{where}</span>
        {children}
        {!touch && acts}
      </div>
      {touch && <div className="campus-race campus-tablechess campus-table-bar">{acts}</div>}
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
