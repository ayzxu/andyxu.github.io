/* The controls page: every key and button in the campus, in one place, so the
   view itself only needs a short line of what matters right now. Kept apart
   from the window so a test can hold it against the keys the window binds. */

/** Opens and closes the controls page */
export const CONTROLS_KEY = 'KeyH';
/** Puts the view in full screen, and takes it out again */
export const FULL_KEY = 'KeyO';
/** Gives the cursor back while the view has the mouse, and does nothing else
    (otherwise it's the browser's: on to the next button) */
export const CURSOR_KEY = 'Tab';
/** Opens and closes the map */
export const MAP_KEY = 'KeyM';
/** Sound off and on */
export const MUTE_KEY = 'KeyI';
/** On to the next ride in the garage */
export const SWAP_KEY = 'KeyY';

/** What the map says along its foot */
export const MAP_HINT = ['Drag to move it', 'Scroll to zoom', 'Click a place to go there', 'C centre on you', 'M close'];
export const TOUCH_MAP_HINT = ['Drag to move it', 'Pinch to zoom', 'Tap a place to go there'];

/** Walking, riding and photo mode's camera move on these */
export const MOVE_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight',
]);
/** Photo mode's camera flies on these as well: up and down */
export const PHOTO_KEYS = new Set([...MOVE_KEYS, 'Space', 'KeyE', 'KeyQ', 'KeyC']);

/** On a skateboard, a trick each: kickflip, heelflip, shove-it; a hand to
    the board, off it altogether, and over backwards and forwards
    (CampusScene.tsx reads them) */
export const SKATE_KEYS = new Set(['KeyQ', 'KeyR', 'KeyC', 'KeyF', 'KeyT', 'KeyZ', 'KeyX']);

/** The other keys the view answers to (its key handler's cases), besides
    the two above: a new one belongs here and on the page below */
export const ACTION_KEYS = [
  'KeyK', 'KeyC', 'KeyB', 'KeyQ', 'KeyP', 'Space', 'KeyV', 'KeyE', 'KeyJ', 'KeyF', 'KeyG', 'KeyM', 'KeyR', 'KeyX', 'Enter', 'Escape',
  'KeyT', 'KeyL', 'KeyU', 'KeyN', 'KeyZ', 'KeyI', 'KeyY', 'Slash',
] as const;

/** By the stadium's track: run Tartan Topple, and leave it */
export const TOPPLE_KEY = 'KeyT';

/** How a key's code reads on the page */
export const keyLabel = (code: string) =>
  code.startsWith('Key')
    ? code.slice(3)
    : code.startsWith('Arrow')
      ? { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }[code] ?? code
      : code.startsWith('Shift')
        ? 'Shift'
        : code === 'Escape'
          ? 'Esc'
          : code === 'Slash'
            ? '/'
            : code;

export type ControlRow = { keys: string[]; what: string };
export type SectionId = 'window' | 'map' | 'walk' | 'jet' | 'ride' | 'skate' | 'swim' | 'water' | 'wheel' | 'hoops' | 'tennis' | 'volley' | 'spike' | 'penalty' | 'dunk' | 'kick' | 'topple' | 'race' | 'fly' | 'photo';
export type ControlSection = { id: SectionId; title: string; rows: ControlRow[] };

