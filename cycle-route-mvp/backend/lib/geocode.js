/**
 * Geocoding helpers for Polish addresses.
 * Suggestions join our own list of places (lib/places.js) with streets and addresses from ORS.
 * Nominatim (OSM) helps only with a submitted search that they do not know.
 */

const axios = require("axios");
const { geocodeBudget } = require("./providerBudget");
const { TtlCache } = require("./orsCache");
const { ORS_AUTOCOMPLETE_URL, ORS_SEARCH_URL } = require("./orsConfig");
const { foldText, isNumber, parseQuery, scorePlace, tokenize } = require("./placeMatch");
const { moveTownToEnd, searchPlaces } = require("./places");
const {
  cacheGet,
  cacheSet,
  withNominatimThrottle,
} = require("./nominatimThrottle");

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse";

/** Counties, regions and the like: areas, not places to ride to. */
const ORS_AREA_LAYERS = new Set([
  "country", "dependency", "macroregion", "region", "macrocounty", "county", "localadmin", "postalcode",
]);
const ORS_IMPORTANCE = { street: 3, address: 3 };
const ORS_OTHER_IMPORTANCE = 2.2;
const SUGGESTION_COUNT = 10;
const SUGGESTION_TIMEOUT_MS = 3000;
/** How long Enter waits for the exact house number. */
const EXACT_TIMEOUT_MS = 8000;
/** How much of that Nominatim has for itself, before ORS is asked for the house as well. */
const NOMINATIM_HEAD_START_MS = 4000;
/** Several answers, because the street itself often comes before the house. */
const EXACT_COUNT = 5;
/** Keeps the ORS answer for a moment, so Enter gives what the list showed without asking again. */
const suggestionCache = new TtlCache({ maxSize: 200 });

const CITY_STREET_NUMBER =
  /^([A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ][A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ.'\-\s]{1,40}?)\s+([A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ][A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ.'\-\s]{1,60}?)\s+(\d+[A-Za-z]?)$/u;

const CITY_STREET =
  /^([A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ][A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ.'\-\s]{1,40}?)\s+([A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ][A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ.'\-\s]{2,60})$/u;

const PLACE_TYPE_LABELS = {
  city: "miasto",
  town: "miasto",
  village: "wieś",
  hamlet: "przysiółek",
  suburb: "osiedle",
  neighbourhood: "osiedle",
  quarter: "dzielnica",
  municipality: "gmina",
  county: "powiat",
  state: "województwo",
  administrative: "jednostka adm.",
};

/** Expand "Jasło Widokowa 8" → also "Widokowa 8, Jasło" (street-first). */
function expandQueryVariants(rawText) {
  const text = String(rawText || "").trim().replace(/\s+/g, " ");
  if (!text) return [];

  const variants = [text];

  const withNumber = text.match(CITY_STREET_NUMBER);
  if (withNumber) {
    const [, city, street, number] = withNumber;
    variants.push(`${street} ${number}, ${city}`);
    variants.push(`${street} ${number} ${city}`);
    variants.push(`${street}, ${city}`);
  } else {
    const withoutNumber = text.match(CITY_STREET);
    if (withoutNumber) {
      const [, city, street] = withoutNumber;
      if (city.length <= 28 && street.length >= 3) {
        variants.push(`${street}, ${city}`);
        variants.push(`${street} ${city}`);
      }
    }
  }

  return [...new Set(variants.map((item) => item.trim()).filter(Boolean))];
}

function polishCountryLabel(label) {
  return String(label || "")
    .replace(/,\s*Republic of Poland\b/gi, "")
    .replace(/,\s*Poland\b/gi, "")
    .replace(/\bPoland\b/gi, "Polska")
    .replace(/,\s*Polska\s*$/i, "")
    .replace(/\s+,/g, ",")
    .replace(/,\s*,/g, ",")
    .replace(/^,\s*|\s*,$/g, "")
    .trim();
}

function cleanAdminName(value) {
  if (!value) return "";
  return String(value)
    .replace(/^powiat\s+/i, "")
    .replace(/^województwo\s+/i, "")
    .replace(/\s+County$/i, "")
    .replace(/\s+Voivodeship$/i, "")
    .trim();
}

