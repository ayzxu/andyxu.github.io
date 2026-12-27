/* slowing — whether a game's got hold of how fast the world goes (sim.ts):
   if none has, it goes at its own pace again (Ballgames.tsx sees to it), so
   nobody's slow motion outlives their game. */

import { contest } from './contest';
import { match } from './hoopsGame';
import { penalty } from './penalty';
import { volley } from './volleyGame';

export const slowing = () => match.on || volley.on || penalty.on || contest.on;
