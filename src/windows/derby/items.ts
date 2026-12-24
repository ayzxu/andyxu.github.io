/* items — what the boxes on the circuit will hold. Phase 1 has no boxes
   yet: the HUD keeps a slot for what you're carrying, and every racer has
   a place to keep it, so phase 2 only adds the boxes and what each does.

   The plan, all from around the site: a snowball to throw; a rook that
   charges straight down the line; a knight that hops the racer ahead; a
   splat of Fence paint over the leader's screen; a jetpack and a buggy
   push for speed; and the Basso beep, a shockwave round you. */

export type ItemId = 'snowball' | 'rook' | 'knight' | 'paint' | 'jetpack' | 'buggy' | 'basso';