const KEYBOARD: ControlSection[] = [
  {
    id: 'walk',
    title: 'On foot',
    rows: [
      { keys: ['W', 'A', 'S', 'D'], what: 'Run (or the arrow keys)' },
      { keys: ['Shift'], what: 'Sprint' },
      { keys: ['Space'], what: 'Jump. Hold it and swap A and D in the air to bunny hop' },
      { keys: ['Mouse'], what: 'Click the view, then move the mouse to look' },
      { keys: ['Scroll'], what: 'Bring the camera in or out: all the way in, it’s over your shoulder' },
      { keys: ['F'], what: 'Punch (a click does too). Again for the other fist, and a third time, quickly, for a kick that sends them flying. Some of them hit back: watch for the shoulder going back, and step out of it. When it’s snowy, a snowball instead' },
      { keys: ['W', 'S'], what: 'Held for the third: toward them, a kick that goes round and round at them; away, a spinning sweep. Or Space after the first or second: an uppercut that takes them up with you' },
      { keys: ['Space', 'F'], what: 'In the air, by which way you’re holding, the way it is in Smash. Nothing: a neutral air, spinning. Toward: a forward air. Away: a back air. Space held: an up air. Right over somebody: a stomp. Each one that lands keeps the both of you up for the next' },
      { keys: ['E'], what: 'Ride, or take a car you’re standing by. By the Ferris wheel on the CFA lawn: ride it' },
      { keys: ['E'], what: 'With the skateboard, at a run (or in the air): drop it under you and roll away at the speed you were going' },
      { keys: ['J'], what: 'Jetpack on or off' },
      { keys: ['V'], what: 'View from behind or first person' },
      { keys: ['M'], what: 'The map: where you are, and the name of everything. The little one in the corner turns the way you’re looking (Settings, Mini-map, to hide it)' },
      { keys: ['Y'], what: 'Swap your ride for the next one: motorcycle, scooter, kart, skateboard, then the sports cars. On it or on foot' },
      { keys: ['1–8'], what: 'Straight onto one of them' },
      { keys: ['G'], what: 'Garage: its wheels and paint' },
      { keys: ['U'], what: 'Closet: your clothes, hair and colours' },
      { keys: ['P'], what: 'Photo mode' },
      { keys: ['`'], what: 'The look: 1984 or today (anywhere on the desktop, too)' },
      { keys: ['I'], what: 'Sound off or on' },
      { keys: ['B'], what: 'By a court: play 2-on-2, tennis, volleyball or spikeball. By a soccer goal: a penalty shootout' },
      { keys: ['X'], what: 'By a court, the spikeball, a soccer goal or the chess table: hard mode, on or off, for the next game against the computer. They’re a lot better, and they can be beaten' },
      { keys: ['N'], what: 'By a court, the spikeball, a soccer goal or the chess table: you’ve got next, for a game with whoever else is on campus. Anywhere else: off to whoever’s just said they’re waiting for one' },
      { keys: ['K'], what: 'By the field: kick a field goal' },
      { keys: ['C'], what: 'By the chess table: sit down and play. Click a piece on the board, then where it goes; Esc stands you up. Playing somebody else there (N), you’ve ten minutes each, Enter says something, and Esc asks if you’re giving up' },
      { keys: ['T'], what: 'On the stadium’s track: run Tartan Topple' },
    ],
  },
  {
    id: 'jet',
    title: 'Jetpack',
    rows: [
      { keys: ['Space'], what: 'Hold to fly' },
      { keys: ['Shift'], what: 'In the air: open the wings to glide' },
      { keys: ['Mouse'], what: 'Gliding: look down to dive, up to climb' },
      { keys: ['Space'], what: 'Gliding: boost' },
    ],
  },
  {
    id: 'ride',
    title: 'Riding and driving',
    rows: [
      { keys: ['W'], what: 'Go' },
      { keys: ['S'], what: 'Brake' },
      { keys: ['A', 'D'], what: 'Steer' },
      { keys: ['Shift'], what: 'Hold while steering to drift, let go to boost' },
      { keys: ['N'], what: 'In a sports car: hold for the turbo. Its meter fills again by itself, and much faster while you drift' },
      { keys: ['Y'], what: 'Swap to the next ride without getting off (or 1–8 for one of them)' },
      { keys: ['E'], what: 'Get off, or out of a car' },
    ],
  },
  {
    id: 'swim',
    title: 'Swimming',
    rows: [
      { keys: ['W', 'A', 'S', 'D'], what: 'Swim, the way you’re looking. Walk into any river, lake or bay, or jump in' },
      { keys: ['Shift'], what: 'Front crawl, flat out' },
      { keys: ['C'], what: 'Hold to dive. Under the water you go where you look' },
      { keys: ['Space'], what: 'Up, for air. At a dock or a wall: climb out (or keep swimming at it)' },
      { keys: ['E'], what: 'Get on what you have for the water: a jet ski, a hydrofoil, a surfboard or a canoe' },
      { keys: ['Y'], what: 'Swap it for the next one (or 1–4 for one of them). The garage (G) has them too' },
    ],
  },
  {
    id: 'water',
    title: 'On the water',
    rows: [
      { keys: ['W', 'S'], what: 'Go, and slow down or go back. In the canoe, a stroke at a time' },
      { keys: ['A', 'D'], what: 'Steer: lean the jet ski, the foil or the board into it' },
      { keys: ['Shift'], what: 'Flat out' },
      { keys: ['Space'], what: 'Jet ski: jump, best off a wave. Hydrofoil: pump it up out of the water' },
      { keys: ['W', 'Space'], what: 'Surfboard, off Ocean Beach: point at the sand and paddle as a wave comes up behind you. It takes you; stand up (Space, or by yourself once you’re moving), then turn along the face, away from the white water' },
      { keys: ['Y'], what: 'Swap to the next one' },
      { keys: ['E'], what: 'Get off: into the water, or onto a dock or a beach beside you' },
    ],
  },
  {
    id: 'skate',
    title: 'Skateboarding',
    rows: [
      { keys: ['E'], what: 'In the Tartan Skatepark (Go to… Skatepark), on foot: get on a board, whatever ride is in your garage' },
      { keys: ['W'], what: 'Push. On a ramp, hold it to pump for speed, and at the lip to fly off it' },
      { keys: ['S'], what: 'Drag a foot to slow down; with A or D at speed, a powerslide' },
      { keys: ['A', 'D'], what: 'Carve; stood still, turn on the spot; in the air, spin' },
      { keys: ['Space', 'Shift'], what: 'Ollie' },
      { keys: ['Q'], what: 'Kickflip (or W, in the air)' },
      { keys: ['R'], what: 'Heelflip (or Space again, in the air)' },
      { keys: ['C'], what: 'Shove-it (or S, in the air). With a flip, a varial; twice, a 360' },
      { keys: ['F'], what: 'In the air, hold: grab the board. On its own an indy; then W for a nosegrab, S a tailgrab, A a method, D a stalefish' },
      { keys: ['T'], what: 'Hold: a Christ air, off the board with your arms out. Then W for a superman, S a rocket air, A or D an airwalk. From the flat it pops you higher; on a ramp, hold it on the way up. The longer you hold, the more it’s worth, and you’re put back on in time' },
      { keys: ['Z', 'X'], what: 'Backflip and frontflip, from the flat or in the air. Again on the way round, off something big, for a double. A backflip with one and a half spins is a McTwist' },
      { keys: ['Space'], what: 'Held as you come down on a rail, a ledge or a ramp’s lip: grind it. W or S as you land picks a nosegrind or a 5-0, steering a boardslide. Outside the park, run along a wall or a kerb' },
      { keys: ['S'], what: 'Held as you land: a manual, to join one trick to the next' },
      { keys: ['B'], what: 'In the park: a score run, 75 seconds' },
    ],
  },
  {
    id: 'wheel',
    title: 'Ferris wheel',
    rows: [
      { keys: ['Mouse'], what: 'Look around: the wheel takes you up, holds you at the top for the view, then round once more and down' },
      { keys: ['V'], what: 'From your seat, or from behind' },
      { keys: ['F'], what: 'When it’s snowy: throw a snowball' },
      { keys: ['E'], what: 'Get off: it takes your car down the short way and lets you out' },
    ],
  },
  {
    id: 'hoops',
    title: '2-on-2',
    rows: [
      { keys: ['F'], what: 'Hold for a jumper, let go at the top' },
      { keys: ['E'], what: 'Near the rim, when it says so: dunk (hold it to hang on the rim; with Shift, from further out)' },
      { keys: ['Shift', 'F'], what: 'On defence: shove' },
      { keys: ['F'], what: 'On defence: swipe' },
      { keys: ['Q'], what: 'Pass, or call for the ball' },
      { keys: ['Shift'], what: 'Turbo' },
      { keys: ['Dunks'], what: 'Before a check: click to change your dunk package' },
      { keys: ['Space'], what: 'Jump to block' },
      { keys: ['F', 'Q', 'Space'], what: 'Ball out of bounds or a basket: skip the replay' },
      { keys: ['B'], what: 'Leave the game' },
    ],
  },
  {
    id: 'tennis',
    title: 'Tennis',
    rows: [
      { keys: ['W', 'A', 'S', 'D'], what: 'Run (or the arrow keys). Whichever way you hold as you hit aims the shot: W deep, S short. The patch on their side shows where it will land' },
      { keys: ['Space'], what: 'Hit: a topspin drive (F or a click does too)' },
      { keys: ['Q'], what: 'Slice: low and skidding (or a right click). Hold S with it for a drop shot' },
      { keys: ['E'], what: 'Lob, over their head' },
      { keys: ['Space', 'Q'], what: 'Both together: a flat drive, or with Power full a comet' },
      { keys: ['Space'], what: 'Serve: once to toss, again when the meter fills at the top. A and D move you along the line first' },
      { keys: ['Shift'], what: 'Sprint. While a shot charges you only shuffle: Shift drops the charge so you can run' },
      { keys: ['B'], what: 'Leave the game' },
    ],
  },
  {
    id: 'volley',
    title: 'Grass volleyball',
    rows: [
      { keys: ['W', 'A', 'S', 'D'], what: 'Run to the ring on the grass: that’s where the ball comes down' },
      { keys: ['F'], what: 'Bump it (a click does too). In the air: spike' },
      { keys: ['Q'], what: 'Set it (or a right click). In the air at the net: block' },
      { keys: ['Space'], what: 'Jump, then F to spike or Q to block' },
      { keys: ['W', 'A', 'S', 'D'], what: 'Held as you spike or serve: aim it' },
      { keys: ['F'], what: 'Serve: once to toss, again at the top' },
      { keys: ['Shift'], what: 'Sprint' },
      { keys: ['B'], what: 'Leave the game' },
    ],
  },
  {
    id: 'spike',
    title: 'Spikeball',
    rows: [
      { keys: ['W', 'A', 'S', 'D'], what: 'Run to the ring on the grass: that’s where the ball comes down' },
      { keys: ['F'], what: 'Pop it up to your partner (a click does too). On the third touch, smash it onto the net' },
      { keys: ['Q'], what: 'Smash it onto the net now (or a right click)' },
      { keys: ['F'], what: 'Serve: once to toss, again as it falls' },
      { keys: ['Space'], what: 'Jump' },
      { keys: ['Shift'], what: 'Sprint' },
      { keys: ['N'], what: 'Got next: play whoever else is on campus. Dig their smashes on time, or the ball flies off you' },
      { keys: ['B'], what: 'Leave the game' },
    ],
  },
  {
    id: 'penalty',
    title: 'Penalty shootout',
    rows: [
      { keys: ['←', '→', '↑', '↓'], what: 'Your kick: move the mark on the goal (WASD does too), right up to the shot' },
      { keys: ['Space'], what: 'Run up. Then hold it for the power and let go in the green (F, a click or the button does too)' },
      { keys: ['Space'], what: 'Tap as the ring shuts on the ball, for a timed finish: harder, and right where you aimed' },
      { keys: ['C'], what: 'Chip it' },
      { keys: ['Shift'], what: 'Stutter in your run, to send the keeper early' },
      { keys: ['←', '→'], what: 'Their kick: you’re in goal. As they shoot, press the way it’s going (A and D do too). Before that, they take you along the line' },
      { keys: ['↑', '↓'], what: 'With it, for the top corner, or the foot of the post' },
      { keys: ['Space'], what: 'In goal: wave your arms at them. In between: skip on' },
      { keys: ['←', '→', '↑', '↓'], what: 'After a goal: how to celebrate' },
      { keys: ['N'], what: 'Got next: play whoever else is on campus. In goal nothing shows you where it’s going, so pick a side' },
      { keys: ['B'], what: 'Leave the shootout' },
    ],
  },
  {
    id: 'dunk',
    title: 'Dunk contest',
    rows: [
      { keys: ['C'], what: 'By a basket: start one' },
      { keys: ['↑', '↓'], what: 'Before your dunk: which to change, the dunk, what it’s over or how the ball gets to you (W and S do too)' },
      { keys: ['←', '→'], what: 'Change it. All 50 dunks are in the list' },
      { keys: ['Space'], what: 'Hold it to run in, and let go at the green to jump (F or the mouse does too)' },
      { keys: ['↑', '↓', '←', '→'], what: 'In the air: the arrow shown, as each part of the dunk reaches the ring (W, A, S and D do too). Late, early or the wrong way and the ball slips' },
      { keys: ['Space'], what: 'The slam, as it reaches the ring. Held through it, you hang on the rim' },
      { keys: ['Space'], what: 'In between: skip on' },
      { keys: ['B'], what: 'Leave the contest' },
    ],
  },
  {
    id: 'kick',
    title: 'Field goal',
    rows: [
      { keys: ['A', 'D'], what: 'Aim (or the mouse)' },
      { keys: ['W', 'S'], what: 'Move the ball in or back' },
      { keys: ['Space'], what: 'Start the meter, then set the power (a click does too)' },
      { keys: ['K'], what: 'Done kicking' },
    ],
  },
  {
    id: 'topple',
    title: 'Tartan Topple',
    rows: [
      { keys: ['A', 'S'], what: 'Thighs: A swings the right one forward and the left back, S the other way' },
      { keys: ['K', 'L'], what: 'Knees: K bends the right and straightens the left, L the other way' },
      { keys: ['A', 'K'], what: 'A key moves its joints slowly while held; let go and they lock where they are' },
      { keys: ['R'], what: 'Back to the start line (Space too, once you’ve fallen)' },
      { keys: ['T'], what: 'Leave the track' },
    ],
  },
  {
    id: 'race',
    title: 'Buggy race',
    rows: [
      { keys: ['W'], what: 'Push up the hills' },
      { keys: ['A', 'D'], what: 'Steer' },
      { keys: ['R'], what: 'Start the race again' },
    ],
  },
  {
    id: 'fly',
    title: 'Flyover',
    rows: [
      { keys: ['Mouse'], what: 'Turn and climb' },
      { keys: ['Scroll'], what: 'Come closer or go higher' },
    ],
  },
  {
    id: 'photo',
    title: 'Photo mode',
    rows: [
      { keys: ['W', 'A', 'S', 'D'], what: 'Fly the camera' },
      { keys: ['Space'], what: 'Up' },
      { keys: ['Q'], what: 'Down' },
      { keys: ['Shift'], what: 'Faster' },
      { keys: ['Scroll'], what: 'Zoom' },
      { keys: ['Enter'], what: 'Take the photo (a click does too)' },
      { keys: ['P'], what: 'Leave photo mode (or Esc)' },
    ],
  },
];