function placeTypeLabel(item) {
  const type = item.type || "";
  const osmClass = item.class || "";
  if (PLACE_TYPE_LABELS[type]) return PLACE_TYPE_LABELS[type];
  if (osmClass === "boundary" && type === "administrative") {
    return "jednostka adm.";
  }
  if (osmClass === "place") return "miejscowość";
  return "";
}

/**
 * Build a distinctive Polish label so suggestions are not all "Jasło".
 */
function formatNominatimLabel(item) {
  const address = item.address || {};
  const street =
    address.road ||
    address.pedestrian ||
    address.footway ||
    address.path ||
    address.residential;
  const housenumber = address.house_number;
  const locality =
    address.city ||
    address.town ||
    address.village ||
    address.municipality ||
    address.hamlet;
  const suburb = address.suburb || address.neighbourhood || address.quarter;
  const county = cleanAdminName(address.county);
  const state = cleanAdminName(address.state);
  const typeLabel = placeTypeLabel(item);

  if (street && housenumber && locality) {
    const parts = [`${street} ${housenumber}`, locality];
    if (county) parts.push(`powiat ${county}`);
    return polishCountryLabel(parts.join(", "));
  }

  if (street && locality) {
    const parts = [street];
    if (suburb && suburb !== locality && suburb !== street) parts.push(suburb);
    parts.push(locality);
    if (county) parts.push(`powiat ${county}`);
    return polishCountryLabel(parts.join(", "));
  }

  // Place / city / suburb results — always add hierarchy so rows differ.
  const primaryName =
    suburb && suburb !== locality
      ? suburb
      : locality ||
        address.municipality ||
        address.city_district ||
        item.name ||
        null;

  if (primaryName) {
    const parts = [];
    if (typeLabel && !street) {
      parts.push(`${primaryName} (${typeLabel})`);
    } else {
      parts.push(primaryName);
    }

    if (
      locality &&
      locality !== primaryName &&
      !String(primaryName).includes(locality)
    ) {
      parts.push(locality);
    }
    if (county && !parts.some((part) => part.includes(county))) {
      parts.push(`powiat ${county}`);
    }
    if (state && !parts.some((part) => part.toLowerCase().includes(state.toLowerCase()))) {
      parts.push(`woj. ${state}`);
    }

    return polishCountryLabel(parts.join(", "));
  }

  // Last resort: first segments of display_name (already localized when accept-language=pl)
  const fromDisplay = polishCountryLabel(item.display_name)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 4)
    .join(", ");

  return fromDisplay || polishCountryLabel(item.display_name);
}

function formatOrsLabel(properties = {}) {
  const street = properties.street || null;
  const housenumber = properties.housenumber || null;
  const name = properties.name || null;
  const locality =
    properties.locality ||
    properties.localadmin ||
    properties.county ||
    null;
  const region = properties.region || null;
  const layer = properties.layer || "";

  if (street && housenumber && locality) {
    return polishCountryLabel(`${street} ${housenumber}, ${locality}`);
  }
  if (street && locality) {
    return polishCountryLabel(`${street}, ${locality}`);
  }
  if (name && locality && name !== locality) {
    const parts = [name, locality];
    if (region) parts.push(region);
    return polishCountryLabel(parts.join(", "));
  }
  if (name) {
    const parts = [name];
    if (locality && !String(name).includes(locality)) parts.push(locality);
    if (region) parts.push(region);
    if (layer === "locality" || layer === "localadmin") {
      return polishCountryLabel(`${parts.join(", ")} (miejscowość)`);
    }
    return polishCountryLabel(parts.join(", "));
  }

  return polishCountryLabel(properties.label || "");
}

