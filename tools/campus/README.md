# tools/campus

Data tools that build `src/data/campus.json` (`fetch-campus.mjs`, `build-campus.mjs`, the `.py` passes), plus a small harness for checking the 3D campus in headless Chromium.

## People

`people.py` builds the campus's people from MakeHuman's CC0 assets: `public/campus/people.bin.gz` (every outfit's meshes at three levels of detail) and `public/campus/people.webp` (their texture atlas). Its docstring lists what it needs. As its last step it runs `people-pack.mjs`, so it needs Node and the site's `node_modules` too (`npm ci`).

`people-pack.mjs` makes the meshes file smaller without losing anything. The campus's loading screen waits for this file, because the player's own body is in it.

```sh
node tools/campus/people-pack.mjs                     # pack public/campus/people.bin.gz in place
node tools/campus/people-pack.mjs --unpack > raw.bin  # the file as people.py wrote it, ungzipped
```

- **What it codes.** Positions, normals and texture coordinates go through meshoptimizer's vertex codec, and the triangles through its index codec. The same array of every figure is stored side by side. Gzipped, the file goes from 2.0 MB to 1.3 MB.
- **What it leaves alone.** Joints, weights, parts and the heavier morph are kept as they are, because the codec made them bigger.
- **Order.** Nothing is reordered: `humans.ts` relies on the order people.py wrote. The index codec can start a triangle at a different corner; two bits per triangle record how to turn it back.
- **Checks.** Before writing, the packer reads everything back with the decoder the site uses (three's copy of meshoptimizer's). Every array must match people.py's byte for byte.
- **Digests.** It writes each array's digest to `src/windows/campus/tests/fixtures/people.json`. `peopleFile.test.ts` checks that the site reads the shipped file back to those same arrays.
- **Old pages.** The packed header keeps people.py's header, but each figure's arrays sit under `packed` instead of `lods`. A page built before packing finds no `lods`, so it keeps its simple figures instead of misreading the file.
- **Reading it back.** `--unpack` reproduces people.py's file: the same arrays at the same offsets. `people.py --lighter` reads the full figures back this way.

## Harness

Both scripts drive the real page, so start the dev server first:

```sh
npx vite --port 5173
```

They need Playwright with Chromium (it isn't a dependency of the site): `npm i -g playwright && npx playwright install chromium`, or any copy Node can resolve. Chromium runs WebGL on SwiftShader, at a few frames a second, so the scripts move the player by setting its state, not by holding keys.

`page.mjs` is the shared setup: it seeds the campus settings in localStorage, stubs pointer lock and adds two helpers to `window`:

- `__mod(name)` imports the live `src/windows/campus/<name>.ts`, the same module instance the scene uses.
- `__player()` returns the scene's `PlayerState`, found in React's fibers.

### `shoot.mjs`: screenshots

```sh
node tools/campus/shoot.mjs views.json --out shots --season summer --time afternoon --sheet
```

`views.json` is a list of `[name, x, z, targetX, targetHeight, targetZ, lift]`. The player stands at `(x, z)` and looks at the target, which is `targetHeight` metres above the ground there. `lift` is optional and raises the camera for an aerial view. Each view is saved as `<out>/<name>.png`. `--sheet` also makes a contact sheet, `<out>/sheet.png`, which needs Python with Pillow. Other options are `--size 1280x800` and `--url`.

```json
[
  ["gesling-goalpost", 280, 21, 268.3, 4, 17.0, 0],
  ["gesling-air", 213.8, -130, 213.8, 0, 1.4, 70]
]
```

The season setting "today" shows winter in December, so pass `--season` for summer shots.

### `race.mjs`: buggy race autopilot

```sh
node tools/campus/race.mjs [chuteLimit=12] [--runs 3] [--log]
```

This script runs the buggy time trial inside the page with the real physics, course and world, at a fixed 1/60 s step. The autopilot steers at a point ahead on the course (further ahead the faster it goes) and brakes for The Chute down to `chuteLimit` m/s. It prints:

- the finish time
- wall hits (`bump > 0.9` at more than 3 m/s)
- the furthest it strayed from the centreline
- its time in the air
- any sudden loss of speed
- anything it knocked down

With `--log` it also prints a line per section. With `--runs N` it checks that the runs agree: the sim is deterministic, so they must.

While the run's loop is going, the scene's frame loop can't run. Traffic therefore never clears off the closed roads, and pedestrians stay frozen where they were. The script sets the cars and the people aside for the run and puts them back afterwards. Before that was done, a car left on Frew Street made the result depend on when the run started.

At a chute limit of 12 m/s it finished in 2:09.77 with no wall hits; at 16 m/s it finished in 2:05.90.
