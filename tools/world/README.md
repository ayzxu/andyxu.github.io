# tools/world: the world engine's builder

Turns any patch of the map, up to a whole city, into a world the campus engine can stream: ground, water, buildings, roads, bridges and trees, cut into 256 m chunks that load as you get near them and are let go behind you.

The 3D campus is one hand-finished map (`src/data/campus.json`, built by `tools/campus`). Everything beyond it comes from here: today all of Pittsburgh round the campus, and San Jose.

The built files are too big for this repo (a city is tens of megabytes). They live in a repo of their own, `world-data`, which GitHub Pages serves under the site's address at `/world-data/`.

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

2. Download its inputs into `tools/world/cache/<id>` (gitignored). It can be stopped and run again; it carries on from what it has.

   ```sh
   node tools/world/fetch-world.mjs example
   ```

   That gets elevation (AWS Terrain Tiles), aerial imagery if the location asks for it (USDA NAIP through the USGS), and the map from the Overpass API, a tile at a time.

   For a city, take the map from an OpenStreetMap extract instead (one download from [Geofabrik](https://download.geofabrik.de/) for the state or country), which doesn't depend on a shared query service:

   ```sh
   node tools/world/fetch-world.mjs example --no-osm
   node --max-old-space-size=12000 tools/world/extract-osm.mjs example path/to/region.osm.pbf
   ```

3. Build it, into a checkout of `world-data` beside this repo (or `--out <dir>`):

   ```sh
   node --max-old-space-size=8192 tools/world/build-world.mjs example
   ```

4. Refresh the few chunks the tests keep in this repo, if a world they use changed:

   ```sh
   node tools/world/make-fixtures.mjs
   ```

Everything needs only Node. A build is deterministic for the same cache.

## Location options

| Field | Meaning |
| --- | --- |
| `bbox` | The region, in degrees. Required. |
| `origin` | Where x = 0, z = 0 is. Defaults to the middle of `bbox`. |
| `exclude` | A rectangle to leave out, because another map already covers it (the campus). |
| `base` | The elevation, in metres above sea level, that y = 0 stands for. Defaults to the lowest ground. |
| `terrainZoom` | Zoom of the elevation tiles: 14 (default, about 7 m a pixel) or 15. |
| `imagery` | `"naip"`: use aerial photography (United States only) for colour. Each 4 m cell of ground and each roof gets its real colour, and trees stand where the picture shows crowns. No photo is shipped: a chunk's ground is a 64 × 64 picture in a palette of 64 colours. |
| `yards` | `true`: treat `landuse=residential` as lawn, for suburbs where the house lots are green. |
| `houses` | `{ "style": "stucco" }` (or `"house"` for brick): small, nearly rectangular buildings of no stated kind become houses in that wall, under hipped roofs. |
| `scatterTrees` | Without imagery, where the map marks no trees: how many 4 m cells of lawn there are to a tree. |
| `autoPlaces` | `{ "first": "<name>", "max": 8 }`: add named schools, parks and libraries to the Go to… menu, the biggest first. |
| `places` | Named spots for the Go to… menu: `{ "find": "<name on the map>" }`, or `n`, `lat`, `lon` with `look: [lat, lon]` or `shore: true` (stand on the nearest bank, facing the water). Long bridges named "… Bridge" are added by themselves. |
| `spawn` | The place a link to the world opens on. Defaults to the first. |

## What the builder decides

- **Ground** is a 16 m grid, stored a chunk at a time with one ring beyond each side, so neighbours agree along their shared edge. The manifest carries the whole region at 128 m for wherever no chunk has arrived.
- **Land cover** is a 4 m raster: built-up, grass, woods, water, car park, tree crowns.
- **Water** sits at the level the elevation data gives it; the ground under it is dug out a metre, so you wade in up to the waist.
- **Roads** are graded into the hillside, and cut exactly at chunk edges so each chunk's roads lie on its own ground.
- **Bridges** mapped as several ways are joined into one run and kept whole in one chunk. Over water, the deck climbs from the ground at each end to a level span 13 m above the water. `bridge:structure=truss` gets steel.
- **Building heights** come from `height`, then `building:levels`, then a default for the kind of building. Nothing is measured from LiDAR, unlike the campus.
- **Left out**: tunnels, pavements mapped beside their road, crossings, driveways and parking aisles, railways.

## Where it plugs into the site

- `src/windows/campus/outskirts.ts` lists the worlds (`WORLDS`) and where each is set down, fetches manifests and chunks, gives the world its ground past the campus, and files each chunk's buildings and roads into the world while it's in.
- `src/windows/campus/OutskirtsScene.tsx` draws the chunks within the render distance, one meshing step a frame, each in a group at its own corner.
- `src/windows/campus/world.ts` has the hooks: `setOuterGround`, `addBuildings`, `removeBuildings`, `addPaths`, `removePaths`.

Every world shares the campus's one frame of metres, so a world that isn't round the campus is moved well clear of it by whole chunks. San Jose sits 16,384 m east. A world appears in the Go to… menu under its `menu` heading, and `/cmu/?world=<id>` opens straight onto its spawn.

For work on this machine, `public/world-data` is a link (gitignored) to the checkout of `world-data`.

## Not yet

A world away from the campus is a place in the campus's own scene: you get there by Go to… or a link, with the same runner, rides, jetpack, photo mode and flyover, but it has no people or traffic. The window is still titled Carnegie Mellon. A viewer with no campus in it at all needs the campus scene to run without `campus.json`.

## What each building is

The builder gives every building a kind (`k`: home, flats, shop, office, works, school, civic, parking, minor), from its tags; where the map says only `building=yes`, from what the land round it is for (`landuse`, a school's grounds) and its size. The engine (`src/windows/campus/city.ts`) draws each kind its own way. `s` is kept for older engines.

Where the map gives no height, a kind's default is used: the location's own (`heights` in its JSON, since a Californian school is one storey and a Pittsburgh one three), else the builder's. A home whose outline mostly fills the rectangle round it gets a pitched roof.

## Things on the ground

Each chunk also lists (`f`) the pitches (with their sport), running tracks, pools, playgrounds, sand, parks and car parks that reach into it. The engine paints them on the ground (`cityGround.ts`) and furnishes them (`cityProps.ts`).

Stadiums the map gives only as an outline, schools' grounds and fountains are listed too, the first two with their names (`n`): the engine builds a few well-known ones its own way (`cityLandmarks.ts`).

## The ground from the air

`node tools/world/fetch-aerial.mjs <id>` fetches aerial photography (USDA NAIP and USGS orthoimagery, by way of the USGS's imagery base map; public domain, with the credit the USGS asks for, "Map services and data available from U.S. Geological Survey, National Geospatial Program", in the data repo's README) a metre a pixel, in tiles of 2 × 2 chunks, into the cache. The builder copies those tiles into the world as they came (`aerial/<I>_<J>.jpg`), so building again doesn't change them, and writes `overview.png`: the whole world in one picture, 8 m a pixel.

The engine draws the ground of each chunk from its tile (with the painted ground showing through underfoot), lets its streets give way to the photograph with distance as the ground does, lays low flat roofs' own photographs on them, draws the tiles alone out to 2.3 km, and the overview over the coarse ground beyond that. `node tools/campus/fetch-aerial.mjs` fetches the campus's own photograph into `public/campus-aerial.jpg`.
