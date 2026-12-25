# tools/world: the world engine's builder

Turns any patch of the map, up to a whole city, into a world the campus engine can stream: ground, water, buildings, roads, bridges and trees, cut into 256 m chunks that load as you get near them and are let go behind you.

The 3D campus is one hand-finished map (`src/data/campus.json`, built by `tools/campus`). Everything beyond it comes from here: today all of Pittsburgh round the campus, San Jose, and San Francisco.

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

4. Draw its map, for the map window (M): all of it, small. This reads the built chunks and writes `map.png` and `map.json` beside the manifest; without them the map shows the city from the air. Run it again whenever the world's built again.

   ```sh
   node tools/world/build-map.mjs ../world-data/example
   ```

5. Refresh the few chunks the tests keep in this repo, if a world they use changed:

   ```sh
   node tools/world/make-fixtures.mjs [<data dir> [<id>]]
   ```

Everything needs only Node, but for a measured city (below), which needs Python to fetch. A build is deterministic for the same cache.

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
| `lidar`, `dem`, `ustopo` | What a measured city is fetched from (below). |
| `cell`, `coarse` | Metres between a chunk's heights (16), and between those the manifest carries for the whole region (128). San Francisco's hills want 8 and 64. |
| `sea` | The sea's level, for a place on one: its water is all at that height, and the engine draws it with waves. |
| `widths` | Road widths in metres, by kind of road or by a road's own name. The rest are fitted to the room between the buildings either side, and a one-way street that winds down its block is one car wide. |
| `steel` | Names of bridges with nothing drawn under the deck, because the engine hangs them from its own towers. |
| `whole` | Names of buildings to keep as one outline, whatever parts the map has them in. |
| `icons` | Names of the buildings the engine makes by hand (`bayIcons.ts`): their outline, ground and height go in the manifest, to be seen from anywhere. |
| `quarters` | `{ "s": "<letter>", "ring": [[x, z], …] }`: which part of town a building is in, for the engine to dress it by. |
| `skyline` | Buildings at least this tall (m) are listed in `skyline.json`, for the far view. The rest go in as plain boxes (`town.bin`), and the trees in `woods.bin`. |
| `horizon` | `{ "reach": <km>, "zoom", "cell" }`: the land for this far round, coarsely, for the hills past the edge. |
| `bridgePlaces` | How many long bridges are added to Go to… by themselves (4). |

## What the builder decides

- **Ground** is a 16 m grid, stored a chunk at a time with one ring beyond each side, so neighbours agree along their shared edge. The manifest carries the whole region at 128 m for wherever no chunk has arrived.
- **Land cover** is a 4 m raster: built-up, grass, woods, water, car park, tree crowns.
- **Water** sits at the level the elevation data gives it; the ground under it is dug out a metre, so you wade in up to the waist.
- **Roads** are graded into the hillside, and cut exactly at chunk edges so each chunk's roads lie on its own ground.
- **Bridges** mapped as several ways are joined into one run and kept whole in one chunk. Over water, the deck climbs from the ground at each end to a level span 13 m above the water. `bridge:structure=truss` gets steel.
- **Building heights** come from `height`, then `building:levels`, then a default for the kind of building. A measured city (below) has its real ones instead.
- **Left out**: tunnels, pavements mapped beside their road, crossings, driveways and parking aisles, railways.

## A measured city

San Francisco is built from what a laser saw, not from guesses: each building's height, the tiers a tower steps up in, whether a roof is pitched and which way, every bridge's deck, and each tree's height and spread (`measure.mjs`). Everything comes from open buckets, so nothing leans on a shared query service. In a Python environment with `numpy laspy lazrs requests rasterio pyarrow shapely pikepdf pillow pyproj`:

```sh
node tools/world/fetch-world.mjs sanfrancisco --no-osm   # terrain round about, for the horizon
python3 tools/world/fetch-overture.py sanfrancisco       # the map, with the sea, building parts and piers
python3 tools/world/fetch-dem.py sanfrancisco            # bare ground at a metre
python3 tools/world/fetch-lidar.py sanfrancisco          # the surface, a metre a cell
python3 -I tools/world/fetch-ustopo.py sanfrancisco      # the ground from the air, at 1.5 m a pixel
node --max-old-space-size=8192 tools/world/build-world.mjs sanfrancisco
```

