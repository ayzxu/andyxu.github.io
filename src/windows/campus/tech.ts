/* tech — "Under the hood": the cleverest things in the campus, each with
   what it is, how it's done and where to try it. A tab of the sheet
   (Sheet.tsx), drawn by TechPanel.tsx. Each entry says only what its own
   file does (named in `from`), so when one changes, so should its line here. */

import type { ActivityId } from './activities';

export type TechGroupId = 'moves' | 'rides' | 'games' | 'world' | 'engine';

export type TechEntry = {
  id: string;
  title: string;
  /** what you see */
  what: string;
  /** how it's done */
  how: string;
  /** how to see it for yourself */
  try: string;
  /** where Take me there sets you down, for the ones that have a place */
  go?: ActivityId;
  /** the file it lives in, under src/windows/campus */
  from: string;
};

export type TechGroup = { id: TechGroupId; title: string; entries: TechEntry[] };

export const TECH: TechGroup[] = [
  {
    id: 'moves',
    title: 'Moving',
    entries: [
      {
        id: 'gait',
        title: 'Feet that never slide',
        what: 'From a stroll to a flat-out sprint, a foot on the ground stays exactly where it was put down.',
        how: 'A planted foot goes back under you at the speed you cross the ground, and the leg is solved to reach it: heel, then flat, then toe. The swing joins the planted curves at the same speed, so no joint ever jumps. The hips ride a pendulum walking and a spring running.',
        try: 'Walk, then hold Shift, and watch your feet.',
        from: 'gait.ts',
      },
      {
        id: 'hop',
        title: 'Bunny hops with no top speed',
        what: 'Chain jumps and strafe in the air, and you keep getting faster. There is no cap.',
        how: 'Take off again the moment you land and the ground never gets to slow you. Strafing in the air adds speed, more the faster you already go, and swapping sides each hop is worth the most.',
        try: 'Run, hold Space, and swap A and D from one hop to the next.',
        from: 'hop.ts',
      },
      {
        id: 'glide',
        title: 'Wings that trade speed for height',
        what: 'The jetpack folds out wings, and from then on you fly where you look.',
        how: 'Look down to dive and pick up speed; look up to spend it on height; level off for a long slow sink. Climb until the speed bleeds away and the nose drops on its own.',
        try: 'J for the jetpack, hold Space to fly, then tap Shift in the air.',
        from: 'glide.ts',
      },
      {
        id: 'contact',
        title: 'Hands that are really on the ball',
        what: 'A ball, a racket or a frisbee is touched where it is, not near a pose that was about right.',
        how: 'Each frame a game says what a player is touching and how firmly; the arm (or the leg, for a kick) is then bent to reach it with two-bone inverse kinematics, over whatever the keyframes said.',
        try: 'Play grass volleyball and watch the forearms meet a pass.',
        go: '__volley',
        from: 'contact.ts',
      },
    ],
  },
  {
    id: 'rides',
    title: 'Wheels',
    entries: [
      {
        id: 'drift',
        title: 'Drifts that charge a turbo',
        what: 'Hold the drift through a corner and the sparks go blue, then orange, then purple. Let go for the boost.',
        how: 'The tail swings out and slides; steering into the drift tightens it and charges it faster. Hard braking and drifts lay rubber: a ring of 1,600 quads, the oldest fading first. In winter the same ring presses tyre tracks and your footprints into the snow.',
        try: 'E to ride, then hold Shift while steering.',
        from: 'drive.ts, skids.ts',
      },
      {
        id: 'skate',
        title: 'A skateboard that does tricks',
        what: 'Ollies, flips, grinds and manuals, called and scored as you land them, and a skate park to do them in: ramps, a bowl, stairs, rails.',
        how: 'The park is one height function: how high its concrete is at any point, and which way it leans. The board rides on that and flies off the lips, and the same function makes the mesh you see. Land the right way up and pointing the way you travel (backwards counts: you ride switch), or you bail.',
        try: 'Go to… Skatepark, then E for a board and Space to ollie.',
        from: 'skate.ts, skatepark.ts, parkBoard.ts',
      },
      {
        id: 'turbo',
        title: 'Sports cars with a turbo that spools',
        what: 'Four of them, in the Garage and now and then in the traffic. The quickest goes past 300 km/h.',
        how: 'Each has an engine, gears and springs of its own: the revs climb and drop at every change, the body squats and rolls, and a big turbo takes a moment to come on. At speed a slow frame would be a five-metre jump, so the drive is cut into short steps and never skips over a wall.',
        try: 'Pick one in the Garage (G), E to get in, then hold N.',
        from: 'sportsCars.ts, carDrive.ts, turbo.ts',
      },
      {
        id: 'carjack',
        title: 'Any car on the road is yours',
        what: 'Walk up to a car, press E, and the driver is hauled out and sent tumbling.',
        how: 'The car stays one of the traffic the whole time; the traffic just stops driving it and your ride’s physics does, copied over each frame. Bigger ones turn wider (a bus most of all). The rest still signal, brake for bends, queue behind you and honk.',
        try: 'Stand in front of a car until it stops, then E.',
        from: 'carjack.ts, trafficSim.ts',
      },
      {
        id: 'crash',
        title: 'Crashes with consequences',
        what: 'Hit a wall head on and you’re thrown, tumbling, and have to get back up. Trees topple and burst.',
        how: 'A trunk snaps near the ground and the tree falls the way you hit it, slowly, then quicker, and breaks into flat-shaded shards where it lands. A lamp post’s lantern smashes on the ground. The Fence splinters to show its old coats of paint. All of it is put back after a while.',
        try: 'Ride flat out into a tree (sorry, tree).',
        from: 'thrown.ts, Shatter.tsx',
      },
      {
        id: 'buggy',
        title: 'The real Sweepstakes course',
        what: 'A buggy with no engine: five pushers run you up the hills, and gravity does the rest.',
        how: 'The course follows the map’s own roads: Hills 1 and 2, the freeroll down Schenley Drive, the Chute, then Hills 3 to 5. Each pusher waits at the foot of a hill, runs before you arrive and takes the bar as you pass. You race a ghost of your best run.',
        try: 'Press Buggy race.',
        from: 'trialState.ts, pushers.ts',
      },
    ],
  },
  {
    id: 'games',
    title: 'Games',
    entries: [
      {
        id: 'topple',
        title: 'Tartan Topple runs a real physics engine',
        what: 'A 100 m sprint where you work the runner’s thighs and knees yourself, four keys in all.',
        how: 'A rigid-body engine (planck, a port of Box2D) stepped coarsely, with few solver passes, the way old Flash ragdoll games ran: joints a little soft, limbs that sag and bounce. Let go of a key and the joint’s motor brakes.',
        try: 'A and S swing the thighs, K and L bend the knees.',
        go: '__topple',
        from: 'topple.ts',
      },
      {
        id: 'chess',
        title: 'Chess on the stone table',
        what: 'An engine that plays like Andy, on a board where captures come ten different ways.',
        how: 'The engine thinks in a Web Worker. Each new position is worked back to the move that made it, and the move to a timeline: the piece up, over the others and down. What it takes is knocked off, slid away, stomped, shattered, toppled, launched, spun, sunk, crumbled or pogoed on, in turn.',
        try: 'Sit down (C by the table) and take something.',
        go: '__chess',
        from: 'chessPlay.ts',
      },
      {
        id: 'hoops',
        title: '2-on-2 with dunk packages and replays',
        what: 'Flying dunks, alley-oops, shoves, and a slow-motion replay when one is worth seeing again.',
        how: 'The ball is a real one: it rattles round the rim and off the backboard. Every dunk runs on one clock, from the gather to the hands leaving the rim. The game tapes its last few seconds as a handful of numbers per player and plays them back eased, from a new camera, then carries on from the frame it cut in at.',
        try: 'B by a hoop, then drive at the rim.',
        go: '__hoops',
        from: 'hoopsGame.ts, dunks.ts, replay.ts',
      },
      {
        id: 'dunk',
        title: 'A slam dunk contest, and fifty dunks',
        what: 'The NBA’s rules, five judges, a full house, and an SUV to jump over. Eastbays, underboths, the scorpion, a 720.',
        how: 'A dunk is written down as the ball’s way round the body and whose hand has it. The arms are bent to go with it, so between the legs is between the legs, and tests check that the ball goes round you and not through. The whole attempt is worked out from its clock, so a replay is the same sum asked again from another camera.',
        try: 'C by a hoop.',
        go: '__dunk',
        from: 'dunkMoves.ts, dunkRig.ts, contest.ts, DunkHall.tsx',
      },
      {
        id: 'penalty',
        title: 'A shootout in a full stadium',
        what: 'Five penalties each, then sudden death, filmed like a cup final: timed finishes, chips, celebrations and slow-motion replays.',
        how: 'The fans are one figure drawn thousands of times, moved in the vertex shader by a few numbers for the crowd’s mood. Their noise goes by the same numbers: real football crowds, from the free games Eat the Whistle and Tux Football (GPL). A save is worked out from the hips.',
        try: 'Go to the soccer pitch and take the shootout.',
        go: '__penalty',
        from: 'penalty.ts, PenaltyStadium.tsx, crowdNoise.ts',
      },
      {
        id: 'friend',
        title: 'Got next: playing whoever’s on campus',
        what: 'Basketball, volleyball, tennis, spikeball, penalties and chess with the other people walking about, the computer in any empty place.',
        how: 'Your page says what your own player does; everyone else’s has it happen a moment later. A ball’s flight can be worked out exactly, so it’s the same on every page. Whose rebound was it? One page settles it. A ball on its way to somebody is slowed in the air by just as long as the answer to it takes to come back.',
        try: 'N by any of their courts, and wait for someone.',
        from: 'gotNext.ts, together.ts, hoopsNet.ts, volleyNet.ts, tennisNet.ts, spikeNet.ts, chessNet.ts, duel.ts',
      },
      {
        id: 'ghosts',
        title: 'Ghosts of everyone else here',
        what: 'The other people here now, doing just what they’re doing on their own screens: every trick, dunk, crash and car.',
        how: 'Your page doesn’t say what you’re doing; it says how you came out: every joint of you, in about ninety bytes, a dozen times a second and more as you strike or throw. Theirs draws a smooth line through those by your clock, not by when they arrived, a fifth of a second behind.',
        try: 'Enter, when it says someone else is here.',
        from: 'pose.ts, yourself.ts, ghostRide.ts, Visitors.tsx, chat.ts',
      },
      {
        id: 'kick',
        title: 'Field goals in a crosswind',
        what: 'From a chip shot to 65 yards, with a wind that’s different every kick.',
        how: 'The ball flies end over end with drag and the crosswind. It’s good between the uprights and over the bar; clip either and it doinks, in or out.',
        try: 'K on a gridiron.',
        go: '__kick',
        from: 'kicking.ts',
      },
    ],
  },
  {
    id: 'world',
    title: 'The world',
    entries: [
      {
        id: 'sky',
        title: 'Tonight’s actual sky',
        what: 'The stars over campus are the real ones, where they are over Pittsburgh right now.',
        how: 'The bright stars sit at their catalogue positions (J2000) and the whole dome turns each frame by Pittsburgh’s sidereal time. The Moon shows its real phase. Today’s near-Earth asteroids come from NASA’s feed and are placed from their orbits, parallax included.',
        try: 'Settings, Time of day: Night. Then look up.',
        from: 'nightSky.ts, starCatalog.ts, skyAsteroids.ts',
      },
      {
        id: 'crowd',
        title: 'People who notice you',
        what: 'Heads turn as you pass and some wave. Hit one with a snowball and it may come back.',
        how: 'Walkers keep right and pick a way at each junction. They’re solid: they step round each other, stumble if you barge them at a sprint, and jump clear of a ride they see coming. One that’s hit at speed is thrown, lies there a moment, gets up, then runs or shakes a fist.',
        try: 'F throws a snowball.',
        from: 'crowdSim.ts',
      },
      {
        id: 'city',
        title: 'A city nobody modelled',
        what: 'Beyond the hand-built campus, whole cities stand, and no two buildings on a street match.',
        how: 'Each building is worked out from what the map says about it (its outline, its height, its kind, the colour of its roof from the air, where its street runs) and fitted floor by floor so no window is cut at a corner. The cities stream in as 256 m chunks.',
        try: 'Go to… and pick a place beyond the campus.',
        from: 'city.ts, outskirts.ts',
      },
      {
        id: 'aerial',
        title: 'The real place, from the air',
        what: 'Look across campus, or fly over it, and the ground and the roofs are the aerial photograph.',
        how: 'Close to, the hand-drawn ground wins: mown stripes, each roof in its own tiles. As things recede they take on the photograph, and are wholly it by 500 m. Past the streamed chunks, a whole city’s ground is one coarse mesh (a height every 128 m) wearing one picture of the place, out to the haze.',
        try: 'Flyover, or the jetpack straight up.',
        from: 'aerialFar.ts, FarLand.tsx',
      },
      {
        id: 'busk',
        title: 'Buskers you hear from where they stand',
        what: 'Walk towards a busker and the music grows, from the side they’re on.',
        how: 'Each spot plays song previews through Web Audio, turned down with distance and panned to where it comes from. Only the spot you’re near fetches anything.',
        try: 'Follow the music.',
        from: 'buskMusic.ts',
      },
    ],
  },
  {
    id: 'engine',
    title: 'Rendering',
    entries: [
      {
        id: 'ground',
        title: 'Smooth ground from noisy heights',
        what: 'The hills are the real ones, without a fold at every step.',
        how: 'The terrain tiles give a height every 8 m, rounded to a decimetre and noisy. The heights are eased with their neighbours, then a cubic B-spline through them is sampled several times per cell: smooth, never overshooting, and a straight slope stays straight.',
        try: 'Run downhill across a lawn: no bob at every step.',
        from: 'terrain.ts',
      },
      {
        id: 'cull',
        title: 'Only the trees you can see',
        what: 'Every tree on the map is one of a few instanced meshes, and only those in view are drawn.',
        how: 'three.js can only skip a mesh whole. So each kind keeps its instances to one side, and before each render the mesh is refilled with just the ones inside the camera’s view. A second mesh, seen only by the sun’s shadow camera, gets the ones inside the shadow box.',
        try: 'Settings, Show FPS, then spin round.',
        from: 'instanceCull.ts',
      },
      {
        id: 'finish',
        title: 'Two ways to finish a frame',
        what: 'Modern is lit like a game. Classic is one bit, drawn like MacPaint.',
        how: 'Modern: high dynamic range, ambient occlusion in the creases, bloom on the sun and lit windows, tone mapping, then sharpening and the vignette. Classic: every 2 × 2 block becomes black or white by an ordered dither, with ink lines where the depth jumps.',
        try: 'Switch the site’s theme, or move the sliders under Settings, View.',
        from: 'Effects.tsx',
      },
      {
        id: 'photo',
        title: 'A camera that stops the world',
        what: 'Photo mode freezes people, traffic, snowballs and the wind, and the camera comes loose.',
        how: 'Everything that moves reads one clock, which photo mode stops and a dunk slows down, while the camera keeps real time. A look grades the picture, and a link carries the view: where the camera is, which way it looks, the time of day.',
        try: 'P for photo mode.',
        from: 'sim.ts, photo.ts',
      },
    ],
  },
];

export const techEntries = (): TechEntry[] => TECH.flatMap((g) => g.entries);
