/**
 * Builds data/places.tsv.gz: Polish places, squares and landmarks for address suggestions.
 * Source: OpenStreetMap through the Overpass API, © OpenStreetMap contributors, ODbL 1.0.
 *
 * Run by hand, about 5 minutes: node scripts/build-places.js [folder for raw answers]
 * The server never downloads anything, it only reads the finished file.
 */

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const axios = require("axios");

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const OUTPUT = path.join(__dirname, "..", "data", "places.tsv.gz");
const VOIVODESHIPS = ["02", "04", "06", "08", "10", "12", "14", "16", "18", "20", "22", "24", "26", "28", "30", "32"];
// The public Overpass server answers 429 when asked too often.
const PAUSE_MS = 15000;
const SETTLEMENTS = ["city", "town", "village", "hamlet", "suburb", "quarter"];

const query = (code) => `[out:json][timeout:170][maxsize:900000000];
area["ISO3166-2"="PL-${code}"][admin_level=4]->.w;
rel(pivot.w);out tags;
node(area.w)[place~"^(${SETTLEMENTS.join("|")})$"][name]->.settlements;
(
  nwr(area.w)[name][wikipedia][natural~"^(peak|water|saddle|cave_entrance|beach|spring)$"];
  nwr(area.w)[name][wikipedia][mountain_pass=yes];
  nwr(area.w)[name][wikipedia][tourism~"^(attraction|museum|alpine_hut|viewpoint|zoo|theme_park)$"];
  nwr(area.w)[name][wikipedia][historic~"^(castle|ruins|fort|manor|palace|monument)$"];
  nwr(area.w)[name][wikipedia][leisure~"^(park|nature_reserve|stadium)$"];
  nwr(area.w)[name][railway~"^(station|halt)$"][!station];
  nwr(area.w)[name][place=square];
  way(area.w)[highway][name~"(^| )Rynek( |$)"];
)->.landmarks;
.settlements out;
.landmarks out center tags;
rel(area.w)[boundary=administrative][admin_level~"^[67]$"]->.units;
.units map_to_area->.areas;
foreach.areas->.a(
  rel(pivot.a);out tags;
  (node.settlements(area.a);nwr.landmarks(area.a););out ids;
);`;

async function download(code, folder) {
  const file = folder && path.join(folder, `${code}.json`);
  if (file && fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const { data } = await axios.post(OVERPASS_URL, new URLSearchParams({ data: query(code) }), {
    headers: { "User-Agent": "CycleYourWay places build" },
    timeout: 200000,
  });
  if (data.remark) throw new Error(`${code}: ${data.remark}`);
  if (file) fs.writeFileSync(file, JSON.stringify(data));
  await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  return data;
}

function landmarkType(tags) {
  if (tags.railway) return "station";
  if (tags.place === "square" || tags.highway) return "square";
  if (tags.mountain_pass === "yes" || tags.natural === "saddle") return "pass";
  if (tags.natural === "peak") return "peak";
  if (tags.natural === "water") return "water";
  if (tags.tourism === "alpine_hut") return "hut";
  if (tags.historic === "castle" || tags.historic === "palace") return "castle";
  if (tags.leisure === "park" || tags.leisure === "nature_reserve") return "park";
  return "landmark";
}

const distanceKm = (a, b) =>
  Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;

function readRegion({ elements }, places) {
  const region = elements[0].tags.name.replace(/^województwo /, "");
  const settlements = [];
  const landmarks = [];
  const byId = new Map();
  let unit = null;
  for (const element of elements.slice(1)) {
    const { type, id, tags } = element;
    if (tags && /^[67]$/.test(tags.admin_level) && tags.boundary === "administrative") {
      unit = tags;
      continue;
    }
    if (!tags) {
      const place = byId.get(type + id);
      if (!place || !unit) continue;
      // A city with the rights of a county is both, and its county has just the name of the city.
      if (unit.admin_level === "6") place.county = unit.name.replace(/^powiat /, "");
      else place.commune = unit.name.replace(/^gmina /, "");
      continue;
    }
    const isSettlement = SETTLEMENTS.includes(tags.place) && type === "node";
    const place = {
      name: tags.name.replace(/\s+/g, " ").trim(),
      type: isSettlement ? tags.place : landmarkType(tags),
      lat: element.lat ?? element.center?.lat,
      lon: element.lon ?? element.center?.lon,
      // How well known it is: people for a settlement, languages it has a name in for the rest.
      weight: isSettlement
        ? Number.parseInt(String(tags.population || "").replace(/\s/g, ""), 10) || 0
        : Object.keys(tags).filter((key) => /^name:[a-z]{2,3}$/.test(key)).length,
      county: "",
      commune: "",
      region,
    };
    if (!Number.isFinite(place.lat) || !Number.isFinite(place.lon)) continue;
    byId.set(type + id, place);
    (isSettlement ? settlements : landmarks).push(place);
  }

  const towns = settlements.filter(({ type }) => ["city", "town", "village"].includes(type));
  for (const place of [...settlements, ...landmarks]) {
    const isCityCounty = /^\p{Lu}/u.test(place.county);
    if (["city", "town", "village", "hamlet"].includes(place.type)) continue;
    if (isCityCounty) {
      place.town = place.county;
      continue;
    }
    let nearest = null;
    let best = place.type === "square" ? 2 : 5;
    if (["square", "suburb", "quarter", "castle", "station", "landmark", "park"].includes(place.type)) {
      for (const town of towns) {
        if (Math.abs(town.lat - place.lat) > 0.05) continue;
        const distance = distanceKm(town, place) * (town.type === "village" ? 1.5 : 1);
        if (distance < best) [nearest, best] = [town, distance];
      }
    }
    place.town = nearest?.name || "";
  }

  // One square or lake is often several objects on the map.
  const seen = new Map();
  for (const place of [...settlements, ...landmarks].sort((a, b) => b.weight - a.weight)) {
    const key = `${place.name}|${place.type}`;
    const same = seen.get(key) || [];
    if (same.some((other) => distanceKm(other, place) < 1.5)) continue;
    seen.set(key, [...same, place]);
    places.push(place);
  }
}

async function main() {
  const folder = process.argv[2];
  const places = [];
  let date = "";
  for (const code of VOIVODESHIPS) {
    const data = await download(code, folder);
    date = data.osm3s.timestamp_osm_base.slice(0, 10);
    readRegion(data, places);
    console.log(code, places.length);
  }

  places.sort((a, b) => a.region.localeCompare(b.region, "pl") || a.county.localeCompare(b.county, "pl") ||
    a.commune.localeCompare(b.commune, "pl") || a.type.localeCompare(b.type) || a.name.localeCompare(b.name, "pl"));
  // A line that starts with "#" gives the region, county and commune of the places below it.
  const lines = [`Source: © OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright, ${date}`];
  let area = "";
  for (const place of places) {
    const next = `#${place.region}\t${place.county}\t${place.commune}`;
    if (next !== area) lines.push((area = next));
    const { name, type, lat, lon, weight, town } = place;
    lines.push([name, type, lat.toFixed(4), lon.toFixed(4), weight || "", town || ""].join("\t").trimEnd());
  }
  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
  fs.writeFileSync(OUTPUT, zlib.gzipSync(lines.join("\n"), { level: 9 }));
  console.log(`${places.length} places, ${fs.statSync(OUTPUT).size} bytes, data from ${date}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
