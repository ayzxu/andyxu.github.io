/* Midway at Night — Spring Carnival after dark, on the Midway where it
   really stands: the booths lit in two rows on the car park under the
   College of Fine Arts, the Ferris wheel turning out on the lawn, the
   lamps on. From the line halfway down the Midway, east between the rows
   of booths, a hairpin round the end of the car park, back west through
   the gap between the backs of the booths and the tennis courts' fence,
   over the jump on the grass below the courts, across the top of the lawn
   between the Fence and the skate park, right round the Ferris wheel, back
   along the far side of the skate park and up through the gap between it
   and Fine Arts into the Midway. Short and tight: three laps. */

import type { TrackDef } from '../track';

export const MIDWAY: TrackDef = {
  id: 'midway',
  name: 'Midway at Night',
  blurb: 'Spring Carnival · between the booths · round the Ferris wheel · round the skate park',
  // prettier-ignore
  line: [
    -7.4, 126, 25.4, 134.9, 64, 145.4, // down the Midway, between the booths
    72, 146.6, 78.1, 141.5, 75.4, 134, 67.9, 131.2, // the hairpin at the end of the car park
    48.6, 125.9, 27.4, 120.1, // squeezed between the backs of the booths and the tennis courts
    10.7, 112.8, -8, 105.6, // out onto the grass below the courts
    -30, 111.5, -53, 113.4, -73, 107.4, // between the Fence and the skate park
    -92, 114, -104, 130, -106, 150, -92, 163, // round the Ferris wheel
    -66, 165, -44, 173, // along the far side of the skate park
    -30.5, 169, -29.2, 156, -27.6, 147, -22.5, 137, -16.5, 128, // up past Fine Arts, into the Midway
  ],
  half: 5,
  // the aisle between the booths, and the gap behind them
  pinch: [
    [-5.4, 126.5, 3.3],
    [6.1, 129.7, 3.3],
    [17.7, 132.8, 3.3],
    [29.3, 136, 3.3],
    [40.9, 139.1, 3.3],
    [52.5, 142.3, 3.3],
    [62.1, 144.9, 3.3],
    [29.3, 120.6, 3.2],
    [40.9, 123.8, 3.2],
    [52.5, 127, 3.2],
    [64.1, 130.1, 3.2],
    // past the corner of the skate park, and between it and Fine Arts
    [-70, 109.5, 4],
    [-29.6, 159, 3.3],
    [-28, 149, 3.5],
  ],
  laps: 3,
  start: 30,
  scenery: 'campus',
  time: 'night',
  features: [
    { kind: 'boost', x: 29.3, z: 136 },
    { kind: 'ramp', x: 1.4, z: 109.2 },
    { kind: 'boost', x: -76, z: 162.5 },
  ],
};
