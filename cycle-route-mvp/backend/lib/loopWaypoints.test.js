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

const METERS_PER_DEGREE = 111195;
const COS_LAT = Math.cos((49.29 * Math.PI) / 180);
const lineFeature = (coordinates) => ({
  type: "Feature",
  geometry: { type: "LineString", coordinates },
  properties: {},
});

/** How far the route leaves the part of the drawn line that replaced it. */
const furthestFromDrawn = (coordinates, drawn) => {
  const toMeters = ([lng, lat]) => [lng * METERS_PER_DEGREE * COS_LAT, lat * METERS_PER_DEGREE];
  let next = 1;
  return Math.max(
    ...coordinates.map((point) => {
      const [x, y] = toMeters(point);
      const [x1, y1] = toMeters(drawn[next - 1]);
      const [x2, y2] = toMeters(drawn[next]);
      const t = ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2);
      const along = Math.max(0, Math.min(1, t));
      if (point === drawn[next] && next < drawn.length - 1) next += 1;
      return Math.hypot(x - x1 - along * (x2 - x1), y - y1 - along * (y2 - y1));
    }),
  );
};

test("the drawn line stays on the street and still has far fewer points", () => {
  // A street that bends 12 m to each side every 80 m, with a point every 4 m. It is long enough
  // to be simplified in several pieces, so this also checks the places where they meet.
  const coordinates = Array.from({ length: 2300 }, (_, i) => [
    19.95 + (i * 4) / (METERS_PER_DEGREE * COS_LAT),
    49.29 + (12 * Math.sin((i * 4 * Math.PI) / 80)) / METERS_PER_DEGREE,
    830,
  ]);
  const drawn = withDisplaySimplifiedGeometry(lineFeature(coordinates)).geometry.coordinates;

  const furthest = furthestFromDrawn(coordinates, drawn);
  assert.ok(furthest <= 2.1, `the line leaves the street by ${furthest.toFixed(1)} m`);
  assert.ok(drawn.length < coordinates.length / 2);
  assert.equal(drawn[0], coordinates[0]);
  assert.equal(drawn.at(-1), coordinates.at(-1));
});

test("a straight road split into pieces keeps only the places where they meet", () => {
  const coordinates = Array.from({ length: 8500 }, (_, i) => [19.95 + i * 0.0003, 49.29]);
  const drawn = withDisplaySimplifiedGeometry(lineFeature(coordinates)).geometry.coordinates;
  assert.ok(drawn.length <= 20, `${drawn.length} points`);
});

test("a route with 20 thousand points that all have to stay does not block the server", () => {
  const coordinates = Array.from({ length: 20000 }, (_, i) => [
    19.95 + (i % 2 === 0 ? -0.000055 : 0.000055),
    49.3 + (i / 19999) * 2.075,
  ]);
  const started = performance.now();
  const drawn = withDisplaySimplifiedGeometry(lineFeature(coordinates)).geometry.coordinates;
  // About 30 ms on a laptop; the limit leaves room for a slow machine.
  assert.ok(performance.now() - started < 1000);
  assert.equal(drawn.length, coordinates.length);
});