const TOUCH: ControlSection[] = [
  {
    id: 'walk',
    title: 'On foot',
    rows: [
      { keys: ['Stick'], what: 'Run. Push it to the edge to sprint' },
      { keys: ['Drag'], what: 'Drag the view to look around' },
      { keys: ['Jump'], what: 'Jump' },
      { keys: ['Punch'], what: 'Punch. Again for the other fist, and a third time, quickly, for a kick that sends them flying. Some of them hit back: watch for the shoulder going back, and step out of it. When it’s snowy it’s Throw, and a snowball' },
      { keys: ['Stick'], what: 'Held for the third: toward them, a spinning kick; away, a sweep. Or Jump after the first or second: an uppercut that takes them up with you' },
      { keys: ['Jump', 'Punch'], what: 'In the air, by the stick, the way it is in Smash. Nothing: a neutral air. Toward: a forward air. Away: a back air. Jump held: an up air. Right over somebody: a stomp' },
      { keys: ['Ride'], what: 'Get on your ride' },
      { keys: ['Car'], what: 'Take the car you’re standing by' },
      { keys: ['Ride the wheel'], what: 'By the Ferris wheel on the CFA lawn: ride it' },
      { keys: ['Jet'], what: 'Jetpack on or off, then hold Jump to fly, and Glide' },
      { keys: ['Run Topple'], what: 'On the stadium’s track: Tartan Topple, a sprint where you work each leg' },
    ],
  },
  {
    id: 'ride',
    title: 'Riding and driving',
    rows: [
      { keys: ['Stick'], what: 'Push up to go, down to brake, sideways to steer' },
      { keys: ['Drift'], what: 'Hold while steering to drift, let go to boost' },
      { keys: ['Turbo'], what: 'In a sports car: hold for the turbo. Its meter fills again by itself, and much faster while you drift' },
      { keys: ['Swap'], what: 'The button at the top: another ride, without getting off' },
      { keys: ['Exit'], what: 'Get off, or out of a car' },
    ],
  },
  {
    id: 'swim',
    title: 'Swimming',
    rows: [
      { keys: ['Stick'], what: 'Swim. Push it to the edge for front crawl' },
      { keys: ['Up'], what: 'Up, for air. At a dock or a wall: climb out' },
      { keys: ['Dive'], what: 'Hold to go down. Under the water you go where you look' },
      { keys: ['Ride'], what: 'Get on what you have for the water. The Swap button and the garage have the rest' },
    ],
  },
  {
    id: 'water',
    title: 'On the water',
    rows: [
      { keys: ['Stick'], what: 'Up to go, down to slow, sideways to steer' },
      { keys: ['Fast'], what: 'Flat out' },
      { keys: ['Hop'], what: 'Jet ski: jump. Hydrofoil: pump it up out of the water' },
      { keys: ['Stand'], what: 'Surfboard, off Ocean Beach: paddle in front of a wave, and stand up as it takes you. Then turn along the face' },
      { keys: ['Exit'], what: 'Get off' },
    ],
  },
  {
    id: 'skate',
    title: 'Skateboarding',
    rows: [
      { keys: ['Skate'], what: 'In the Tartan Skatepark (Go to… Skatepark), on foot: get on a board, whatever ride is in your garage' },
      { keys: ['Stick'], what: 'Up to push, and to pump on a ramp; down to drag a foot, or down and sideways to powerslide; sideways to carve, or to spin in the air' },
      { keys: ['Ollie'], what: 'Ollie; tapped again in the air, a heelflip. Held as you come down on a rail, a ledge or a ramp’s lip, grind it' },
      { keys: ['Flip'], what: 'Kickflip, from the ground or in the air' },
      { keys: ['Shuv'], what: 'Shove-it. With a flip, a varial; twice, a 360' },
      { keys: ['Grab'], what: 'In the air, hold: grab the board. An indy, or push the stick for a nosegrab, tailgrab, method or stalefish' },
      { keys: ['Air'], what: 'Hold: a Christ air, off the board with your arms out. Push the stick for a superman, a rocket air or an airwalk' },
      { keys: ['Over'], what: 'Backflip, from the flat or in the air. Again on the way round, off something big, for a double' },
      { keys: ['Stick'], what: 'Down as you land: a manual, to join one trick to the next' },
      { keys: ['Run'], what: 'In the park: a score run, 75 seconds' },
    ],
  },
  {
    id: 'wheel',
    title: 'Ferris wheel',
    rows: [
      { keys: ['Drag'], what: 'Look around: the wheel takes you up, holds you at the top for the view, then round once more and down' },
      { keys: ['Throw'], what: 'When it’s snowy: throw a snowball' },
      { keys: ['Exit'], what: 'Get off: it takes your car down the short way and lets you out' },
    ],
  },
  {
    id: 'hoops',
    title: '2-on-2',
    rows: [
      { keys: ['Stick'], what: 'Run. Push it all the way for turbo' },
      { keys: ['Shoot'], what: 'Hold for a jumper, let go at the top. On defence: swipe' },
      { keys: ['Dunk'], what: 'Near the rim, when it says so: dunk (hold it to hang on the rim; with Turbo, from further out)' },
      { keys: ['Turbo', 'Shoot'], what: 'On defence: shove' },
      { keys: ['Dunks'], what: 'Before a check: tap to change your dunk package' },
      { keys: ['Pass'], what: 'Pass, or call for the ball' },
      { keys: ['Jump'], what: 'Jump to block' },
      { keys: ['Shoot', 'Pass'], what: 'Ball out of bounds or a basket: skip the replay' },
    ],
  },
  {
    id: 'tennis',
    title: 'Tennis',
    rows: [
      { keys: ['Stick'], what: 'Run. Whichever way you push as you hit aims the shot: up deep, down short. The patch on their side shows where it will land' },
      { keys: ['Hit'], what: 'A topspin drive. Tap it early and it charges till the ball’s there, but you only shuffle while it does' },
      { keys: ['Slice'], what: 'Low and skidding. With the stick pulled back, a drop shot' },
      { keys: ['Lob'], what: 'Up over their head' },
      { keys: ['Hit', 'Slice'], what: 'Both together: a flat drive, or with Power full a comet' },
      { keys: ['Stop'], what: 'Drop a charging shot so you can run again' },
      { keys: ['Hit'], what: 'Serve: once to toss, again when the meter fills at the top' },
    ],
  },
  {
    id: 'topple',
    title: 'Tartan Topple',
    rows: [
      { keys: ['Thigh A', 'Thigh S'], what: 'Left thumb: swing the thighs, one forward as the other goes back' },
      { keys: ['Knee K', 'Knee L'], what: 'Right thumb: bend one knee as the other straightens' },
      { keys: ['Again'], what: 'Back to the start line' },
      { keys: ['Leave'], what: 'Off the track' },
    ],
  },
  {
    id: 'volley',
    title: 'Grass volleyball',
    rows: [
      { keys: ['Stick'], what: 'Run to the ring on the grass: that’s where the ball comes down' },
      { keys: ['Hit'], what: 'Bump it. In the air: spike' },
      { keys: ['Set'], what: 'Set it. In the air at the net: block' },
      { keys: ['Jump'], what: 'Jump, then Hit to spike or Set to block' },
      { keys: ['Stick'], what: 'Held as you spike or serve: aim it' },
      { keys: ['Hit'], what: 'Serve: once to toss, again at the top' },
      { keys: ['Dash'], what: 'Sprint' },
    ],
  },
  {
    id: 'spike',
    title: 'Spikeball',
    rows: [
      { keys: ['Stick'], what: 'Run to the ring on the grass: that’s where the ball comes down' },
      { keys: ['Hit'], what: 'Pop it up to your partner. On the third touch, smash it onto the net' },
      { keys: ['Smash'], what: 'Smash it onto the net now' },
      { keys: ['Hit'], what: 'Serve: once to toss, again as it falls' },
      { keys: ['Got next'], what: 'Play whoever else is on campus. Dig their smashes on time, or the ball flies off you' },
      { keys: ['Dash'], what: 'Sprint' },
    ],
  },
  {
    id: 'jet',
    title: 'Jetpack',
    rows: [
      { keys: ['Jet'], what: 'Jetpack on or off' },
      { keys: ['Jump'], what: 'Hold to fly' },
      { keys: ['Glide'], what: 'In the air: open the wings to glide' },
      { keys: ['Drag'], what: 'Gliding: drag the view down to dive, up to climb' },
      { keys: ['Jump'], what: 'Gliding: boost' },
    ],
  },
  {
    id: 'penalty',
    title: 'Penalty shootout',
    rows: [
      { keys: ['Stick'], what: 'Your kick: move the mark on the goal. After a goal: how to celebrate' },
      { keys: ['Run up'], what: 'Start your run at the ball' },
      { keys: ['Shoot'], what: 'Hold it for the power and let go in the green, then tap as the ring shuts on the ball' },
      { keys: ['Chip'], what: 'Chip it. Fake stutters your run, to send the keeper early' },
      { keys: ['Tap'], what: 'Their kick: you’re in goal. As they shoot, tap the side it’s going (the stick does too)' },
      { keys: ['Wave'], what: 'In goal: wave your arms at them' },
      { keys: ['Got next'], what: 'Play whoever else is on campus. In goal nothing shows you where it’s going, so pick a side' },
    ],
  },
  {
    id: 'dunk',
    title: 'Dunk contest',
    rows: [
      { keys: ['Dunk contest'], what: 'By a basket: start one' },
      { keys: ['◀', '▶'], what: 'Before your dunk: change it, what it’s over, or how the ball gets to you. All 50 dunks are in the list' },
      { keys: ['Run in'], what: 'Hold it to run in, and let go at the green to jump (anywhere on the view does too)' },
      { keys: ['▲', '▼', '◀', '▶'], what: 'In the air: the arrow shown, as each part of the dunk reaches the ring. Late, early or the wrong way and the ball slips' },
      { keys: ['Slam'], what: 'As it reaches the ring. Held through it, you hang on the rim' },
      { keys: ['Skip'], what: 'In between: skip on' },
    ],
  },
  {
    id: 'kick',
    title: 'Field goal',
    rows: [
      { keys: ['Stick'], what: 'Sideways: aim (or drag the view)' },
      { keys: ['−5', '+5'], what: 'Move the ball in or back' },
      { keys: ['Left', 'Middle', 'Right'], what: 'Which hash the ball is spotted on' },
      { keys: ['Kick'], what: 'Start the meter, then Set power (a tap on the view does too)' },
      { keys: ['Done'], what: 'Done kicking' },
    ],
  },
  {
    id: 'race',
    title: 'Buggy race',
    rows: [
      { keys: ['Stick'], what: 'Push up for your pushers on the hills; sideways to steer; down to brake' },
      { keys: ['Drift'], what: 'Hold while steering to drift, let go to boost' },
      { keys: ['Again'], what: 'Start the race again' },
      { keys: ['Menu'], what: 'Leave race is in the ☰ menu' },
    ],
  },
  {
    id: 'fly',
    title: 'Flyover',
    rows: [
      { keys: ['Drag'], what: 'Turn and climb' },
      { keys: ['Menu'], what: 'Flyover again, in the ☰ menu, comes back down' },
    ],
  },
  {
    id: 'photo',
    title: 'Photo mode',
    rows: [
      { keys: ['Drag'], what: 'Look' },
      { keys: ['Stick'], what: 'Fly the camera' },
      { keys: ['Up', 'Down'], what: 'Up and down' },
    ],
  },
];

