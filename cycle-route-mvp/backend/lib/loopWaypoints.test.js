const test = require("node:test");
const assert = require("node:assert/strict");
const {
  LOOP_MAX_KM,
  ORS_ROUND_TRIP_MAX_KM,
  buildEllipseLoopCoordinates,
  waypointCountForDistanceKm,
} = require("./loopWaypoints");
const {
  douglasPeucker,
  withDisplaySimplifiedGeometry,
} = require("./geoSimplify");

test("ellipse loop is closed and has expected waypoint budget", () => {
  const start = { lat: 50.06, lng: 19.94 };
  const coords = buildEllipseLoopCoordinates(start, {
    lengthMeters: 150000,
    bearingDeg: 40,
    waypointCount: 6,
  });
  assert.ok(coords.length >= 7);
  assert.deepEqual(coords[0], [start.lng, start.lat]);
  assert.deepEqual(coords[coords.length - 1], [start.lng, start.lat]);
  assert.equal(LOOP_MAX_KM, 200);
  assert.equal(ORS_ROUND_TRIP_MAX_KM, 100);
  assert.equal(waypointCountForDistanceKm(150), 7);
});

test("douglasPeucker reduces dense nearly-collinear points", () => {
  const points = [];
  for (let i = 0; i <= 40; i += 1) {
    points.push([19.9 + i * 0.0001, 50.0 + i * 0.00001]);
  }
  const simplified = douglasPeucker(points, 20);
  assert.ok(simplified.length < points.length);
  assert.deepEqual(simplified[0], points[0]);
  assert.deepEqual(simplified[simplified.length - 1], points[points.length - 1]);
});

test("withDisplaySimplifiedGeometry keeps full coords for navigation", () => {
  const coordinates = Array.from({ length: 40 }, (_, i) => [
    19.9 + i * 0.001,
    50 + i * 0.0002,
    200 + i,
  ]);
  const feature = {
    type: "Feature",
    geometry: { type: "LineString", coordinates },
    properties: { summary: { distance: 10000 } },
  };
  const next = withDisplaySimplifiedGeometry(feature, { toleranceMeters: 25 });
  assert.equal(next.properties.cyw_simplified, true);
  assert.equal(next.properties.cyw_full_coordinates.length, 40);
  assert.ok(next.geometry.coordinates.length < 40);
});

test("the drawn line stays on the street and still has far fewer points", () => {
  const metersPerDegree = 111195;
  const cosLat = Math.cos((49.29 * Math.PI) / 180);
  // A street that bends 12 m to each side every 80 m, with a point every 4 m.
  const coordinates = Array.from({ length: 300 }, (_, i) => [
    19.95 + (i * 4) / (metersPerDegree * cosLat),
    49.29 + (12 * Math.sin((i * 4 * Math.PI) / 80)) / metersPerDegree,
    830,
  ]);
  const drawn = withDisplaySimplifiedGeometry({
    type: "Feature",
    geometry: { type: "LineString", coordinates },
    properties: {},
  }).geometry.coordinates;

  const toMeters = ([lng, lat]) => [lng * metersPerDegree * cosLat, lat * metersPerDegree];
  const distanceToLine = (point) => {
    const [x, y] = toMeters(point);
    return Math.min(
      ...drawn.slice(1).map((end, i) => {
        const [x1, y1] = toMeters(drawn[i]);
        const [x2, y2] = toMeters(end);
        const t = ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2);
        const along = Math.max(0, Math.min(1, t));
        return Math.hypot(x - x1 - along * (x2 - x1), y - y1 - along * (y2 - y1));
      }),
    );
  };
  const furthest = Math.max(...coordinates.map(distanceToLine));
  assert.ok(furthest <= 2.1, `the line leaves the street by ${furthest.toFixed(1)} m`);
  assert.ok(drawn.length < coordinates.length / 2);
});
