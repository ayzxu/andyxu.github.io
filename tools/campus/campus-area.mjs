/* campus-area — the patch of Pittsburgh the campus world covers, and the
   local metric frame everything is projected into. Shared by the fetch and
   build scripts. */

/** Carnegie Mellon's campus plus its edges: Schenley Park's ravine to the
    south and west, Fifth Avenue to the north, and Pitt's Cathedral of
    Learning and Heinz Chapel, which fill the western skyline from campus */
export const BBOX = { south: 40.4378, west: -79.9562, north: 40.4497, east: -79.9358 };

/** The origin of the local frame: the middle of the Cut */
export const ORIGIN = { lat: 40.4432, lon: -79.9428 };

export const TERRAIN_ZOOM = 15;

const M_PER_DEG_LAT = 110_540;
const M_PER_DEG_LON = 111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

/** Metres east (x) and south (z) of the origin: a right-handed frame with y
    up and -z pointing north, the way Three.js looks down -z */
export function project(lat, lon) {
  return [(lon - ORIGIN.lon) * M_PER_DEG_LON, -(lat - ORIGIN.lat) * M_PER_DEG_LAT];
}

export function unproject(x, z) {
  return [ORIGIN.lat - z / M_PER_DEG_LAT, ORIGIN.lon + x / M_PER_DEG_LON];
}

/* Slippy-map tile maths (Web Mercator) */
export function lonToTileX(lon, z) {
  return ((lon + 180) / 360) * 2 ** z;
}

export function latToTileY(lat, z) {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
}

export function tileRange(z) {
  return {
    x0: Math.floor(lonToTileX(BBOX.west, z)),
    x1: Math.floor(lonToTileX(BBOX.east, z)),
    y0: Math.floor(latToTileY(BBOX.north, z)),
    y1: Math.floor(latToTileY(BBOX.south, z)),
  };
}