const MAP: { keyboard: ControlSection; touch: ControlSection } = {
  keyboard: {
    id: 'map',
    title: 'Map',
    rows: [
      { keys: ['M'], what: 'Open it, and close it' },
      { keys: ['Drag'], what: 'Move it (W A S D or the arrow keys too)' },
      { keys: ['Scroll'], what: 'Zoom (+ and − too)' },
      { keys: ['Click'], what: 'A name, a pin, a building or bare ground: what it is and how far, and Go there (or Enter) takes you' },
      { keys: ['C'], what: 'Back to where you are, the yellow arrow' },
    ],
  },
  touch: {
    id: 'map',
    title: 'Map',
    rows: [
      { keys: ['Map'], what: 'The button at the top, or the little map over the stick: where you are, the yellow arrow, and the name of everything' },
      { keys: ['Drag'], what: 'Move it. Pinch to zoom' },
      { keys: ['Tap'], what: 'A name, a pin, a building or bare ground: what it is and how far, and Go there takes you' },
    ],
  },
};

/** The window's own keys: the page, full screen, and the cursor */
function windowSection(canFull: boolean): ControlSection {
  return {
    id: 'window',
    title: 'Window',
    rows: [
      { keys: [keyLabel(CONTROLS_KEY)], what: 'This page' },
      canFull
        ? { keys: [keyLabel(FULL_KEY)], what: 'Full screen on or off' }
        : { keys: [keyLabel(FULL_KEY)], what: 'Full screen (this browser doesn’t allow it)' },
      { keys: ['Enter', '/'], what: 'Say something: type it, and Enter puts it up over your head, for everyone on campus. The ghosts are the other people here now (in a shootout it’s only /)' },
      { keys: [keyLabel(CURSOR_KEY)], what: 'Free the cursor, to click the buttons. Click the view to look around again' },
      { keys: ['Esc'], what: 'Free the cursor too. In full screen: pause; held, leave full screen' },
      { keys: [keyLabel('KeyX')], what: 'While Kit’s showing you round: skip the guide' },
    ],
  };
}

