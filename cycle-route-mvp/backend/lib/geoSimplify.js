/**
 * Douglas–Peucker simplification for GeoJSON line coordinates [lng, lat, ele?].
 * Keeps elevation when present. Tolerance in meters (approx via degree scale).
 */

const METERS_PER_DEGREE = (6371000 * Math.PI) / 180;

/**
 * The line is simplified in pieces of this many points. The work grows with the square of a
 * piece in the worst case, so without the limit one dense route would block the server.
 */
const PIECE_POINTS = 500;

const metersPerLngDegree = (lat) => METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);

/** The point farthest from the straight line between two others, on a locally flat map. */
const findFarthest = (points, first, last) => {
  const [lng, lat] = points[first];
  // The larger scale of the two ends: the distance may come out too long, never too short.
  const lngScale = Math.max(metersPerLngDegree(lat), metersPerLngDegree(points[last][1]));
  const x1 = (points[last][0] - lng) * lngScale;
  const y1 = (points[last][1] - lat) * METERS_PER_DEGREE;
  const lengthSquared = x1 * x1 + y1 * y1;

  let index = first;
  let maxSquared = 0;
  for (let i = first + 1; i < last; i += 1) {
    const x = (points[i][0] - lng) * lngScale;
    const y = (points[i][1] - lat) * METERS_PER_DEGREE;
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, (x * x1 + y * y1) / lengthSquared));
    const squared = (x - t * x1) ** 2 + (y - t * y1) ** 2;
    if (squared > maxSquared) {
      index = i;
      maxSquared = squared;
    }
  }
  return { index, distance: Math.sqrt(maxSquared) };
};

const douglasPeucker = (points, toleranceMeters) => {
  if (!Array.isArray(points) || points.length <= 2) return points || [];

  const end = points.length - 1;
  const kept = new Uint8Array(points.length);
  kept[end] = 1;
  for (let start = 0; start < end; start += PIECE_POINTS) {
    kept[start] = 1;
    const pending = [[start, Math.min(start + PIECE_POINTS, end)]];
    while (pending.length > 0) {
      const [first, last] = pending.pop();
      const { index, distance } = findFarthest(points, first, last);
      if (distance > toleranceMeters) {
        kept[index] = 1;
        pending.push([first, index], [index, last]);
      }
    }
  }
  return points.filter((_, i) => kept[i] === 1);
};

/**
 * How far the drawn line may leave the road. Two meters stay inside a street even at the
 * closest zoom; a 230 km loop then has 2.7 thousand points instead of 8.5 thousand.
 */
const DISPLAY_TOLERANCE_METERS = 2;

/**
 * Attach full coordinates for nav/GPX and replace geometry with a simplified line for maps.
 */
const withDisplaySimplifiedGeometry = (feature, { toleranceMeters = DISPLAY_TOLERANCE_METERS } = {}) => {
  if (!feature?.geometry || feature.geometry.type !== "LineString") {
    return feature;
  }
  const full = feature.geometry.coordinates;
  if (!Array.isArray(full) || full.length < 8) return feature;

  const simplified = douglasPeucker(full, toleranceMeters);
  if (simplified.length < 2 || simplified.length >= full.length) {
    return feature;
  }

  return {
    ...feature,
    geometry: {
      ...feature.geometry,
      coordinates: simplified,
    },
    properties: {
      ...(feature.properties || {}),
      cyw_full_coordinates: full,
      cyw_simplified: true,
      cyw_full_point_count: full.length,
      cyw_display_point_count: simplified.length,
    },
  };
};

module.exports = {
  douglasPeucker,
  withDisplaySimplifiedGeometry,
};
