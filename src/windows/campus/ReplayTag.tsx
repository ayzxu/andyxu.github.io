/* ReplayTag — over the view while a game shows a play again: bars top and
   bottom, a tag saying so, and how to skip it. */

export function ReplayTag({ skip }: { skip: string }) {
  return (
    <div className="campus-replay" role="status" aria-label="Replay">
      <span>Replay</span>
      <small>{skip}</small>
    </div>
  );
}
