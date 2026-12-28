/**
 * Our own list of Polish places for address suggestions, read once from data/places.tsv.gz
 * (OpenStreetMap, ODbL; made by scripts/build-places.js). The text stays in one buffer and the rest
 * in typed arrays, because the server has little memory and there are over 100 thousand places.
 */

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const {
  FIRST_WORD, MIN_AREA_LENGTH, MIN_TYPO_LENGTH, isNumber, parseQuery, scorePlace, startsWithTypo, tokenize,
} = require("./placeMatch");

const DATA_FILE = path.join(__dirname, "..", "data", "places.tsv.gz");

/** label: shown next to the name; words: what people type for it; base: importance when nothing more is known. */
const TYPES = {
  city: { words: "miasto", base: 5 },
  town: { words: "miasto", base: 3.9 },
  village: { words: "wieś", base: 2.4 },
  hamlet: { label: "przysiółek", words: "przysiółek wieś", base: 1.6 },
  suburb: { label: "dzielnica", words: "dzielnica osiedle", base: 3 },
  quarter: { label: "dzielnica", words: "dzielnica osiedle", base: 2.5 },
  square: { words: "plac rynek", base: 2, perLanguage: 0.35 },
  station: { label: "stacja kolejowa", words: "stacja kolejowa dworzec pkp", base: 1.8, perLanguage: 0.1 },
  pass: { label: "przełęcz", words: "przełęcz", base: 2, perLanguage: 0.35 },
  peak: { label: "szczyt", words: "szczyt góra", base: 2, perLanguage: 0.35 },
  water: { label: "jezioro", words: "jezioro zalew staw", base: 2, perLanguage: 0.35 },
  hut: { label: "schronisko", words: "schronisko", base: 2.2, perLanguage: 0.35 },
  castle: { label: "zamek", words: "zamek pałac", base: 2, perLanguage: 0.35 },
  park: { label: "park", words: "park rezerwat", base: 2, perLanguage: 0.35 },
  landmark: { words: "", base: 2, perLanguage: 0.35 },
};
const TYPE_NAMES = Object.keys(TYPES);
const SETTLEMENTS = new Set(["city", "town", "village", "hamlet"]);
const typeWords = TYPE_NAMES.map((type) => tokenize(TYPES[type].words));

function importanceOf(type, weight) {
  const { base, perLanguage } = TYPES[type];
  if (perLanguage) return base + perLanguage * Math.min(weight, 8);
  return SETTLEMENTS.has(type) && weight > 0 ? Math.max(1.6, Math.log10(weight)) : base;
}

function loadPlaces(file = DATA_FILE) {
  const text = zlib.gunzipSync(fs.readFileSync(file));
  const starts = [];
  const types = [];
  const importance = [];
  const areaOf = [];
  const townOf = [];
  const areas = [];
  const towns = [{ name: "", words: [] }];
  const townIds = new Map([["", 0]]);
  const wordIds = new Map();
  const idsOfPart = new Map(); // The same words repeat a lot, so each spelling is folded only once.
  const nameWords = [];
  const nameStarts = [0];

  // The first line is the note about the source.
  for (let from = text.indexOf(10) + 1; from > 0 && from < text.length;) {
    const end = text.indexOf(10, from);
    const line = text.toString("utf8", from, end < 0 ? text.length : end);
    if (line[0] === "#") {
      const [region, county, commune] = line.slice(1).split("\t");
      areas.push({ region, county, commune, words: tokenize(`${county} ${commune} ${region}`) });
    } else {
      const [name, type, , , weight, town = ""] = line.split("\t");
      if (!townIds.has(town)) {
        townIds.set(town, towns.length);
        towns.push({ name: town, words: tokenize(town) });
      }
      starts.push(from);
      types.push(TYPE_NAMES.indexOf(type));
      importance.push(importanceOf(type, Number(weight) || 0));
      areaOf.push(areas.length - 1);
      townOf.push(townIds.get(town));
      for (const part of name.split(" ")) {
        let ids = idsOfPart.get(part);
        if (!ids) {
          ids = tokenize(part).map((word) => {
            if (!wordIds.has(word)) wordIds.set(word, wordIds.size);
            return wordIds.get(word);
          });
          idsOfPart.set(part, ids);
        }
        nameWords.push(...ids);
      }
      nameStarts.push(nameWords.length);
    }
    from = end < 0 ? text.length : end + 1;
  }

  // Words in alphabetical order, and for each word the places that have it in the name.
  const words = [...wordIds.keys()].sort();
  const order = new Uint32Array(words.length);
  words.forEach((word, i) => { order[wordIds.get(word)] = i; });
  const nameWordIds = Uint32Array.from(nameWords, (id) => order[id]);
  const placeStarts = new Uint32Array(words.length + 1);
  for (const id of nameWordIds) placeStarts[id + 1] += 1;
  for (let i = 0; i < words.length; i += 1) placeStarts[i + 1] += placeStarts[i];
  const next = placeStarts.slice();
  const placesByWord = new Uint32Array(nameWordIds.length);
  for (let place = 0; place < starts.length; place += 1) {
    for (let i = nameStarts[place]; i < nameStarts[place + 1]; i += 1) {
      placesByWord[next[nameWordIds[i]]] = place;
      next[nameWordIds[i]] += 1;
    }
  }

  return {
    text, areas, towns, words, nameWordIds, placeStarts, placesByWord,
    starts: Uint32Array.from(starts),
    types: Uint8Array.from(types),
    importance: Float32Array.from(importance),
    areaOf: Uint16Array.from(areaOf),
    townOf: Uint16Array.from(townOf),
    nameStarts: Uint32Array.from(nameStarts),
  };
}

