/**
 * Variants of a two-point route: measures of one route and the choice of routes that really differ.
 * Works on GeoJSON features, so only `routeSegments` knows the ORS codes.
 */
const { featurePreferenceScore } = require("./routeRanking");

const METERS_PER_DEGREE = (6371000 * Math.PI) / 180;

const SAMPLE_METERS = 20;
/** Closer than this it is the same way: the other side of the street or a parallel cycle path. */
const SAME_WAY_METERS = 30;
const MIN_DIFFERENCE_PERCENT = 20;
const MAX_LENGTH_RATIO = 1.4;
/** A road bike does not get a route with more unpaved ways than this (or than its own first route). */
const ROAD_MAX_UNPAVED_PERCENT = 10;
/** A preference moves another route to the front only when it is clearly better. */
const PREFERENCE_LEAD = 10;

const WAY = { STATE_ROAD: 1, ROAD: 2, PATH: 4, TRACK: 5, CYCLEWAY: 6, FOOTWAY: 7, STEPS: 8 };
const PAVED_SURFACES = new Set([1, 3, 4, 14]);
const UNPAVED_SURFACES = new Set([2, 8, 9, 10, 11, 12, 15, 16, 17, 18]);

const fullCoordinates = (feature) =>
  feature?.properties?.cyw_full_coordinates || feature?.geometry?.coordinates || [];