function normalizeLabelKey(name) {
  return String(name || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function resultCoordKey(lat, lon) {
  return `${Number(lat).toFixed(4)},${Number(lon).toFixed(4)}`;
}

function nominatimPriority(item) {
  const type = item.type || "";
  const osmClass = item.class || "";
  if (osmClass === "highway" || osmClass === "building") return 0;
  if (type === "house" || type === "residential") return 1;
  if (type === "city" || type === "town") return 2;
  if (type === "suburb" || type === "neighbourhood" || type === "quarter") return 3;
  if (type === "village" || type === "hamlet") return 4;
  if (osmClass === "place") return 5;
  if (osmClass === "boundary") return 8;
  return 6;
}

async function searchNominatim(text, limit) {
  const cacheKey = `search:${String(text).trim().toLowerCase()}:${limit}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const results = await withNominatimThrottle(async () => {
    const response = await axios.get(NOMINATIM_URL, {
      params: {
        q: text,
        format: "json",
        addressdetails: 1,
        countrycodes: "pl",
        limit: Math.min(limit * 2, 12),
        "accept-language": "pl",
      },
      headers: {
        "User-Agent": "CycleYourWay/1.0 (https://github.com/jkweg/CycleYourWay)",
        "Accept-Language": "pl",
      },
      timeout: 12000,
    });

    const rows = Array.isArray(response.data) ? response.data : [];
    return rows
      .map((item) => {
        const lat = Number(item.lat);
        const lon = Number(item.lon);
        const name = formatNominatimLabel(item);
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || !name) return null;
        return {
          name,
          lat,
          lon,
          source: "nominatim",
          priority: nominatimPriority(item),
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.priority - b.priority);
  });

  cacheSet(cacheKey, results);
  return results;
}

async function searchOrs({ text, limit, apiKey, autocomplete, timeout = 12000 }) {
  const url = autocomplete ? ORS_AUTOCOMPLETE_URL : ORS_SEARCH_URL;
  const response = await geocodeBudget.runWithRetry(() => axios.get(url, {
    headers: { Authorization: apiKey },
    params: {
      text,
      size: limit,
      "boundary.country": "PL",
      lang: "pl",
    },
    timeout,
  }));

  const features = Array.isArray(response.data?.features)
    ? response.data.features
    : [];

  return features
    .filter((feature) => !ORS_AREA_LAYERS.has(feature?.properties?.layer))
    .map((feature) => {
      const coords = feature?.geometry?.coordinates;
      const lon = Array.isArray(coords) ? Number(coords[0]) : null;
      const lat = Array.isArray(coords) ? Number(coords[1]) : null;
      const name = formatOrsLabel(feature?.properties || {});
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || !name) return null;
      return { name, lat, lon, source: "ors", priority: 5, properties: feature.properties };
    })
    .filter(Boolean);
}

/** The ORS answer in the same shape and on the same scale as our own places, or null when it does not fit. */
function scoreOrsResult(query, { name, lat, lon, properties }) {
  const { layer, street, housenumber, county, region, localadmin } = properties;
  const title = street && housenumber ? `${street} ${housenumber}` : properties.name || street || name;
  const fit = scorePlace(query, {
    name: tokenize(title),
    town: tokenize(properties.locality || localadmin),
    around: [tokenize([county, region, localadmin].filter(Boolean).join(" "))],
    importance: ORS_IMPORTANCE[layer] || ORS_OTHER_IMPORTANCE,
  });
  return fit && { ...fit, name, title, lat, lon, type: layer };
}

/** About one kilometre. */
const isNear = (a, b) => Math.abs(a.lat - b.lat) < 0.01 && Math.abs(a.lon - b.lon) < 0.015;

function pickSuggestions(items) {
  const sorted = items.filter(Boolean).sort((a, b) => b.score - a.score);
  const picked = [];
  for (const item of sorted) {
    // A typo is a guess, needed only when nothing fits the text as it is.
    if (item.hasTypo && !sorted[0].hasTypo) continue;
    if (picked.some((other) => foldText(other.title) === foldText(item.title) && isNear(other, item))) continue;
    picked.push(item);
  }
  const seen = new Set();
  return picked.flatMap(({ name, longName, lat, lon, type }) => {
    const isRepeated = picked.filter((other) => other.name === name).length > 1;
    const label = isRepeated && longName ? longName : name;
    if (seen.has(label)) return [];
    seen.add(label);
    return [{ name: label, lat, lon, type }];
  });
}

function askOrsForSuggestions(text, apiKey) {
  const key = text.toLowerCase();
  const known = suggestionCache.get(key);
  if (known) return known;
  const answer = searchOrs({
    text, limit: SUGGESTION_COUNT, apiKey, autocomplete: true, timeout: SUGGESTION_TIMEOUT_MS,
  });
  suggestionCache.set(key, answer);
  answer.catch(() => suggestionCache.delete(key));
  return answer;
}

/** Places for the typed text, best first. Throws only when ORS fails and our own list has nothing. */
async function suggestPlaces(text, apiKey) {
  const places = searchPlaces(text, SUGGESTION_COUNT);
  if (!apiKey) return pickSuggestions(places);
  let answers = [];
  try {
    // Neither the type of our label, as in "Wawel (szczyt)", nor the town at the front helps ORS.
    answers = await askOrsForSuggestions(moveTownToEnd(text.replace(/\([^)]*\)/g, " ").trim() || text, places), apiKey);
  } catch (error) {
    if (places.length === 0) throw error;
    console.warn("[geocode] suggestions without ORS:", error.message);
  }
  const query = parseQuery(text);
  return pickSuggestions([
    ...places,
    // Towns and villages come from our own list, with the point in their centre.
    ...answers.filter(({ properties }) => properties.layer !== "locality").map((item) => scoreOrsResult(query, item)),
  ]);
}

function mergeResults(lists, limit) {
  const seenCoords = new Set();
  const seenLabels = new Set();
  const merged = [];

  const flat = lists.flat().filter(Boolean);
  flat.sort((a, b) => (a.priority ?? 5) - (b.priority ?? 5));

  for (const item of flat) {
    const coordKey = resultCoordKey(item.lat, item.lon);
    const labelKey = normalizeLabelKey(item.name);
    if (seenCoords.has(coordKey) || seenLabels.has(labelKey)) continue;
    seenCoords.add(coordKey);
    seenLabels.add(labelKey);
    merged.push({
      name: item.name,
      lat: item.lat,
      lon: item.lon,
    });
    if (merged.length >= limit) break;
  }

  return merged;
}

/** The typed numbers that the name has: 1 for "Rynek 12" and "Rynek 12/3". */
function countNumbers(query, name) {
  const words = tokenize(name);
  return query.filter((typed) => isNumber(typed) && words.includes(typed)).length;
}

/**
 * The address with the typed house number, or null when nobody knows it. Also gives all the other answers,
 * and the error when ORS failed or the time ran out.
 */
async function findHouseNumber(text, suggestion, apiKey) {
  const query = parseQuery(text);
  const typedNumbers = query.filter(isNumber).length;
  const known = countNumbers(query, suggestion?.name);
  if (known === typedNumbers) return { house: null, answers: [], error: null };
  // In "12/3" the flat may be missing, but not the house.
  const address = parseQuery(text.replace(/(\d+\p{L}?)\s*\/\s*\d+\p{L}?/gu, "$1"));
  const houseNumbers = address.filter(isNumber).length;
  // The exact answers do not name the region, so take it from the suggestion.
  const region = tokenize(suggestion?.name.match(/woj\. .*/)?.[0]);
  const fits = ({ name }) => {
    const [title, ...area] = name.split(", ");
    return countNumbers(address, title) === houseNumbers && countNumbers(query, title) > known &&
      scorePlace(address, { name: tokenize(title), town: tokenize(area.join(" ")), around: [region], importance: 0 });
  };

  const answers = [];
  const timers = [];
  let error = null;
  let stop;
  const foundAll = new Promise((resolve) => { stop = resolve; });
  const wait = (ms) => new Promise((resolve) => { timers.push(setTimeout(resolve, ms, "late")); });
  // Each answer counts as soon as it comes, so neither a failure nor silence elsewhere can lose it.
  const collect = (searches, onError) => Promise.all(searches.map((search) => search.then((items) => {
    answers.push(...items);
    if (items.some((item) => fits(item) && countNumbers(query, item.name) === typedNumbers)) stop();
  }, onError)));

  const variants = expandQueryVariants(text).slice(0, 2);
  const deadline = wait(EXACT_TIMEOUT_MS);
  const nominatim = collect(variants.map((variant) => searchNominatim(variant, EXACT_COUNT)), (failure) => {
    console.warn("[geocode] no exact address from Nominatim:", failure.message);
  });
  await Promise.race([foundAll, nominatim, wait(NOMINATIM_HEAD_START_MS)]);
  if (!answers.some(fits)) {
    const ors = apiKey ? collect(variants.map((variant) => searchOrs({
      text: variant, limit: EXACT_COUNT, apiKey, timeout: EXACT_TIMEOUT_MS,
    })), (failure) => {
      error = failure;
      console.warn("[geocode] no exact address from ORS:", failure.message);
    }) : null;
    const end = await Promise.race([foundAll, Promise.all([nominatim, ors]), deadline]);
    if (end === "late") error ||= new Error("The search for the address took too long.");
  }
  timers.forEach(clearTimeout);

  const [house] = answers.filter(fits)
    .sort((a, b) => countNumbers(query, b.name) - countNumbers(query, a.name));
  return { house: house || null, answers, error };
}

/**
 * Geocode Polish free-text. A submitted search gives the first suggestion, unless it lacks the typed
 * house number and the exact search has it, or there are no suggestions at all.
 */
async function geocodePolishAddress({
  address,
  limit = 6,
  autocomplete = false,
  orsApiKey,
}) {
  const text = String(address || "").trim();
  let suggestions = [];
  try {
    suggestions = await suggestPlaces(text, orsApiKey);
  } catch (error) {
    if (autocomplete) throw error;
  }
  // Public Nominatim explicitly prohibits autocomplete. Never use it as a
  // fallback for suggestions, including when Pelias fails or returns no rows.
  if (autocomplete) return suggestions.slice(0, limit);
  if (suggestions.length === 0 && !parseQuery(text).some(isNumber)) return searchExactly(text, limit, orsApiKey);
  const { house, answers, error } = await findHouseNumber(text, suggestions[0], orsApiKey);
  if (suggestions.length === 0) {
    if (answers.length === 0 && error) throw error;
    return mergeResults([house && { ...house, priority: -1 }, answers], limit);
  }
  return (house ? [house, ...suggestions] : suggestions).slice(0, limit);
}

/** Only for a submitted text without a number: Nominatim with query variants, then ORS. */
async function searchExactly(address, limit, orsApiKey) {
  const variants = expandQueryVariants(address);
  const primary = variants[0];
  const secondary = variants.find((item) => item !== primary) || null;

  const nominatimSearches = [searchNominatim(primary, limit)];
  if (secondary) {
    nominatimSearches.push(searchNominatim(secondary, limit));
  }

  let nominatimResults = [];
  try {
    const batches = await Promise.allSettled(nominatimSearches);
    nominatimResults = batches
      .filter((batch) => batch.status === "fulfilled")
      .map((batch) => batch.value);
  } catch {
    nominatimResults = [];
  }

  let merged = mergeResults(nominatimResults, limit);
  if (merged.length >= Math.min(3, limit) || !orsApiKey) {
    return merged;
  }

  const orsBatches = [];
  try {
    orsBatches.push(
      await searchOrs({
        text: primary,
        limit,
        apiKey: orsApiKey,
      }),
    );
    if (secondary) {
      orsBatches.push(
        await searchOrs({
          text: secondary,
          limit,
          apiKey: orsApiKey,
        }),
      );
    }
  } catch (error) {
    if (merged.length === 0) throw error;
  }

  return mergeResults([...nominatimResults, ...orsBatches], limit);
}

/**
 * Reverse-geocode lat/lng to a Polish address label.
 */
async function reverseGeocodePolish({ lat, lng }) {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error("Invalid coordinates for reverse geocode.");
  }

  const cacheKey = `reverse:${latitude.toFixed(4)},${longitude.toFixed(4)}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const result = await withNominatimThrottle(async () => {
    const response = await axios.get(NOMINATIM_REVERSE_URL, {
      params: {
        lat: latitude,
        lon: longitude,
        format: "jsonv2",
        addressdetails: 1,
        "accept-language": "pl",
        zoom: 18,
      },
      headers: {
        "User-Agent": "CycleYourWay/1.0 (cycle-route-mvp; contact@local)",
      },
      timeout: 10000,
    });

    const item = response.data;
    if (!item || item.error) {
      return {
        name: `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
        lat: latitude,
        lon: longitude,
      };
    }

    const label =
      formatNominatimLabel(item) ||
      polishCountryLabel(item.display_name) ||
      `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;

    return {
      name: label,
      lat: latitude,
      lon: longitude,
    };
  });

  cacheSet(cacheKey, result);
  return result;
}

module.exports = {
  expandQueryVariants,
  formatNominatimLabel,
  formatOrsLabel,
  geocodePolishAddress,
  reverseGeocodePolish,
  polishCountryLabel,
};
