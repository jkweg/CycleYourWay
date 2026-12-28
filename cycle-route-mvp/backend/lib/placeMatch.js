/**
 * How well a place fits the typed text. The same rules apply to our own list and to ORS answers,
 * so results from both can stand in one order.
 */

/** Words people add, but which say nothing about the place. */
const FILLERS = new Set([
  "ul", "ulica", "al", "pl", "os", "woj", "wojewodztwo", "powiat", "gmina", "gm", "polska", "poland",
]);

/** No address needs more, and a very long text would keep the server busy. */
const MAX_WORDS = 8;
const MIN_TYPO_LENGTH = 5;
const TYPO = -2.6;
const UNFINISHED = -0.2;
/** One or two letters are the beginning of too many words to look for them in the name of the town or the area. */
const MIN_AREA_LENGTH = 3;
const WHOLE_NAME = 2.5;
const FIRST_WORD = 1;

function foldText(text) {
  return String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l");
}

const tokenize = (text) => foldText(text).match(/[\p{L}\p{N}]+/gu) || [];

function parseQuery(text) {
  const all = tokenize(String(text || "").replace(/\b\d{2}-\d{3}\b/g, " "));
  const tokens = all.filter((token) => !FILLERS.has(token));
  return (tokens.length > 0 ? tokens : all).slice(0, MAX_WORDS);
}

const isNumber = (token) => /^\d/.test(token);

/** True when the word starts with the typed text, give or take one letter. The first letter must agree. */
function startsWithTypo(word, typed) {
  let i = 0;
  while (i < typed.length && word[i] === typed[i]) i += 1;
  if (i === typed.length) return true;
  if (i === 0) return false;
  return word.startsWith(typed.slice(i + 1), i + 1) || // another letter
    word.startsWith(typed.slice(i + 1), i) || // one too many
    word.startsWith(typed.slice(i), i + 1) || // one missing
    (word[i] === typed[i + 1] && word[i + 1] === typed[i] && word.startsWith(typed.slice(i + 2), i + 2)); // swapped
}

/** 0 for the whole word, less for its beginning or a typo, null when it does not fit. */
function wordFit(word, typed) {
  if (word === typed) return 0;
  // A number is either the same or a different one: 1 is not the beginning of 12.
  if (isNumber(typed)) return null;
  if (word.startsWith(typed)) return UNFINISHED;
  return typed.length >= MIN_TYPO_LENGTH && startsWithTypo(word, typed) ? TYPO : null;
}

function bestFit(words, typed, taken) {
  let best = null;
  let index = -1;
  for (let i = 0; i < words.length; i += 1) {
    if (taken & (1 << i)) continue;
    const fit = wordFit(words[i], typed);
    if (fit !== null && (best === null || fit > best)) {
      best = fit;
      index = i;
    }
  }
  return { fit: best, index };
}

/**
 * Null when a typed word fits neither the name nor the surroundings of the place.
 * name, town: folded words; around: lists of words of the wider area and of the kind of place.
 */
function scorePlace(query, { name, town, around, importance }) {
  let score = importance;
  let taken = 0;
  let whole = 0;
  let hasTypo = false;
  for (const typed of query) {
    const inName = bestFit(name, typed, taken);
    let points = null;
    if (inName.fit !== null) {
      points = inName.fit + (inName.index === 0 ? FIRST_WORD : 0);
    }
    // A correct word of the town or the area beats a typo in the name.
    let fromName = points !== null;
    if ((inName.fit === null || inName.fit === TYPO) && (typed.length >= MIN_AREA_LENGTH || isNumber(typed))) {
      const inTown = bestFit(town, typed, 0).fit;
      const inArea = Math.max(...around.map((words) => bestFit(words, typed, 0).fit ?? -Infinity));
      const nearby = Math.max(inTown === null ? -Infinity : inTown + (inTown === 0 ? 1.5 : 0.9), inArea);
      if (nearby > TYPO + FIRST_WORD || (!fromName && nearby > -Infinity)) {
        points = nearby;
        fromName = false;
        hasTypo ||= nearby < TYPO + FIRST_WORD;
      }
    }
    if (points === null) {
      // The street without this house number is still a good hint.
      if (!isNumber(typed)) return null;
      points = -1;
    }
    score += points;
    if (fromName) {
      taken |= 1 << inName.index;
      if (inName.fit === 0) whole += 1;
      hasTypo ||= inName.fit === TYPO;
    }
  }
  if (taken === 0) return null;
  // The longer the name typed in full, the less likely that its words were meant separately.
  if (whole === name.length) score += WHOLE_NAME + 0.7 * (whole - 1);
  return { score, hasTypo };
}

module.exports = {
  FIRST_WORD, MIN_AREA_LENGTH, MIN_TYPO_LENGTH, foldText, isNumber, parseQuery, scorePlace,
  startsWithTypo, tokenize,
};
