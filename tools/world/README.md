# tools/world: the world engine's builder

Turns any patch of the map into a world the campus engine can stream: ground, water, buildings, roads, bridges and trees, cut into 256 m chunks that load as you get near them and unload behind you.

The 3D campus is one hand-finished map (`src/data/campus.json`, built by `tools/campus`). Everything beyond it comes from here. Today that is Oakland, Schenley Park and the Monongahela with the Hot Metal Bridge (`locations/pittsburgh.json`).

## Build a location

1. Describe it in `locations/<id>.json` (`id`: a–z, 0–9, `-`):

   ```json
   {
     "id": "example",
     "name": "Example: the Madison isthmus, between two lakes",
     "bbox": { "south": 43.068, "west": -89.395, "north": 43.082, "east": -89.375 },
     "places": [{ "n": "Lake Mendota shore", "lat": 43.0785, "lon": -89.386, "shore": true }]
   }
   ```

2. Download its inputs (OpenStreetMap through the Overpass API, and elevation from the AWS Terrain Tiles) into `tools/world/cache/<id>`, which is gitignored:

   ```sh
   node tools/world/fetch-world.mjs example
   ```

3. Build `public/worlds/<id>/`:

   ```sh
   node tools/world/build-world.mjs example
   ```

Both need only Node. Rebuilding is deterministic for the same cache; `--force` on the fetch downloads again.

## Location options

| Field | Meaning |
| --- | --- |
| `bbox` | The region, in degrees. Required. |
| `origin` | Where x = 0, z = 0 is. Defaults to the middle of `bbox`. Two worlds that share an origin line up. |
| `exclude` | A rectangle to leave out, because another map already covers it (the campus). |
| `base` | The elevation, in metres above sea level, that y = 0 stands for. Defaults to the lowest ground. |
| `terrainZoom` | Zoom of the elevation tiles: 14 (default, about 7 m a pixel) or 15. |
| `cell` | Spacing of the ground grid in metres. Default 16. |
| `yards` | `true`: treat `landuse=residential` as lawn, for suburbs where the house lots are green. |
| `scatterTrees` | Where the map marks no trees: how many 4 m cells of lawn there are to a tree in a park (house lots get three times as many). They keep off buildings, roads and pitches. |
| `autoPlaces` | `{ "first": "<name>", "max": 8 }`: add named schools, parks and libraries to the Go to… menu, the biggest first. |
| `imagery` | `"naip"`: fetch an aerial photo of each chunk (USDA NAIP through the USGS, public domain, United States only) and wear it on the ground and the roofs. Trees are then planted where the photo shows crowns, instead of scattered. About 45 KB a chunk. |
| `houses` | `true`: small, nearly rectangular buildings of no stated kind become stucco houses under hipped roofs. |
| `places` | Named spots for the Go to… menu: `n`, `lat`, `lon`, and either `look: [lat, lon]` or `shore: true` (stand on the nearest bank, facing the water). Long bridges named "… Bridge" are added by themselves. |

## What the builder decides

- **Land cover** is a 4 m raster: built-up, grass, woods, water, car park. Woods grow their own trees from it at run time.
- **Water** sits at the level the elevation data gives it; the ground under it is dug out a metre, so you wade in up to the waist.
- **Roads** are graded into the hillside: the ground under and beside a road is levelled to its centre line.
- **Bridges** mapped as several ways are joined into one run. Over water, the deck climbs from the ground at each end to a level span 13 m above the water. `bridge:structure=truss` gets steel.
- **Building heights** come from `height`, then `building:levels`, then a default for the kind of building. Nothing is measured from LiDAR, unlike the campus.
- **Aerial photos** are used only in the modern look; the 1-bit look keeps flat greys. Up close a photo is half a metre a pixel, so the ground adds a grain of its own near the eye.
- **Left out**: tunnels, pavements mapped beside their road, crossings, driveways and parking aisles, railways.

## Where it plugs into the site

- `src/windows/campus/outskirts.ts` fetches the manifest and chunks (`WORLD_ID` names which world), gives the world its ground past the campus, and makes each chunk's buildings solid and its roads walkable.
- `src/windows/campus/OutskirtsScene.tsx` draws the chunks within the render distance, one meshing step a frame.
- `src/windows/campus/world.ts` has the hooks: `setOuterGround`, `addBuildings`, `addPaths`.

## Adding a world to the site

1. Build it (above) and commit `public/worlds/<id>`.
2. List it in `WORLDS` in `src/windows/campus/outskirts.ts` with where to set it down. Every world shares the campus's one frame of metres, so a world that isn't round the campus is moved well clear of it, by whole chunks (multiples of 256 m) and further than the haze reaches. `lynbrook` sits 4,352 m east and 4,352 m north, which also keeps it inside the ±6,000 m the online room carries.
3. It appears in the Go to… menu under its `menu` heading, and `…/cmu/?world=<id>` opens straight onto its first place.

## Not yet

A world away from the campus is an island in the campus's own scene: you get there by Go to… or a link, with the same runner, rides, jetpack, photo mode and flyover, but it has no people or traffic, and the season and weather are the campus's. The window is still titled Carnegie Mellon. A viewer with no campus in it at all needs the campus scene to run without `campus.json`.