/** On a phone or tablet: the corner button, where full screen is allowed */
function touchWindow(canFull: boolean): ControlSection {
  return {
    id: 'window',
    title: 'Screen',
    rows: [
      { keys: ['Menu'], what: 'The ☰ button at the top: Andy’s tour, Go to, the buggy race, the garage, the closet, settings, photos, the flyover and the sound' },
      { keys: ['Chat'], what: 'The speech bubble, whenever anyone else is here: say something, and it goes up over your head for everyone on campus. The ghosts are the other people' },
      canFull
        ? { keys: ['Full screen'], what: 'The corner button fills the screen, and gives it back' }
        : { keys: ['Turn sideways'], what: 'This browser doesn’t let a page fill the screen, so turn the phone for the most room' },
    ],
  };
}

/** The page's sections, what you're doing now first. On touch, the buttons
    and the stick; full screen only where the browser allows it. */
export function controlsPage(now: SectionId, touch: boolean, canFull: boolean): ControlSection[] {
  const list = touch ? [...TOUCH, MAP.touch, touchWindow(canFull)] : [...KEYBOARD, MAP.keyboard, windowSection(canFull)];
  const at = list.findIndex((s) => s.id === now);
  if (at > 0) list.unshift(...list.splice(at, 1));
  return list;
}