`fetch-ustopo.py` stands in for `fetch-aerial.mjs` where the USGS's imagery service can't be reached. The service's own photographs are sharper (about 0.6 m), and go in the same place.

**Shops** are the real ones. `fetch-overture.py` also writes `shops.json`: places open to the public at a street address, by name, out of Overture's places (closed ones, company registers and anything that might be somebody working from home are left out). The builder puts each on the street wall nearest it, and a chunk's building lists them as `z`: `[x, z, kind, name]`, the kinds numbered as in `KINDS` there and `SHOP_KINDS` in `bayShops.ts`. The engine letters each name over its own windows; where nobody's known to be, there's glass and no sign. Homes are never marked.

The engine's half is in the `bay*.ts` files: houses and towers (`bayCity`), landmarks (`bayIcons`, `bayBridges`, `baySights`), shops (`bayShops`), streets, the far view (`bayFar`), the sea (`baySea`), fog and light (`bayAir`), and the people, boats and cable cars (`bayLife`). They run for a world marked `bay` in `WORLDS`.

## Where it plugs into the site

- `src/windows/campus/outskirts.ts` lists the worlds (`WORLDS`) and where each is set down, fetches manifests and chunks, gives the world its ground past the campus, and files each chunk's buildings and roads into the world while it's in.
- `src/windows/campus/OutskirtsScene.tsx` draws the chunks within the render distance, one meshing step a frame, each in a group at its own corner.
- `src/windows/campus/world.ts` has the hooks: `setOuterGround`, `addBuildings`, `removeBuildings`, `addPaths`, `removePaths`.

Every world shares the campus's one frame of metres, so a world that isn't round the campus is moved well clear of it by whole chunks. San Jose sits 16,384 m east, and San Francisco 32,768 m west. A world appears in the Go to… menu under its `menu` heading, and `/cmu/?world=<id>` opens straight onto its spawn.

For work on this machine, `public/world-data` is a link (gitignored) to the checkout of `world-data`.

## Not yet

A world away from the campus is a place in the campus's own scene: you get there by Go to… or a link, with the same runner, rides, jetpack, photo mode and flyover, and the campus's own people (`cityCrowd.ts`) and traffic (`cityTraffic.ts`) brought along. The window is still titled Carnegie Mellon. A viewer with no campus in it at all needs the campus scene to run without `campus.json`.

## What each building is

The builder gives every building a kind (`k`: home, flats, shop, office, works, school, civic, parking, minor), from its tags; where the map says only `building=yes`, from what the land round it is for (`landuse`, a school's grounds) and its size. The engine (`src/windows/campus/city.ts`) draws each kind its own way. `s` is kept for older engines.

Where the map gives no height, a kind's default is used: the location's own (`heights` in its JSON, since a Californian school is one storey and a Pittsburgh one three), else the builder's. A home whose outline mostly fills the rectangle round it gets a pitched roof.

## Things on the ground

Each chunk also lists (`f`) the pitches (with their sport), running tracks, pools, playgrounds, sand, parks and car parks that reach into it. The engine paints them on the ground (`cityGround.ts`) and furnishes them (`cityProps.ts`).

Stadiums the map gives only as an outline, schools' grounds and fountains are listed too, the first two with their names (`n`): the engine builds a few well-known ones its own way (`cityLandmarks.ts`).

## The ground from the air

`node tools/world/fetch-aerial.mjs <id>` fetches aerial photography (USDA NAIP and USGS orthoimagery, by way of the USGS's imagery base map; public domain, with the credit the USGS asks for, "Map services and data available from U.S. Geological Survey, National Geospatial Program", in the data repo's README) a metre a pixel, in tiles of 2 × 2 chunks, into the cache. The builder copies those tiles into the world as they came (`aerial/<I>_<J>.jpg`), so building again doesn't change them, and writes `overview.png`: the whole world in one picture, 8 m a pixel.

The engine draws the ground of each chunk from its tile (with the painted ground showing through underfoot), lets its streets give way to the photograph with distance as the ground does, lays low flat roofs' own photographs on them, draws the tiles alone out to 2.3 km, and the overview over the coarse ground beyond that. `node tools/campus/fetch-aerial.mjs` fetches the campus's own photograph into `public/campus-aerial.jpg`.