const segmentMeters = ([lng1, lat1], [lng2, lat2]) => {
  const x = (lng2 - lng1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
  return Math.hypot(x, lat2 - lat1) * METERS_PER_DEGREE;
};

/** Every piece of the line with its ORS way type and surface; null when ORS did not send both. */
const routeSegments = (feature) => {
  const coordinates = fullCoordinates(feature);
  const { waytype, surface } = feature?.properties?.extras || {};
  const codes = [waytype, surface].map((extra) => {
    const values = extra?.values;
    if (!Array.isArray(values) || values.at(-1)?.[1] !== coordinates.length - 1) return null;
    const perSegment = new Array(coordinates.length - 1).fill(0);
    for (const [from, to, code] of values) perSegment.fill(code, from, to);
    return perSegment;
  });
  if (!codes[0] || !codes[1]) return null;
  return codes[0].map((way, i) => ({
    way,
    surface: codes[1][i],
    meters: segmentMeters(coordinates[i], coordinates[i + 1]),
  }));
};

const sharePercent = (segments, matches) => {
  let total = 0;
  let matching = 0;
  for (const segment of segments) {
    total += segment.meters;
    if (matches(segment)) matching += segment.meters;
  }
  return total > 0 ? (100 * matching) / total : null;
};

/**
 * ORS marks only highway=cycleway as a cycleway. In Poland many cycle paths are highway=path, which
 * ORS calls a path, so a paved path counts too. Lanes painted on a road are not in the data.
 */
const isBikeRoad = ({ way, surface }) =>
  way === WAY.CYCLEWAY || (way === WAY.PATH && PAVED_SURFACES.has(surface));

const isUnpaved = ({ way, surface }) =>
  UNPAVED_SURFACES.has(surface) || (way === WAY.TRACK && !PAVED_SURFACES.has(surface));

const bikeRoadShare = (feature) => {
  const segments = routeSegments(feature);
  return segments && sharePercent(segments, isBikeRoad);
};

/** Typical ORS speeds: the road profile is much faster on roads and nearly walks on gravel. */
const speedKmh = (segment, roadBike) => {
  if (segment.way === WAY.STEPS) return 2;
  if (segment.way === WAY.FOOTWAY) return 6;
  if (isUnpaved(segment)) return roadBike ? 3 : 13;
  return roadBike && (segment.way === WAY.STATE_ROAD || segment.way === WAY.ROAD) ? 23 : 17;
};

/**
 * Every ORS profile assumes another rider, so their times cannot be compared. The time of a variant
 * is the time of the first route, scaled by how long the same rider needs for both.
 */
const comparableDuration = (first, variant, roadBike) => {
  const cost = (feature) => {
    const { distance } = feature.properties.summary;
    const segments = routeSegments(feature);
    if (!segments) return null;
    const total = segments.reduce((sum, { meters }) => sum + meters, 0);
    const time = segments.reduce((sum, segment) => sum + segment.meters / speedKmh(segment, roadBike), 0);
    return total > 0 ? (distance * time) / total : null;
  };
  const [from, to] = [cost(first), cost(variant)];
  const { distance, duration } = first.properties.summary;
  return duration * (from && to ? to / from : variant.properties.summary.distance / distance);
};

const samplePoints = (feature) => {
  const coordinates = fullCoordinates(feature);
  const lngScale = METERS_PER_DEGREE * Math.cos((coordinates[0][1] * Math.PI) / 180);
  const points = [];
  for (let i = 1; i < coordinates.length; i += 1) {
    const [from, to] = [coordinates[i - 1], coordinates[i]];
    const steps = Math.max(1, Math.ceil(segmentMeters(from, to) / SAMPLE_METERS));
    for (let step = 0; step < steps; step += 1) {
      const t = step / steps;
      points.push([
        (from[0] + (to[0] - from[0]) * t) * lngScale,
        (from[1] + (to[1] - from[1]) * t) * METERS_PER_DEGREE,
        segmentMeters(from, to) / steps,
      ]);
    }
  }
  return points;
};

/** How much of route `a` runs away from route `b`, in percent of its length. */
const awayPercent = (a, b) => {
  const cellOf = (value) => Math.floor(value / SAME_WAY_METERS);
  const cells = new Map();
  for (const point of b) {
    const key = `${cellOf(point[0])},${cellOf(point[1])}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(point);
  }
  const isNear = ([x, y]) => {
    for (let i = -1; i <= 1; i += 1) {
      for (let j = -1; j <= 1; j += 1) {
        const near = cells.get(`${cellOf(x) + i},${cellOf(y) + j}`);
        if (near?.some((point) => Math.hypot(point[0] - x, point[1] - y) <= SAME_WAY_METERS)) return true;
      }
    }
    return false;
  };
  let total = 0;
  let away = 0;
  for (const point of a) {
    total += point[2];
    if (!isNear(point)) away += point[2];
  }
  return total > 0 ? (100 * away) / total : 0;
};

/** The first route and the candidates that differ from every route already kept. */
const pickVariants = (first, candidates, { roadBike = false } = {}) => {
  const unpaved = (feature) => {
    const segments = routeSegments(feature);
    return segments ? sharePercent(segments, isUnpaved) : 0;
  };
  const maxMeters = first.properties.summary.distance * MAX_LENGTH_RATIO;
  const maxUnpaved = roadBike ? Math.max(ROAD_MAX_UNPAVED_PERCENT, unpaved(first)) : 100;
  const kept = [{ feature: first, points: samplePoints(first) }];
  for (const candidate of candidates) {
    if (candidate.properties.summary.distance > maxMeters || unpaved(candidate) > maxUnpaved) continue;
    const points = samplePoints(candidate);
    const differs = kept.every(
      (other) =>
        Math.min(awayPercent(points, other.points), awayPercent(other.points, points)) >= MIN_DIFFERENCE_PERCENT,
    );
    if (!differs) continue;
    const duration = comparableDuration(first, candidate, roadBike);
    const { properties } = candidate;
    kept.push({
      feature: { ...candidate, properties: { ...properties, summary: { ...properties.summary, duration } } },
      points,
    });
  }
  return kept.map(({ feature }) => feature);
};

/** The first route stays selected unless the user's preferences clearly favour another one. */
const orderByPreferences = (features, preferences) => {
  const score = (feature) => featurePreferenceScore(feature, preferences);
  const best = features.reduce((a, b) => (score(b) < score(a) ? b : a));
  if (score(features[0]) - score(best) < PREFERENCE_LEAD) return features;
  return [best, ...features.filter((feature) => feature !== best)];
};

module.exports = { bikeRoadShare, comparableDuration, orderByPreferences, pickVariants };
