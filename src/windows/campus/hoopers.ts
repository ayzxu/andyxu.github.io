/* hoopers — who's playing basketball (the 2-on-2's other three, hoopsGame.ts,
   and the pickup games round the courts, fieldPlay.ts), and what ball is in
   whose hands or on its way to them: tracked once a frame for npcMotion.ts
   to move them smoothly. */

import type { Ball } from './ballPhysics';
import { benched, games } from './fieldPlay';
import { checkPair, comingTo, match, players, replayHas } from './hoopsGame';
import { tickMotion, trackMotion } from './npcMotion';

export function stepHoopers(dt: number) {
  tickMotion();
  if (match.on && match.ball) {
    const b = match.ball;
    const f = match.flight;
    // (at the check, one of them holds it up for you to take)
    const giver = match.phase === 'check' || match.phase === 'intro' ? checkPair()[1] : null;
    for (const w of players()) {
      if (!w.play) continue;
      // (once it's come back to them, till they pass it)
      // (shown again: as they had it then)
      const held: Ball | null = players()[replayHas()] === w || b.held === w || (w === giver && b.held === 'script' && !!match.check?.got && !match.toss) ? b : null;
      const incoming = (!b.held && f?.kind === 'pass' && f.to === w) || comingTo(w) ? b : null;
      trackMotion(w, dt, held, incoming);
    }
  }
  for (const g of games) {
    if (g.kind !== 'hoops') continue;
    const away = benched.has(g.hoop.court);
    for (const w of g.players) if (w.play) trackMotion(w, dt, !away && g.holder === w ? g.ball : null, null);
  }
}
