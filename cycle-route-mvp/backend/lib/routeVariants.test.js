const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const dotenv = require("dotenv");
const { bikeRoadShare, comparableDuration, orderByPreferences, pickVariants } = require("./routeVariants");

// A line through points about 1 km apart; `ways` and `surfaces` give one ORS code per piece.
const route = (latOffset, { ways, surfaces = ways.map(() => 3), duration = 600, distance } = {}) => {
  const coordinates = [[19.9, 50]];
  for (let i = 1; i < ways.length; i += 1) coordinates.push([19.9 + i * 0.014, 50 + latOffset]);
  coordinates.push([19.9 + ways.length * 0.014, 50]);
  const extra = (codes) => ({
    values: codes.map((code, i) => [i, i + 1, code]),
    summary: codes.map((value) => ({ value, amount: 100 / codes.length })),
  });
  return {
    type: "Feature",
    geometry: { type: "LineString", coordinates },
    properties: {
      summary: { distance: distance ?? ways.length * 1000, duration },
      extras: { waytype: extra(ways), surface: extra(surfaces) },
    },
  };
};

test("a paved path and a cycleway are bike roads, a forest path is not, and no data is no 0%", () => {
  assert.equal(Math.round(bikeRoadShare(route(0, { ways: [6, 4, 4, 2], surfaces: [3, 14, 12, 3] }))), 50);
  assert.equal(bikeRoadShare(route(0, { ways: [2, 2] })), 0);
  const withoutWays = route(0, { ways: [6, 6] });
  delete withoutWays.properties.extras.waytype;
  assert.equal(bikeRoadShare(withoutWays), null);
  // Data that ends elsewhere describes another line.
  const foreign = route(0, { ways: [6, 6] });
  foreign.properties.extras.waytype.values = [[0, 9, 6]];
  assert.equal(bikeRoadShare(foreign), null);
});

test("nearly the same, much longer and (on a road bike) unpaved routes are dropped", () => {
  const first = route(0, { ways: [2, 2, 2, 2] });
  const parallel = route(0.0002, { ways: [6, 6, 6, 6] }); // 22 m away
  const other = route(0.01, { ways: [6, 6, 6, 6] });
  const long = route(-0.01, { ways: [6, 6, 6, 6], distance: 5700 });
  const gravel = route(-0.01, { ways: [5, 5, 5, 5], surfaces: [10, 10, 10, 10] });
  assert.deepEqual(pickVariants(first, [parallel]), [first]);
  assert.deepEqual(pickVariants(first, [long]), [first]);
  assert.equal(pickVariants(first, [other, other]).length, 2);
  assert.equal(pickVariants(first, [other, gravel]).length, 3);
  assert.equal(pickVariants(first, [other, gravel], { roadBike: true }).length, 2);
});

test("variant times are for the rider of the first route", () => {
  const first = route(0, { ways: [6, 6, 6, 6], duration: 800 });
  // The road profile claims 500 s, but the rider of the first route keeps the same speed on asphalt.
  const road = route(0.01, { ways: [2, 2, 2, 2], duration: 500 });
  assert.equal(Math.round(comparableDuration(first, road, false)), 800);
  assert.ok(comparableDuration(first, road, true) < 700);
  assert.equal(pickVariants(first, [road])[1].properties.summary.duration, comparableDuration(first, road, false));
  delete road.properties.extras;
  road.properties.summary.distance = 5000;
  assert.equal(comparableDuration(first, road, false), 1000);
});

test("only a clear lead in the user's preferences changes the first route", () => {
  const [busy, similar, quiet] = [[2, 2, 2, 3], [2, 2, 2, 3], [6, 6, 6, 6]].map((ways) => route(0, { ways }));
  similar.properties.extras.waytype.summary[0].amount -= 5;
  const quietFirst = { avoidMainRoads: true };
  assert.deepEqual(orderByPreferences([busy, quiet], {}), [busy, quiet]);
  assert.deepEqual(orderByPreferences([busy, similar], quietFirst), [busy, similar]);
  assert.deepEqual(orderByPreferences([busy, similar, quiet], quietFirst), [quiet, busy, similar]);
});

test("HTTP: variants reuse the first route, cost at most 3 questions and survive a failed profile", async (t) => {
  t.mock.method(dotenv, "config", () => ({}));
  t.mock.method(console, "warn", () => {});
  process.env.ORS_API_KEY = "test-placeholder";
  delete process.env.SUPABASE_URL;
  const calls = [];
  const failing = new Map();
  t.mock.method(axios, "post", async (url, payload, { timeout }) => {
    const profile = url.match(/directions\/([a-z-]+)\//)[1];
    calls.push({ profile, payload, timeout });
    if (failing.has(profile)) throw failing.get(profile);
    const [offset, way] = { "cycling-regular": [0, 6], "cycling-road": [0.01, 2], "cycling-mountain": [-0.01, 4] }[profile];
    return { data: { type: "FeatureCollection", features: [route(offset, { ways: [way, way, way] })] } };
  });
  const server = require("../server").listen(0, "127.0.0.1");
  t.after(() => { server.close(); server.closeAllConnections(); });
  if (!server.listening) await new Promise((resolve) => server.once("listening", resolve));
  const ask = async (lat, extra) => {
    calls.length = 0;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/route`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ start: { lat, lng: 19.9 }, end: { lat, lng: 19.94 }, rideStyle: "gravel", ...extra }),
    });
    const { features } = await response.json();
    return { status: response.status, profiles: calls.map(({ profile }) => profile), features };
  };
  const shares = ({ features }) => features.map(({ properties }) => Math.round(properties.cyw_bike_share));

  const single = await ask(50, { includeAlternatives: false });
  assert.deepEqual([single.profiles, shares(single)], [["cycling-regular"], [100]]);
  const variants = await ask(50, { includeAlternatives: true });
  assert.deepEqual(variants.profiles, ["cycling-road", "cycling-mountain"]);
  assert.deepEqual(shares(variants), [100, 0, 100]);
  assert.deepEqual(variants.features[0], single.features[0]);
  assert.deepEqual((await ask(50, { includeAlternatives: true })).profiles, []);

  // A road rider keeps the road profile first.
  await ask(50, { includeAlternatives: false, rideStyle: "road" });
  const forRoad = await ask(50, { includeAlternatives: true, rideStyle: "road" });
  assert.deepEqual([forRoad.profiles, shares(forRoad)[0]], [["cycling-regular", "cycling-mountain"], 0]);

  // An error, a limit and a timeout: no retry, the rest is shown, and it is not remembered as complete.
  await ask(51, { includeAlternatives: false });
  failing.set("cycling-mountain", Object.assign(new Error("boom"), { response: { status: 500 } }));
  assert.equal((await ask(51, { includeAlternatives: true })).features.length, 2);
  failing.set("cycling-road", Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }));
  const alone = await ask(51, { includeAlternatives: true });
  assert.deepEqual([alone.status, alone.profiles.length, alone.features.length], [200, 2, 1]);
  assert.ok(calls.every(({ timeout }) => timeout === 15000));
  failing.clear();
  assert.equal((await ask(51, { includeAlternatives: true })).features.length, 3);

  // Points on the way: one question, no variants.
  const via = await ask(52, {
    includeAlternatives: true,
    waypoints: [{ lat: 52, lng: 19.9 }, { lat: 52, lng: 19.92 }, { lat: 52, lng: 19.94 }],
  });
  assert.deepEqual([via.profiles, via.features.length], [["cycling-regular"], 1]);
  assert.deepEqual(calls[0].payload.extra_info, ["surface", "steepness"]);
});
