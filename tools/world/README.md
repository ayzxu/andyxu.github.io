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
| `places` | Named spots for the Go to… menu: `n`, `lat`, `lon`, and either `look: [lat, lon]` or `shore: true` (stand on the nearest bank, facing the water). Long bridges named "… Bridge" are added by themselves. |

## What the builder decides

- **Land cover** is a 4 m raster: built-up, grass, woods, water, car park. Woods grow their own trees from it at run time.
- **Water** sits at the level the elevation data gives it; the ground under it is dug out a metre, so you wade in up to the waist.
- **Roads** are graded into the hillside: the ground under and beside a road is levelled to its centre line.
- **Bridges** mapped as several ways are joined into one run. Over water, the deck climbs from the ground at each end to a level span 13 m above the water. `bridge:structure=truss` gets steel.
- **Building heights** come from `height`, then `building:levels`, then a default for the kind of building. Nothing is measured from LiDAR, unlike the campus.
- **Left out**: tunnels, pavements mapped beside their road, crossings, driveways and parking aisles, railways.

## Where it plugs into the site

- `src/windows/campus/outskirts.ts` fetches the manifest and chunks (`WORLD_ID` names which world), gives the world its ground past the campus, and makes each chunk's buildings solid and its roads walkable.
- `src/windows/campus/OutskirtsScene.tsx` draws the chunks within the render distance, one meshing step a frame.
- `src/windows/campus/world.ts` has the hooks: `setOuterGround`, `addBuildings`, `addPaths`.

## Not yet

A built world can only be seen as the surroundings of the campus, which shares its origin. Standing a world up on its own (a hometown, with no campus in the middle) needs the campus scene to run without `campus.json`: its venues, crowd, traffic and tour all assume it.