const data = loadPlaces();

function firstWordFrom(prefix) {
  let low = 0;
  let high = data.words.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (data.words[middle] < prefix) low = middle + 1;
    else high = middle;
  }
  return low;
}

function addPlacesWithWord(typed, found) {
  const canHaveTypo = typed.length >= MIN_TYPO_LENGTH && !isNumber(typed);
  const start = canHaveTypo ? typed[0] : typed;
  for (let i = firstWordFrom(start); i < data.words.length && data.words[i].startsWith(start); i += 1) {
    if (canHaveTypo && !startsWithTypo(data.words[i], typed)) continue;
    for (let k = data.placeStarts[i]; k < data.placeStarts[i + 1]; k += 1) found.add(data.placesByWord[k]);
  }
}

const nameWordsOf = (place) =>
  Array.from(data.nameWordIds.subarray(data.nameStarts[place], data.nameStarts[place + 1]), (id) => data.words[id]);

/** Name with what tells it apart: "Białka, powiat tatrzański, woj. małopolskie". */
function describe(place, { score, hasTypo }) {
  const end = data.text.indexOf(10, data.starts[place]);
  const line = data.text.toString("utf8", data.starts[place], end < 0 ? data.text.length : end);
  const [title, type, lat, lon] = line.split("\t");
  const { region, county, commune } = data.areas[data.areaOf[place]];
  const { name: town } = data.towns[data.townOf[place]];
  const { label } = TYPES[type];
  const isCityCounty = /^\p{Lu}/u.test(county);
  const cityCounty = county !== title && county !== town ? county : "";
  const fullName = (withCommune) => [
    label && !tokenize(title).includes(tokenize(label)[0]) ? `${title} (${label})` : title,
    town !== title && town,
    withCommune && commune && `gmina ${commune}`,
    isCityCounty ? cityCounty : county && `powiat ${county}`,
    `woj. ${region}`,
  ].filter(Boolean).join(", ");
  return {
    name: fullName(false),
    longName: fullName(true), // For places that would otherwise look the same.
    title,
    lat: Number(lat),
    lon: Number(lon),
    type,
    score,
    hasTypo,
  };
}

/** Best places for the typed text, best first. */
function searchPlaces(text, limit = 10) {
  const query = parseQuery(text);
  if (query.length === 0) return [];
  // One or two letters must fit the name itself, so for "nowy s" the places with "nowy" are enough.
  const longer = query.filter((typed) => typed.length >= MIN_AREA_LENGTH);
  const found = new Set();
  for (const typed of longer.length > 0 ? longer : [query.find((typed) => !isNumber(typed)) || query[0]]) {
    addPlacesWithWord(typed, found);
  }

  const best = [];
  for (const place of found) {
    // Most places are small, and one unfinished word cannot lift them above the best ones.
    const mayBeWhole = query.length > 1 || data.words[data.nameWordIds[data.nameStarts[place]]] === query[0];
    const worst = best.length === limit ? best[limit - 1].fit.score : -Infinity;
    if (!mayBeWhole && data.importance[place] + FIRST_WORD <= worst) continue;
    const fit = scorePlace(query, {
      name: nameWordsOf(place),
      town: data.towns[data.townOf[place]].words,
      around: [data.areas[data.areaOf[place]].words, typeWords[data.types[place]]],
      importance: data.importance[place],
    });
    if (!fit || fit.score <= worst) continue;
    let i = best.length;
    while (i > 0 && best[i - 1].fit.score < fit.score) i -= 1;
    best.splice(i, 0, { place, fit });
    if (best.length > limit) best.pop();
  }
  return best.map(({ place, fit }) => describe(place, fit));
}

/** Words like "jezioro" or "góra" are also names of towns, but nobody means the town by them. */
const KIND_WORDS = new Set(typeWords.flat());

/**
 * ORS finds "Krupówki 12 Zakopane", but nothing for "Zakopane Krupówki 12", so a town at the front
 * goes to the end. places: what searchPlaces found for the same text.
 */
function moveTownToEnd(text, places) {
  if (places[0] && !places[0].hasTypo && SETTLEMENTS.has(places[0].type)) return text;
  const parts = text.split(/[\s,]+/).filter(Boolean);
  const words = tokenize(text);
  // "Zielona Góra" and "Kraków Główny" are names of places, not a town with a street.
  const isPlaceName = places.some(({ title }) => {
    const name = tokenize(title);
    return words.every((word, i) => (i < words.length - 1 ? name[i] === word : name[i]?.startsWith(word)));
  });
  if (isPlaceName) return text;
  for (let count = Math.min(3, parts.length - 1); count > 0; count -= 1) {
    const front = tokenize(parts.slice(0, count).join(" "));
    if (KIND_WORDS.has(front[0])) return text;
    const [place] = searchPlaces(front.join(" "), 1);
    const isTown = place?.type === "city" || place?.type === "town" ||
      (place?.type === "village" && /\d/.test(parts[parts.length - 1]));
    if (isTown && tokenize(place.title).join(" ") === front.join(" ")) {
      return [...parts.slice(count), ...parts.slice(0, count)].join(" ");
    }
  }
  return text;
}

module.exports = { moveTownToEnd, searchPlaces };
