const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const { geocodePolishAddress } = require("./geocode");

const SQUARE = "Rynek Główny, Kraków, woj. małopolskie";
const TEXT = "Kraków Rynek Główny 12";
const VARIANT = "Rynek Główny 12, Kraków";
const NEVER = 60_000;
const down = () => { throw Object.assign(new Error("down"), { response: { status: 503 } }); };

const nominatimRow = ([road, number, city = "Kraków"], i) => ({
  lat: 50.05 + i / 100, lon: 19.93, class: "building", type: "yes", address: { road, house_number: number, city },
});
const orsRow = ([street, housenumber, locality = "Kraków"], i) => ({
  geometry: { coordinates: [19.94, 50.06 + i / 100] },
  properties: { layer: "address", name: `${street} ${housenumber}`, street, housenumber, locality },
});
const rows = (...houses) => houses.map((house) => ["Rynek Główny", ...[house].flat()]);
const OTHERS = rows("1", "3", "77");

// Every test has its own hour, so the answers kept by the previous one are out of date.
let hour = 0;

/** Submits the text. A provider gives { after, rows } for a text; rows may be a function that throws. */
async function enter(t, { text = TEXT, nominatim, ors, suggest = () => [] }) {
  t.mock.method(console, "warn", () => {});
  hour += 1;
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.UTC(2026, 11, 28, hour) });
  const asked = [];
  t.mock.method(axios, "get", async (url, { params }) => {
    if (url.endsWith("/autocomplete")) return { data: { features: suggest().map(orsRow) } };
    const isOrs = url.endsWith("/pelias/v1/search");
    assert.ok(isOrs || url.startsWith("https://nominatim."), url);
    const query = params.text || params.q;
    asked.push(isOrs ? "ors" : "nominatim");
    const { after = 100, rows: answer } = (isOrs ? ors : nominatim)(query);
    await new Promise((resolve) => setTimeout(resolve, after));
    const found = typeof answer === "function" ? answer() : answer;
    return { data: isOrs ? { features: found.map(orsRow) } : found.map(nominatimRow) };
  });
  const started = Date.now();
  let outcome;
  geocodePolishAddress({ address: text, limit: 1, orsApiKey: "test-placeholder" })
    .then((results) => { outcome = { name: results[0]?.name }; }, (error) => { outcome = { error }; });
  while (!outcome && Date.now() - started < NEVER) {
    await new Promise(setImmediate);
    if (!outcome) t.mock.timers.tick(50);
  }
  const ms = Date.now() - started;
  // Lets the abandoned searches end, because Nominatim takes them one at a time.
  for (let i = 0; i < 10; i += 1) {
    t.mock.timers.tick(NEVER);
    await new Promise(setImmediate);
  }
  return { ...outcome, ms, asked, orsCalls: asked.filter((name) => name === "ors").length };
}

const always = (answer) => () => answer;

test("three other houses from Nominatim do not stop the search for the typed one", async (t) => {
  const { name } = await enter(t, { nominatim: always({ rows: OTHERS }), ors: always({ rows: rows("12") }) });
  assert.equal(name, "Rynek Główny 12, Kraków");
});

test("slow wrong answers from Nominatim leave time for ORS", async (t) => {
  for (const after of [3000, 7000, NEVER]) {
    const { name, ms } = await enter(t, {
      nominatim: always({ after, rows: OTHERS }), ors: always({ after: 2000, rows: rows("12") }),
    });
    assert.equal(name, "Rynek Główny 12, Kraków", `Nominatim after ${after} ms`);
    assert.ok(ms <= 8000, `${ms} ms`);
    t.mock.restoreAll();
    t.mock.timers.reset();
  }
});

test("ORS has the house when Nominatim fails", async (t) => {
  const { name } = await enter(t, { nominatim: always({ rows: down }), ors: always({ rows: rows("12") }) });
  assert.equal(name, "Rynek Główny 12, Kraków");
});

test("one failed ORS question does not lose the answer to the other", async (t) => {
  const { name } = await enter(t, {
    nominatim: always({ rows: OTHERS }),
    ors: (text) => ({ rows: text === VARIANT ? rows("12") : down }),
  });
  assert.equal(name, "Rynek Główny 12, Kraków");
});

test("a late house from Nominatim survives an ORS failure", async (t) => {
  const { name, ms } = await enter(t, { nominatim: always({ after: 5000, rows: rows("12") }), ors: always({ rows: down }) });
  assert.equal(name, "Rynek Główny 12, Kraków");
  assert.ok(ms < 6000, `${ms} ms`);
});

test("the house from Nominatim does not wait for its second question and costs no ORS call", async (t) => {
  const { name, ms, orsCalls } = await enter(t, {
    nominatim: (text) => (text === TEXT ? { rows: rows("1", "12") } : { after: NEVER, rows: [] }),
    ors: always({ rows: rows("12") }),
  });
  assert.equal(name, "Rynek Główny 12, Kraków");
  assert.equal(orsCalls, 0);
  assert.ok(ms < 1000, `${ms} ms`);
});

test("the house counts also far down the Nominatim list", async (t) => {
  const { name, orsCalls } = await enter(t, {
    nominatim: always({ rows: rows("1", "2", "3", "4", "5", "6", "7", "12") }), ors: always({ rows: [] }),
  });
  assert.equal(name, "Rynek Główny 12, Kraków");
  assert.equal(orsCalls, 0);
});

test("the square stays when ORS knows only another house or town, or both are silent", async (t) => {
  for (const ors of [{ rows: rows("14", "120") }, { rows: rows(["12", "Tarnów"]) }, { after: NEVER, rows: [] }]) {
    const { name, ms } = await enter(t, {
      nominatim: always({ after: ors.after, rows: OTHERS }), ors: always(ors),
    });
    assert.equal(name, SQUARE);
    assert.ok(ms <= 8100, `${ms} ms`);
    t.mock.restoreAll();
    t.mock.timers.reset();
  }
});

// No suggestion at all: our list has no such street, and ORS suggestions are down.
const LONE = { text: "Kraków Qwertowa 12", suggest: down };

test("without suggestions the typed house also beats the bare street", async (t) => {
  const { name } = await enter(t, {
    ...LONE, nominatim: always({ rows: [["Qwertowa"]] }), ors: always({ rows: [["Qwertowa", "12"]] }),
  });
  assert.equal(name, "Qwertowa 12, Kraków");
});

test("without suggestions and the house the street is still given, and a failure is reported", async (t) => {
  const street = await enter(t, { ...LONE, nominatim: always({ rows: [["Qwertowa"]] }), ors: always({ rows: down }) });
  assert.equal(street.name, "Qwertowa, Kraków");
  t.mock.restoreAll();
  t.mock.timers.reset();
  const failed = await enter(t, { ...LONE, nominatim: always({ rows: down }), ors: always({ rows: down }) });
  assert.match(failed.error.message, /down/);
});

test("a search without a number still ends with the first Nominatim answer", async (t) => {
  const { name, orsCalls } = await enter(t, {
    text: "Kraków Qwertowa", suggest: down, nominatim: always({ rows: [["Qwertowa"]] }), ors: always({ rows: [] }),
  });
  assert.equal(name, "Qwertowa, Kraków");
  assert.equal(orsCalls, 0);
});
